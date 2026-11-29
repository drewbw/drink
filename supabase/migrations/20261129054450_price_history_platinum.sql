-- Bottle price history is part of the drink2 Platinum price market.
create or replace function public.get_bottle_price_history(bottle uuid, period text DEFAULT 'all'::text, retailer_offer uuid DEFAULT NULL::uuid, before_at timestamp with time zone DEFAULT NULL::timestamp with time zone, before_offer uuid DEFAULT NULL::uuid, as_of timestamp with time zone DEFAULT NULL::timestamp with time zone)
returns jsonb language plpgsql stable security definer set search_path = '' as $function$
declare product public.price_products%rowtype; anchor timestamptz:=least(coalesce(as_of,now()),now()); since_at timestamptz; rows jsonb; stats jsonb; charts jsonb; more boolean; cursor_at timestamptz; cursor_offer uuid;
begin
 if auth.uid() is null then raise exception 'Sign in required' using errcode='42501'; end if;
 if not private.is_platinum(auth.uid()) then raise exception 'The price market is a drink2 Platinum feature.' using errcode='42501', hint='platinum_required'; end if;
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
end $function$;
