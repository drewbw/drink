alter table public.event_photos
  add column if not exists taken_at timestamptz;

update public.event_photos
set taken_at = created_at
where taken_at is null;

alter table public.event_photos
  alter column taken_at set default now(),
  alter column taken_at set not null;

-- The generic option is gone. Existing shelves keep their selection as Red Bull, while V remains
-- a distinct choice in the application catalogue.
delete from public.event_bar_items as generic
where generic.item_key = 'energy-drink'
  and exists (
    select 1
    from public.event_bar_items as branded
    where branded.event_id = generic.event_id
      and branded.kind = generic.kind
      and branded.item_key = 'red-bull'
  );

update public.event_bar_items
set item_key = 'red-bull', name = 'Red Bull'
where item_key = 'energy-drink';
