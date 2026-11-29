-- The four bottles shown on the price market before a member sets up their own monitors.
create table if not exists private.price_market_suggestions (
  product_id uuid primary key references public.price_products(id) on delete cascade,
  position integer not null
);
alter table private.price_market_suggestions enable row level security;
revoke all on private.price_market_suggestions from anon, authenticated;
insert into private.price_market_suggestions(product_id, position) values
  ('cfc074ca-502e-48d6-966a-20d33d6e2019', 1),
  ('7acbc8f8-0e37-4741-94c9-27e1bfcea63f', 2),
  ('569590cf-37e2-4686-a73f-bb383e8c5e88', 3),
  ('25333289-cb80-4ad8-ac7a-7ece406b9359', 4)
on conflict (product_id) do update set position = excluded.position;

create or replace function private.price_watched_by_member(product uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.price_watches w where w.product_id = product and private.is_platinum(w.user_id));
$$;
revoke all on function private.price_watched_by_member(uuid) from public, anon, authenticated;
