create index event_people_added_by_idx on public.event_people (added_by);

drop policy "Owners can read their events" on public.events;
drop policy "Event members can read joined events" on public.events;

create policy "Owners and members can read events"
on public.events for select
to authenticated
using (
  owner_id = (select auth.uid())
  or exists (
    select 1
    from public.event_people
    where event_people.event_id = events.id
      and event_people.user_id = (select auth.uid())
  )
);

drop policy "Owners can read event people" on public.event_people;
drop policy "People can read their own roster entry" on public.event_people;

create policy "Owners and people can read event roster"
on public.event_people for select
to authenticated
using (
  (select private.owns_event(event_id))
  or user_id = (select auth.uid())
);
