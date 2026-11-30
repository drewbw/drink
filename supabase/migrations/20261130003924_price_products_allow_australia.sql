-- The price market now covers Australia (AUD) as well as New Zealand (NZD).
do $$
declare c record;
begin
  for c in select conname from pg_constraint where conrelid = 'public.price_products'::regclass and contype = 'c'
    and (pg_get_constraintdef(oid) like '%country = ''NZ''%' or pg_get_constraintdef(oid) like '%currency = ''NZD''%') loop
    execute format('alter table public.price_products drop constraint %I', c.conname);
  end loop;
end $$;
alter table public.price_products add constraint price_products_country_check check (country in ('NZ', 'AU'));
alter table public.price_products add constraint price_products_currency_check check ((country = 'NZ' and currency = 'NZD') or (country = 'AU' and currency = 'AUD'));
