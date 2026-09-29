-- New events start with ice only. Every pour, mixer, and water shown to guests must have been
-- deliberately switched on by the host or a bartender in the stock screen.

create or replace function private.default_bar_stock()
returns table (kind text, item_key text, name text, sort_position integer)
language sql
immutable
set search_path = ''
as $$
  select *
  from (values
    ('water'::text, 'ice'::text, 'Ice'::text, -1::integer)
  ) as stock(kind, item_key, name, sort_position);
$$;

-- These rows came from the historical automatic seed. Take them off existing guest menus once;
-- the stock catalog keeps every option available for the bar team to switch back on explicitly.
update public.event_bar_items
set available = false
where item_key <> 'ice'
  and custom = false
  and item_key in (
    'still-water', 'sparkling-water', 'soda-water', 'tonic-water',
    'coke', 'cola', 'lemonade', 'orange-juice', 'lime-cordial'
  );
