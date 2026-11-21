-- Every catalogue listing starts with its genuine recorded observation, never an invented price.
insert into public.price_history(offer_id,checked_at,cents,available)
select o.id,o.checked_at,o.cents,o.available from public.price_offers o join public.price_products p on p.id=o.product_id
where p.active and o.cents is not null and o.checked_at is not null on conflict do nothing;

-- Keep price observations permanently; only operational diagnostics expire.
select cron.alter_job(job_id:=jobid,command:=$job$delete from private.price_check_runs where reserved_at<now()-interval '30 days';$job$)
from cron.job where jobname='drink2-price-history-retention';

-- Overview charts span all recorded dates while keeping their payload bounded.
create function private.price_history_chart(listing uuid, since_at timestamptz default null, until_at timestamptz default now()) returns jsonb
language sql stable security definer set search_path='' as $$
 with ranked as (
  select h.*,row_number() over(order by checked_at) as position,count(*) over() as total,
   lag(available) over(order by checked_at) as previous_available,lead(available) over(order by checked_at) as next_available,
   ntile(160) over(order by checked_at) as bucket
  from public.price_history h where h.offer_id=listing and (since_at is null or h.checked_at>=since_at) and h.checked_at<=until_at
 ), extrema as (
  select *,row_number() over(partition by bucket order by cents,checked_at) as low_rank,
   row_number() over(partition by bucket order by cents desc,checked_at) as high_rank from ranked
 )
 select coalesce(jsonb_agg(jsonb_build_object('at',checked_at,'cents',cents,'available',available) order by checked_at),'[]'::jsonb)
 from extrema where total<=720 or position in (1,total) or low_rank=1 or high_rank=1 or available is distinct from previous_available or available is distinct from next_available
$$;
revoke all on function private.price_history_chart(uuid,timestamptz,timestamptz) from public,anon,authenticated;

do $patch$
declare definition text; old_query text;
begin
 select pg_get_functiondef('private.price_product_document(public.price_products,boolean)'::regprocedure) into definition;
 old_query:=$old$coalesce((select jsonb_agg(jsonb_build_object('at',h.checked_at,'cents',h.cents,'available',h.available) order by h.checked_at) from (select checked_at,cents,available from public.price_history where offer_id=o.id and checked_at>now()-interval '30 days' order by checked_at desc limit 720) h),'[]'::jsonb)$old$;
 if position(old_query in definition)=0 then raise exception 'Review overview history patch'; end if;
 execute replace(definition,old_query,'private.price_history_chart(o.id)');
 select pg_get_functiondef('public.finish_price_check(uuid,uuid,integer,boolean,jsonb,text)'::regprocedure) into definition;
 old_query:=$old$next_check_at=now()+least(interval '24 hours',interval '1 hour'*power(2,least(failures,4)))$old$;
 if position(old_query in definition)=0 then raise exception 'Review catalogue backoff patch'; end if;
 execute replace(definition,old_query,$new$next_check_at=now()+case when not src.featured and not exists(select 1 from public.price_watches w join public.price_offers o on o.product_id=w.product_id where o.id=check_id) then interval '24 hours' else least(interval '24 hours',interval '1 hour'*power(2,least(failures,4))) end$new$);
end $patch$;

-- Complete exact history is keyset-paged; chart extrema never replace the underlying observations.
create function public.get_bottle_price_history(bottle uuid, period text default 'all', retailer_offer uuid default null,
 before_at timestamptz default null,before_offer uuid default null,as_of timestamptz default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare product public.price_products%rowtype; anchor timestamptz:=least(coalesce(as_of,now()),now()); since_at timestamptz; rows jsonb; stats jsonb; charts jsonb; more boolean; cursor_at timestamptz; cursor_offer uuid;
begin
 if auth.uid() is null then raise exception 'Sign in required' using errcode='42501'; end if;
 if period is null or period not in ('all','1d','1w','1m','3m','1y') then raise exception 'Invalid history period'; end if;
 if (before_at is null)<>(before_offer is null) then raise exception 'Incomplete history cursor'; end if;
 select p.* into product from public.price_products p where p.id=(select coalesce(a.canonical_id,a.id) from public.price_products a where a.id=bottle) and p.active and p.country='NZ';
 if not found then raise exception 'Bottle unavailable'; end if;
 if retailer_offer is not null and not exists(select 1 from public.price_offers o where o.id=retailer_offer and o.product_id=product.id) then raise exception 'Retailer does not match this bottle'; end if;
 since_at:=case period when '1d' then anchor-interval '1 day' when '1w' then anchor-interval '7 days' when '1m' then anchor-interval '1 month' when '3m' then anchor-interval '3 months' when '1y' then anchor-interval '1 year' else null end;
 select jsonb_build_object('count',count(*),'first_at',min(h.checked_at),'last_at',max(h.checked_at),'low_cents',min(h.cents) filter(where h.available),'high_cents',max(h.cents) filter(where h.available)) into stats
 from public.price_history h join public.price_offers o on o.id=h.offer_id where o.product_id=product.id and (retailer_offer is null or o.id=retailer_offer) and (since_at is null or h.checked_at>=since_at) and h.checked_at<=anchor;
 select coalesce(jsonb_agg(jsonb_build_object('offer_id',o.id,'retailer',o.retailer,'points',private.price_history_chart(o.id,since_at,anchor)) order by o.retailer),'[]'::jsonb) into charts
 from public.price_offers o where o.product_id=product.id and (retailer_offer is null or o.id=retailer_offer);
 with page as (
  select h.checked_at,h.offer_id,h.cents,h.available,o.retailer from public.price_history h join public.price_offers o on o.id=h.offer_id
  where o.product_id=product.id and (retailer_offer is null or o.id=retailer_offer) and (since_at is null or h.checked_at>=since_at) and h.checked_at<=anchor
   and (before_at is null or (h.checked_at,h.offer_id)<(before_at,before_offer))
  order by h.checked_at desc,h.offer_id desc limit 201
 ), numbered as (select *,row_number() over(order by checked_at desc,offer_id desc) as n from page)
 select coalesce(jsonb_agg(jsonb_build_object('at',checked_at,'offer_id',offer_id,'cents',cents,'available',available,'retailer',retailer) order by checked_at desc,offer_id desc) filter(where n<=200),'[]'::jsonb),coalesce(bool_or(n=201),false),
  max(checked_at) filter(where n=200),(array_agg(offer_id) filter(where n=200))[1] into rows,more,cursor_at,cursor_offer from numbered;
 return jsonb_build_object('product',private.price_product_document(product,false),'period',period,'as_of',anchor,'summary',stats,'series',charts,'observations',rows,'next',case when more then jsonb_build_object('at',cursor_at,'offer_id',cursor_offer) else null end);
end $$;
revoke all on function public.get_bottle_price_history(uuid,text,uuid,timestamptz,uuid,timestamptz) from public,anon;
grant execute on function public.get_bottle_price_history(uuid,text,uuid,timestamptz,uuid,timestamptz) to authenticated;

create or replace function public.claim_price_checks(worker_token text) returns jsonb language plpgsql security definer set search_path='' as $$
declare config private.price_monitor_config%rowtype; source record; result jsonb:='[]'; used integer;
begin
 if not pg_try_advisory_xact_lock(76290211) then return '[]'; end if;
 select * into config from private.price_monitor_config where singleton for update;
 if worker_token is distinct from config.worker_token then raise exception 'Worker unauthorized' using errcode='42501'; end if;
 if not config.enabled then return '[]'; end if;
 select count(*)*2 into used from private.price_check_runs where reserved_at>=date_trunc('day',now());
 for source in select s.*,o.url,o.product_id,p.size_ml,p.pack_count,p.currency,exists(select 1 from public.price_watches w where w.product_id=p.id) as watched
  from private.price_sources s join public.price_offers o on o.id=s.offer_id join public.price_products p on p.id=o.product_id
  where s.enabled and p.active and s.next_check_at<=now() and (s.lease_until is null or s.lease_until<now())
  order by watched desc,s.featured desc,s.next_check_at limit least(2,greatest(0,(config.daily_limit-used)/2)) for update of s skip locked loop
  update private.price_sources set lease_token=gen_random_uuid(),lease_until=now()+interval '10 minutes',next_check_at=now()+case when source.watched then interval '1 hour' when source.featured then interval '2 hours' else interval '24 hours' end
   where offer_id=source.offer_id returning lease_token into source.lease_token;
  insert into private.price_check_runs(id,offer_id) values(source.lease_token,source.offer_id);
  result:=result||jsonb_build_array(jsonb_build_object('offer_id',source.offer_id,'lease_token',source.lease_token,'url',source.url,'allowed_host',source.allowed_host,'expected_names',source.expected_names,'size_ml',source.size_ml,'pack_count',source.pack_count,'currency',source.currency));
 end loop; return result;
end $$;
create or replace function private.tick_price_monitor() returns void language plpgsql security definer set search_path='' as $$
declare cfg private.price_monitor_config%rowtype;
begin
 select * into cfg from private.price_monitor_config where singleton;
 if not cfg.enabled or not exists(select 1 from private.price_sources s join public.price_offers o on o.id=s.offer_id join public.price_products p on p.id=o.product_id
  where s.enabled and p.active and s.next_check_at<=now() and (s.lease_until is null or s.lease_until<now())) then return; end if;
 if (select count(*)*2 from private.price_check_runs where reserved_at>=date_trunc('day',now()))>=cfg.daily_limit then return; end if;
 perform net.http_post(url:='https://aanlrvuwtmunkbmejoeg.supabase.co/functions/v1/price-monitor',headers:=jsonb_build_object('Content-Type','application/json','x-price-worker-token',cfg.worker_token),body:='{}'::jsonb,timeout_milliseconds:=120000);
 update private.price_monitor_config set last_invoked_at=now() where singleton;
end $$;
notify pgrst,'reload schema';
