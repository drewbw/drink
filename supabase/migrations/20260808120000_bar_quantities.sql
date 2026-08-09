-- The bar team counts bottles, not just names them. A line that hits zero drops off the guest menu
-- on its own, so nobody orders the whiskey ten minutes after the last of it went in a glass.
-- Null means the line is stocked but nobody is counting it.
alter table public.event_bar_items
  add column if not exists quantity integer;

alter table public.event_bar_items drop constraint if exists event_bar_items_quantity_check;
alter table public.event_bar_items
  add constraint event_bar_items_quantity_check check (quantity is null or quantity between 0 and 999);
