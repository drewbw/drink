alter table public.price_products add column canonical_id uuid references public.price_products(id);
create index price_product_alias_lookup on public.price_products(canonical_id) where canonical_id is not null;
alter table public.price_offers add column reference_cents integer check(reference_cents between 100 and 999999);
alter table public.price_offers add column reference_checked_at timestamptz;
alter table public.price_history add column available boolean not null default true;
update public.price_history h set available=false from public.price_offers o where o.id=h.offer_id and not o.available;
alter table private.price_sources add column featured boolean not null default false;

create function private.seed_price_history() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if old.cents is not null and old.checked_at is not null and new.checked_at is distinct from old.checked_at then
   insert into public.price_history(offer_id,checked_at,cents,available) values(old.id,old.checked_at,old.cents,old.available) on conflict do nothing;
 end if; return new;
end $$;
revoke all on function private.seed_price_history() from public,anon,authenticated;
create trigger price_history_baseline before update of checked_at on public.price_offers for each row execute function private.seed_price_history();

create or replace function private.price_product_document(product public.price_products,with_history boolean default false) returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object('id',product.id,'name',product.name,'category',product.category,'size_ml',product.size_ml,'pack_count',product.pack_count,'country',product.country,'currency',product.currency,'image_url',product.image_url,'catalogue_retailer',product.catalogue_retailer,'catalogue_scope',product.catalogue_scope,'catalogue_price_cents',product.catalogue_price_cents,
 'alias_ids',coalesce((select jsonb_agg(a.id) from public.price_products a where a.canonical_id=product.id),'[]'::jsonb),
 'offers',coalesce((select jsonb_agg(jsonb_build_object('id',o.id,'retailer',o.retailer,'scope',o.scope,'url',o.url,'cents',o.cents,'previous_cents',o.previous_cents,'checked_at',o.checked_at,'available',o.available,'reference_cents',o.reference_cents,'reference_checked_at',o.reference_checked_at,
 'history',case when with_history then coalesce((select jsonb_agg(jsonb_build_object('at',h.checked_at,'cents',h.cents,'available',h.available) order by h.checked_at) from (select checked_at,cents,available from public.price_history where offer_id=o.id and checked_at>now()-interval '30 days' order by checked_at desc limit 720) h),'[]'::jsonb) else '[]'::jsonb end) order by o.retailer) from public.price_offers o where o.product_id=product.id),'[]'::jsonb))
$$;

create function public.get_home_price_market() returns jsonb language sql stable security definer set search_path='' as $$
 select case when auth.uid() is null then null else jsonb_build_object(
 'drops',coalesce((select jsonb_agg(private.price_product_document(p,true)) from (select p.* from public.price_products p where p.active and exists(select 1 from public.price_watches w where w.user_id=auth.uid() and w.product_id=p.id)
 and exists(select 1 from public.price_offers o where o.product_id=p.id and o.available and o.checked_at>now()-interval '2 hours' and o.previous_cents>o.cents) order by p.name limit 20) p),'[]'::jsonb),
 'sales',coalesce((select jsonb_agg(doc) from (select private.price_product_document(p,true)||jsonb_build_object('sale_offer_id',o.id) as doc from public.price_products p join public.price_offers o on o.product_id=p.id join private.price_sources s on s.offer_id=o.id
 where p.active and s.featured and o.available and o.checked_at>now()-interval '3 hours' and o.reference_checked_at>now()-interval '3 hours' and o.reference_cents>o.cents order by p.catalogue_rank limit 6) deals),'[]'::jsonb)) end
$$;
revoke all on function public.get_home_price_market() from public,anon;
grant execute on function public.get_home_price_market() to authenticated;

-- Add availability and evidence-backed retailer "was" prices without changing monitor fanout.
do $migration$
declare definition text; old_insert text; new_insert text;
begin
 select pg_get_functiondef('public.finish_price_check(uuid,uuid,integer,boolean,jsonb,text)'::regprocedure) into definition;
 old_insert:='insert into public.price_history(offer_id,cents) values(check_id,observed_cents);';
 new_insert:=$new$insert into public.price_history(offer_id,cents,available) values(check_id,observed_cents,is_available);
 update public.price_offers set reference_cents=case when jsonb_typeof(evidence->'reference_cents')='number' and (evidence->>'reference_cents')::numeric between observed_cents+1 and 999999 then (evidence->>'reference_cents')::integer else null end,reference_checked_at=now() where id=check_id;$new$;
 if position(old_insert in definition)=0 then raise exception 'Review price history patch'; end if;
 execute replace(definition,old_insert,new_insert);
 select pg_get_functiondef('public.set_price_monitor(uuid,integer,text)'::regprocedure) into definition;
 execute replace(definition,E'\nbegin\n',E'\nbegin\n watched_product:=(select coalesce(p.canonical_id,p.id) from public.price_products p where p.id=watched_product);\n');
end $migration$;

create or replace function public.claim_price_checks(worker_token text) returns jsonb language plpgsql security definer set search_path='' as $$
declare config private.price_monitor_config%rowtype; source record; result jsonb:='[]'; used integer;
begin
 if not pg_try_advisory_xact_lock(76290211) then return '[]'; end if;
 select * into config from private.price_monitor_config where singleton for update;
 if worker_token is distinct from config.worker_token then raise exception 'Worker unauthorized' using errcode='42501'; end if;
 if not config.enabled then return '[]'; end if;
 select count(*)*2 into used from private.price_check_runs where reserved_at>=date_trunc('day',now());
 for source in select s.*,o.url,o.product_id,p.size_ml,p.pack_count,p.currency,p.name,exists(select 1 from public.price_watches w where w.product_id=p.id) as watched from private.price_sources s join public.price_offers o on o.id=s.offer_id join public.price_products p on p.id=o.product_id
 where s.enabled and p.active and (s.featured or exists(select 1 from public.price_watches w where w.product_id=p.id))
 and s.next_check_at<=now() and (s.lease_until is null or s.lease_until<now())
 order by s.featured,s.next_check_at limit least(2,greatest(0,(config.daily_limit-used)/2)) for update of s skip locked loop
   update private.price_sources set lease_token=gen_random_uuid(),lease_until=now()+interval '10 minutes',next_check_at=now()+case when source.watched then interval '1 hour' else interval '2 hours' end where offer_id=source.offer_id returning lease_token into source.lease_token;
   insert into private.price_check_runs(id,offer_id) values(source.lease_token,source.offer_id);
   result:=result||jsonb_build_array(jsonb_build_object('offer_id',source.offer_id,'lease_token',source.lease_token,'url',source.url,'allowed_host',source.allowed_host,'expected_names',source.expected_names,'size_ml',source.size_ml,'pack_count',source.pack_count,'currency',source.currency));
 end loop; return result;
end $$;

create or replace function private.tick_price_monitor() returns void language plpgsql security definer set search_path='' as $$
declare cfg private.price_monitor_config%rowtype;
begin
 select * into cfg from private.price_monitor_config where singleton;
 if not cfg.enabled or not exists(select 1 from private.price_sources s join public.price_offers o on o.id=s.offer_id join public.price_products p on p.id=o.product_id
 where s.enabled and p.active and s.next_check_at<=now() and (s.lease_until is null or s.lease_until<now()) and (s.featured or exists(select 1 from public.price_watches w where w.product_id=p.id))) then return; end if;
 perform net.http_post(url:='https://aanlrvuwtmunkbmejoeg.supabase.co/functions/v1/price-monitor',headers:=jsonb_build_object('Content-Type','application/json','x-price-worker-token',cfg.worker_token),body:='{}'::jsonb,timeout_milliseconds:=120000);
 update private.price_monitor_config set last_invoked_at=now() where singleton;
end $$;
