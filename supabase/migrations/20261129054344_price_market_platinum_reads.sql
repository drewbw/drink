-- Price market reads and monitors are drink2 Platinum only.
create or replace function public.get_price_market(market_country text DEFAULT 'NZ'::text)
returns jsonb language sql stable security definer set search_path = '' as $function$
 select case when auth.uid() is null then null
 when not private.is_platinum(auth.uid()) then jsonb_build_object('enabled',(select enabled from private.price_monitor_config where singleton),'platinum',false,'products','[]'::jsonb,'watches','[]'::jsonb,'suggested','[]'::jsonb)
 else jsonb_build_object('enabled',(select enabled from private.price_monitor_config where singleton),'platinum',true,
 'products',coalesce((select jsonb_agg(private.price_product_document(p,true) order by w.created_at desc) from public.price_products p join public.price_watches w on w.product_id=p.id where p.active and p.country=market_country and w.user_id=auth.uid()),'[]'::jsonb),
 'watches',coalesce((select jsonb_agg(jsonb_build_object('product_id',w.product_id,'target_cents',w.target_cents,'alerts',w.alerts,'alert_mode',w.alert_mode)) from public.price_watches w join public.price_products p on p.id=w.product_id where w.user_id=auth.uid() and p.active and p.country=market_country),'[]'::jsonb),
 'suggested',coalesce((select jsonb_agg(private.price_product_document(p,true) order by g.position) from private.price_market_suggestions g join public.price_products p on p.id=g.product_id where p.active and p.country=market_country),'[]'::jsonb)) end
$function$;

create or replace function public.get_price_catalogue()
returns jsonb language sql stable security definer set search_path = '' as $function$
 select case when auth.uid() is null or not private.is_platinum(auth.uid()) then null else coalesce((select jsonb_agg(private.price_product_document(p,false) order by p.catalogue_rank,p.name) from (select * from public.price_products where active and country='NZ' and canonical_id is null order by catalogue_rank,name limit 1000) p),'[]'::jsonb) end
$function$;

create or replace function public.set_price_monitor(watched_product uuid, price_target integer, alert_style text DEFAULT 'notification'::text)
returns void language plpgsql security definer set search_path = '' as $function$
begin
 watched_product:=(select coalesce(p.canonical_id,p.id) from public.price_products p where p.id=watched_product);
 if auth.uid() is null then raise exception 'Sign in required'; end if;
 if not private.is_platinum(auth.uid()) then raise exception 'Price monitors are a drink2 Platinum feature.' using errcode='42501', hint='platinum_required'; end if;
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
 and (s.last_success_at is null or s.last_success_at<now()-interval '20 hours');
end $function$;
