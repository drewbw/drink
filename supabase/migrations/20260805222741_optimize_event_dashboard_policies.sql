drop policy if exists "Owners and people can read event roster" on public.event_people;
create index if not exists events_ended_by_idx on public.events (ended_by) where ended_by is not null;
