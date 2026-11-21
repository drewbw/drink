-- Coffee is stocked like everything else behind the bar: beans, milks, syrups and the rest live on
-- their own 'coffee' shelf so they never appear among spirits, mixers or water.
alter table public.event_bar_items drop constraint event_bar_items_kind_check;
alter table public.event_bar_items add constraint event_bar_items_kind_check
  check (kind = any (array['alcohol'::text, 'mixer'::text, 'water'::text, 'cocktail'::text, 'coffee'::text]));
