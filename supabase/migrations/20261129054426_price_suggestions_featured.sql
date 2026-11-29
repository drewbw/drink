-- The four suggested bottles are checked daily so the default market grid always has prices.
update private.price_sources s set featured = true, failures = 0, next_check_at = least(s.next_check_at, now())
where s.offer_id in (select o.id from public.price_offers o join private.price_market_suggestions g on g.product_id = o.product_id);
