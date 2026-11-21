-- Retain a real downward market trend after a same-price refresh clears previous_cents.
do $$
declare definition text;
begin
 select pg_get_functiondef('public.get_home_price_market()'::regprocedure) into definition;
 if position('o.previous_cents>o.cents' in definition)=0 then raise exception 'Review Home trend patch'; end if;
 execute replace(definition,'o.previous_cents>o.cents','exists(select 1 from public.price_history h where h.offer_id=o.id and h.available and h.checked_at>now()-interval ''24 hours'' and h.cents>o.cents)');
end $$;
create index if not exists price_check_runs_source_time on private.price_check_runs(offer_id,reserved_at desc);
