-- Full-menu exclusions are independent from physical stock. A bottle can be absent from the
-- normal stocked menu while still being available under "Let guests order anything".
alter table public.event_bar_items
  add column if not exists guest_disabled boolean not null default false;

comment on column public.event_bar_items.guest_disabled is
  'When guests_can_order_anything is enabled, hides only this item from the guest menu.';
