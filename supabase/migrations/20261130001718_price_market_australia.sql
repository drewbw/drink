-- Australian price market. Platinum members pick NZ or AU (asked the first time they open the market,
-- changeable in Settings). Their country decides the catalogue, suggestions, Home deals and currency.
alter table public.notification_preferences add column if not exists price_country text
  check (price_country is null or price_country in ('NZ', 'AU'));

create or replace function private.my_price_country()
returns text language sql stable security definer set search_path = '' as $$
  select coalesce((select price_country from public.notification_preferences where user_id = auth.uid()), 'NZ');
$$;

create or replace function public.set_price_country(country text)
returns text language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  if country is null or country not in ('NZ', 'AU') then raise exception 'Choose New Zealand or Australia'; end if;
  insert into public.notification_preferences (user_id, price_country) values (auth.uid(), country)
  on conflict (user_id) do update set price_country = excluded.price_country, updated_at = now();
  return country;
end $$;
revoke all on function public.set_price_country(text) from public, anon;
grant execute on function public.set_price_country(text) to authenticated;

-- The market for the member's own country (or an explicit one), plus whether they have chosen yet.
create or replace function public.get_price_market_v2(market_country text default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare saved text; resolved text;
begin
  if auth.uid() is null then return null; end if;
  select price_country into saved from public.notification_preferences where user_id = auth.uid();
  resolved := coalesce(case when market_country in ('NZ', 'AU') then market_country end, saved, 'NZ');
  return public.get_price_market(resolved) || jsonb_build_object('country', resolved, 'country_chosen', saved is not null);
end $$;
revoke all on function public.get_price_market_v2(text) from public, anon;
grant execute on function public.get_price_market_v2(text) to authenticated;

create or replace function public.get_price_catalogue(market_country text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select case when auth.uid() is null or not private.is_platinum(auth.uid()) then null else coalesce((select jsonb_agg(private.price_product_document(p,false) order by p.catalogue_rank,p.name)
    from (select * from public.price_products where active and country = coalesce(case when market_country in ('NZ','AU') then market_country end, private.my_price_country()) and canonical_id is null order by catalogue_rank,name limit 1000) p),'[]'::jsonb) end
$$;
revoke all on function public.get_price_catalogue(text) from public, anon;
grant execute on function public.get_price_catalogue(text) to authenticated;

-- Home drops and deals only from the member's own country.
create or replace function public.get_home_price_market()
returns jsonb language sql stable security definer set search_path = '' as $function$
 select case when auth.uid() is null then null else jsonb_build_object(
 'drops',coalesce((select jsonb_agg(private.price_product_document(p,true)) from (select p.* from public.price_products p where p.active and p.country=private.my_price_country() and exists(select 1 from public.price_watches w where w.user_id=auth.uid() and w.product_id=p.id)
 and exists(select 1 from public.price_offers o where o.product_id=p.id and o.available and o.checked_at>now()-interval '2 hours' and exists(select 1 from public.price_history h where h.offer_id=o.id and h.available and h.checked_at>now()-interval '24 hours' and h.cents>o.cents)) order by p.name limit 20) p),'[]'::jsonb),
 'sales',coalesce((select jsonb_agg(doc) from (select private.price_product_document(p,true)||jsonb_build_object('sale_offer_id',o.id) as doc from public.price_products p join public.price_offers o on o.product_id=p.id join private.price_sources s on s.offer_id=o.id
 where p.active and p.country=private.my_price_country() and s.featured and o.available and o.checked_at>now()-interval '3 hours' and o.reference_checked_at>now()-interval '3 hours' and o.reference_cents>o.cents order by p.catalogue_rank limit 6) deals),'[]'::jsonb)) end
$function$;

-- Price history covers both markets.
create or replace function public.get_bottle_price_history(bottle uuid, period text DEFAULT 'all'::text, retailer_offer uuid DEFAULT NULL::uuid, before_at timestamp with time zone DEFAULT NULL::timestamp with time zone, before_offer uuid DEFAULT NULL::uuid, as_of timestamp with time zone DEFAULT NULL::timestamp with time zone)
returns jsonb language plpgsql stable security definer set search_path = '' as $function$
declare product public.price_products%rowtype; anchor timestamptz:=least(coalesce(as_of,now()),now()); since_at timestamptz; rows jsonb; stats jsonb; charts jsonb; more boolean; cursor_at timestamptz; cursor_offer uuid;
begin
 if auth.uid() is null then raise exception 'Sign in required' using errcode='42501'; end if;
 if not private.is_platinum(auth.uid()) then raise exception 'The price market is a drink2 Platinum feature.' using errcode='42501', hint='platinum_required'; end if;
 if period is null or period not in ('all','1d','1w','1m','3m','1y') then raise exception 'Invalid history period'; end if;
 if (before_at is null)<>(before_offer is null) then raise exception 'Incomplete history cursor'; end if;
 select p.* into product from public.price_products p where p.id=(select coalesce(a.canonical_id,a.id) from public.price_products a where a.id=bottle) and p.active and p.country in ('NZ','AU');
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
end $function$;
