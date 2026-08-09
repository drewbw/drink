-- Ice is behind every bar and runs out at every party, so it is stocked by default on every event
-- and pinned to the bar team's stock list. Switching it off is the signal that matters: it drops
-- "on the rocks" off the guest builder the moment the last bag goes.
--
-- The seed helper's output column is renamed here, which CREATE OR REPLACE cannot do — a RETURNS
-- TABLE column is an OUT parameter, and renaming one raises "cannot change name of input parameter".
-- It has to be dropped, and the trigger that reads the column recreated alongside it.

drop function if exists private.stock_new_event_bar() cascade;
drop function if exists private.default_bar_stock();

create function private.default_bar_stock()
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
    ('mixer', 'cola', 'Cola', 0),
    ('mixer', 'lemonade', 'Lemonade', 1),
    ('mixer', 'orange-juice', 'Orange juice', 2),
    ('mixer', 'lime-cordial', 'Lime cordial', 3)
  ) as stock(kind, item_key, name, sort_position);
$$;

create function private.stock_new_event_bar()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.event_bar_items (event_id, kind, item_key, name, position, created_by)
  select new.id, stock.kind, stock.item_key, stock.name, stock.sort_position, new.owner_id
  from private.default_bar_stock() as stock
  on conflict (event_id, kind, item_key) do nothing;
  return new;
end;
$$;

-- The cascade above took the trigger with the function, so it goes back on.
drop trigger if exists stock_new_event_bar on public.events;
create trigger stock_new_event_bar
after insert on public.events
for each row execute function private.stock_new_event_bar();

insert into public.event_bar_items (event_id, kind, item_key, name, position, created_by)
select events.id, 'water', 'ice', 'Ice', -1, events.owner_id
from public.events
on conflict (event_id, kind, item_key) do nothing;

-- Ice is never "not carried in", so it can never be switched off the bar entirely. Running out is a
-- count of zero, which the stock tab handles; the line itself stays put.
update public.event_bar_items set available = true where item_key = 'ice';
