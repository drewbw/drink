-- "Cola" becomes "Coke" everywhere. The slug is stored on every stocked bar and referenced by the
-- cocktail recipes, so renaming the label alone would strand every existing row as an unrecognised
-- custom item — the key has to move with it.

create or replace function private.default_bar_stock()
returns table (kind text, item_key text, name text, sort_position integer)
language sql
immutable
set search_path = ''
as $$
  select *
  from (values
    ('water'::text, 'ice'::text, 'Ice'::text, -1::integer),
    ('water', 'still-water', 'Still water', 0),
    ('water', 'sparkling-water', 'Sparkling water', 1),
    ('water', 'soda-water', 'Soda water', 2),
    ('water', 'tonic-water', 'Tonic water', 3),
    ('mixer', 'coke', 'Coke', 0),
    ('mixer', 'lemonade', 'Lemonade', 1),
    ('mixer', 'orange-juice', 'Orange juice', 2),
    ('mixer', 'lime-cordial', 'Lime cordial', 3)
  ) as stock(kind, item_key, name, sort_position);
$$;

-- A bar that already had a hand-typed "Coke" would collide with the renamed row on
-- (event_id, kind, item_key). The catalog row carries the stock count, so the typed duplicate goes.
delete from public.event_bar_items as typed
where typed.kind = 'mixer'
  and typed.item_key in ('coke', 'diet-coke')
  and exists (
    select 1 from public.event_bar_items as canon
    where canon.event_id = typed.event_id
      and canon.kind = 'mixer'
      and canon.item_key = replace(typed.item_key, 'coke', 'cola')
  );

update public.event_bar_items
set item_key = 'coke', name = 'Coke', custom = false
where kind = 'mixer' and item_key = 'cola';

update public.event_bar_items
set item_key = 'diet-coke', name = 'Diet coke', custom = false
where kind = 'mixer' and item_key = 'diet-cola';

-- Tickets already poured keep reading correctly, and the recap counts them under the new name.
update public.drink_requests
set mixer = regexp_replace(mixer, 'Cola', 'Coke', 'gi')
where mixer ilike '%cola%' and mixer not ilike '%colada%';

update public.drink_requests
set drink_name = regexp_replace(drink_name, 'Cola', 'Coke', 'gi')
where drink_name ilike '%cola%' and drink_name not ilike '%colada%';

update public.drink_presets
set mixer = regexp_replace(mixer, 'Cola', 'Coke', 'gi')
where mixer ilike '%cola%' and mixer not ilike '%colada%';
