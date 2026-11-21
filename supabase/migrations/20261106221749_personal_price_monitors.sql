alter table public.price_products add column image_url text check(image_url is null or image_url like 'https://%');
alter table public.price_products add column catalogue_retailer text;
alter table public.price_products add column catalogue_scope text;
alter table public.price_products add column catalogue_price_cents integer check(catalogue_price_cents between 100 and 999999);
alter table public.price_products add column catalogue_rank integer not null default 999;
alter table public.price_watches add column alert_mode text not null default 'notification' check(alert_mode in ('ringtone','notification'));
alter table public.price_watches add column last_below_target boolean not null default false;

create function private.price_product_document(product public.price_products,with_history boolean default false) returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object('id',product.id,'name',product.name,'category',product.category,'size_ml',product.size_ml,'pack_count',product.pack_count,'country',product.country,'currency',product.currency,'image_url',product.image_url,'catalogue_retailer',product.catalogue_retailer,'catalogue_scope',product.catalogue_scope,'catalogue_price_cents',product.catalogue_price_cents,
 'offers',coalesce((select jsonb_agg(jsonb_build_object('id',o.id,'retailer',o.retailer,'scope',o.scope,'url',o.url,'cents',o.cents,'previous_cents',o.previous_cents,'checked_at',o.checked_at,'available',o.available,
 'history',case when with_history then coalesce((select jsonb_agg(jsonb_build_object('at',h.checked_at,'cents',h.cents) order by h.checked_at) from (select checked_at,cents from public.price_history where offer_id=o.id and checked_at>now()-interval '30 days' order by checked_at desc limit 720) h),'[]'::jsonb) else '[]'::jsonb end) order by o.retailer) from public.price_offers o where o.product_id=product.id),'[]'::jsonb))
$$;
revoke all on function private.price_product_document(public.price_products,boolean) from public,anon,authenticated;

create function public.get_price_catalogue() returns jsonb language sql stable security definer set search_path='' as $$
 select case when auth.uid() is null then null else coalesce((select jsonb_agg(private.price_product_document(p,false) order by p.catalogue_rank,p.name) from (select * from public.price_products where active and country='NZ' order by catalogue_rank,name limit 100) p),'[]'::jsonb) end
$$;
revoke all on function public.get_price_catalogue() from public,anon;
grant execute on function public.get_price_catalogue() to authenticated;

create or replace function public.get_price_market(market_country text default 'NZ') returns jsonb language sql stable security definer set search_path='' as $$
 select case when auth.uid() is null then null else jsonb_build_object('enabled',(select enabled from private.price_monitor_config where singleton),
 'products',coalesce((select jsonb_agg(private.price_product_document(p,true) order by w.created_at desc) from public.price_products p join public.price_watches w on w.product_id=p.id where p.active and p.country=market_country and w.user_id=auth.uid()),'[]'::jsonb),
 'watches',coalesce((select jsonb_agg(jsonb_build_object('product_id',w.product_id,'target_cents',w.target_cents,'alerts',w.alerts,'alert_mode',w.alert_mode)) from public.price_watches w join public.price_products p on p.id=w.product_id where w.user_id=auth.uid() and p.active and p.country=market_country),'[]'::jsonb)) end
$$;

create function public.set_price_monitor(watched_product uuid,price_target integer,alert_style text default 'notification') returns void
language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null then raise exception 'Sign in required'; end if;
 if price_target is null or price_target not between 100 and 999999 then raise exception 'Enter a valid target price'; end if;
 if alert_style is null or alert_style not in ('ringtone','notification') then raise exception 'Invalid alert style'; end if;
 perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text,76290212));
 if not exists(select 1 from public.price_products where id=watched_product and active) then raise exception 'Product unavailable'; end if;
 if not exists(select 1 from public.price_watches where user_id=auth.uid() and product_id=watched_product)
 and (select count(*) from public.price_watches where user_id=auth.uid())>=100 then raise exception 'Monitor limit reached'; end if;
 insert into public.price_watches(user_id,product_id,target_cents,alerts,alert_mode) values(auth.uid(),watched_product,price_target,true,alert_style)
 on conflict(user_id,product_id) do update set target_cents=excluded.target_cents,alerts=true,alert_mode=excluded.alert_mode,
 last_below_target=case when price_watches.target_cents is distinct from excluded.target_cents or not price_watches.alerts then false else price_watches.last_below_target end;
 update private.price_sources s set next_check_at=least(s.next_check_at,now()) where s.offer_id in (select id from public.price_offers where product_id=watched_product)
 and (s.last_success_at is null or s.last_success_at<now()-interval '1 hour');
end $$;
revoke all on function public.set_price_monitor(uuid,integer,text) from public,anon;
grant execute on function public.set_price_monitor(uuid,integer,text) to authenticated;

create or replace function public.claim_price_checks(worker_token text) returns jsonb language plpgsql security definer set search_path='' as $$
declare config private.price_monitor_config%rowtype; source record; result jsonb:='[]'; used integer;
begin
 if not pg_try_advisory_xact_lock(76290211) then return '[]'; end if;
 select * into config from private.price_monitor_config where singleton for update;
 if worker_token is distinct from config.worker_token then raise exception 'Worker unauthorized' using errcode='42501'; end if;
 if not config.enabled then return '[]'; end if;
 select count(*)*2 into used from private.price_check_runs where reserved_at>=date_trunc('day',now());
 for source in select s.*,o.url,o.product_id,p.size_ml,p.pack_count,p.currency,p.name from private.price_sources s join public.price_offers o on o.id=s.offer_id join public.price_products p on p.id=o.product_id
 where s.enabled and p.active and exists(select 1 from public.price_watches w where w.product_id=p.id)
 and s.next_check_at<=now() and (s.lease_until is null or s.lease_until<now())
 order by s.next_check_at limit least(2,greatest(0,(config.daily_limit-used)/2)) for update of s skip locked loop
   update private.price_sources set lease_token=gen_random_uuid(),lease_until=now()+interval '10 minutes',next_check_at=now()+interval '1 hour' where offer_id=source.offer_id returning lease_token into source.lease_token;
   insert into private.price_check_runs(id,offer_id) values(source.lease_token,source.offer_id);
   result:=result||jsonb_build_array(jsonb_build_object('offer_id',source.offer_id,'lease_token',source.lease_token,'url',source.url,'allowed_host',source.allowed_host,'expected_names',source.expected_names,'size_ml',source.size_ml,'pack_count',source.pack_count,'currency',source.currency));
 end loop;
 return result;
end $$;

create or replace function public.finish_price_check(check_id uuid,check_token uuid,observed_cents integer default null,is_available boolean default false,evidence jsonb default '{}',failure text default null) returns void
language plpgsql security definer set search_path='' as $$
declare src private.price_sources%rowtype; offer public.price_offers%rowtype; product public.price_products%rowtype; watcher record; old_fresh boolean; label text; winner public.price_offers%rowtype; below boolean; should_alert boolean;
begin
 select * into src from private.price_sources where offer_id=check_id for update;
 if not found or src.lease_token is distinct from check_token or src.lease_until<now() then raise exception 'Expired price check'; end if;
 if failure is not null then
   update private.price_sources set failures=failures+1,last_error=left(failure,100),lease_until=null,lease_token=null,next_check_at=now()+least(interval '24 hours',interval '1 hour'*power(2,least(failures,4))) where offer_id=check_id;
   update private.price_check_runs set finished_at=now(),outcome='failed',evidence=jsonb_build_object('error',left(failure,100)) where id=check_token; return;
 end if;
 if not src.enabled or not (select enabled from private.price_monitor_config where singleton) then raise exception 'Monitoring disabled'; end if;
 if observed_cents is null or observed_cents not between 100 and 999999 then raise exception 'Invalid price'; end if;
 select * into offer from public.price_offers where id=check_id for update;
 select * into product from public.price_products where id=offer.product_id;
 old_fresh:=offer.checked_at>now()-interval '2 hours' and offer.available;
 if offer.cents is not null and observed_cents<>offer.cents and coalesce((evidence->>'confirmed')::boolean,false)=false then raise exception 'Price change requires independent refetch'; end if;
 update public.price_offers set previous_cents=case when old_fresh then cents else null end,cents=observed_cents,checked_at=now(),available=is_available where id=check_id;
 insert into public.price_history(offer_id,cents) values(check_id,observed_cents);
 update private.price_sources set failures=0,last_error=null,last_success_at=now(),lease_until=null,lease_token=null where offer_id=check_id;
 update private.price_check_runs set finished_at=now(),outcome='verified',evidence=finish_price_check.evidence where id=check_token;
 -- Serialize monitor fanout per product, so two retailer changes cannot race the threshold state.
 perform pg_advisory_xact_lock(hashtextextended(product.id::text,76290213));
 select * into winner from public.price_offers where product_id=product.id and available and checked_at>now()-interval '2 hours' order by cents,id limit 1;
 for watcher in select w.* from public.price_watches w where w.product_id=product.id and w.alerts order by w.user_id for update loop
   below:=winner.id is not null and winner.cents<watcher.target_cents;
   should_alert:=case when watcher.target_cents is null then old_fresh and is_available and observed_cents<offer.cents else coalesce(below,false) and not watcher.last_below_target end;
   update public.price_watches set last_below_target=coalesce(below,false) where user_id=watcher.user_id and product_id=product.id;
   if should_alert and (watcher.last_alert_at is null or watcher.last_alert_at<now()-interval '24 hours') then
     label:=product.name||' is now NZ$'||to_char(winner.cents/100.0,'FM999990.00')||' at '||winner.retailer||'.';
     perform private.enqueue_drink2_push(watcher.user_id,'price-drop','Your price monitor',label,jsonb_build_object('screen','PriceMarket','productId',product.id,'alertMode',watcher.alert_mode),'price:'||watcher.user_id||':'||product.id||':'||to_char(now(),'YYYY-MM-DD'));
     update public.price_watches set last_alert_at=now() where user_id=watcher.user_id and product_id=product.id;
   end if;
 end loop;
end $$;

create or replace function private.tick_price_monitor() returns void language plpgsql security definer set search_path='' as $$
declare cfg private.price_monitor_config%rowtype;
begin
 select * into cfg from private.price_monitor_config where singleton;
 if not cfg.enabled or not exists(select 1 from private.price_sources s join public.price_offers o on o.id=s.offer_id join public.price_products p on p.id=o.product_id
 where s.enabled and p.active and s.next_check_at<=now() and (s.lease_until is null or s.lease_until<now()) and exists(select 1 from public.price_watches w where w.product_id=p.id)) then return; end if;
 perform net.http_post(url:='https://aanlrvuwtmunkbmejoeg.supabase.co/functions/v1/price-monitor',headers:=jsonb_build_object('Content-Type','application/json','x-price-worker-token',cfg.worker_token),body:='{}'::jsonb,timeout_milliseconds:=120000);
 update private.price_monitor_config set last_invoked_at=now() where singleton;
end $$;

create or replace function private.cancel_price_watch_pushes() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='DELETE' or new.alerts=false or new.target_cents is distinct from old.target_cents or new.alert_mode is distinct from old.alert_mode then
   update private.drink2_push_jobs set status='failed',last_error='Price monitor changed',updated_at=now() where recipient=old.user_id and kind='price-drop' and payload->'data'->>'productId'=old.product_id::text and status='pending';
 end if; return null;
end $$;
drop trigger price_watch_cancel_push on public.price_watches;
create trigger price_watch_cancel_push after update of alerts,target_cents,alert_mode or delete on public.price_watches for each row execute function private.cancel_price_watch_pushes();

-- Preserve the existing delivery/auth/receipt logic and change only price-alert sound selection.
do $migration$
declare definition text; old_sound text; new_sound text;
begin
 select pg_get_functiondef('private.dispatch_drink2_push()'::regprocedure) into definition;
 old_sound:=$old$'sound',case when j.audible then 'bell.wav' else null end,'channelId',case when j.audible then 'drink-bell-v1' else 'drink-silent-v1' end$old$;
 new_sound:=$new$'sound',case when j.audible and (j.kind<>'price-drop' or j.payload->'data'->>'alertMode'='ringtone') then 'bell.wav' else null end,'channelId',case when j.kind='price-drop' then case when j.audible and j.payload->'data'->>'alertMode'='ringtone' then 'drink-price-ring-v1' else 'drink-price-notification-v1' end else case when j.audible then 'drink-bell-v1' else 'drink-silent-v1' end end$new$;
 if position(old_sound in definition)=0 then raise exception 'Push dispatcher changed; review sound patch'; end if;
 execute replace(definition,old_sound,new_sound);
end $migration$;
notify pgrst,'reload schema';
