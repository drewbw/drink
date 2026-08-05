alter table public.events
  add column event_type text not null default 'other'
    check (event_type in ('wedding', 'party', 'festival', 'break', 'tea', 'meal', 'other')),
  add column join_code text not null default upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));

create unique index events_join_code_unique on public.events (join_code);

create table public.event_people (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  user_id uuid references auth.users(id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 80),
  role text not null check (role in ('bartender', 'friend', 'guest')),
  added_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create index event_people_event_id_idx on public.event_people (event_id);
create index event_people_user_id_idx on public.event_people (user_id) where user_id is not null;
create unique index event_people_registered_unique
  on public.event_people (event_id, user_id)
  where user_id is not null;

alter table public.event_people enable row level security;

grant select, insert, update, delete on public.event_people to authenticated;

create or replace function private.owns_event(target_event_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.events
    where id = target_event_id
      and owner_id = (select auth.uid())
  );
$$;

revoke all on function private.owns_event(uuid) from public, anon, authenticated;

create policy "Event members can read joined events"
on public.events for select
to authenticated
using (
  exists (
    select 1
    from public.event_people
    where event_people.event_id = events.id
      and event_people.user_id = (select auth.uid())
  )
);

create policy "Owners can read event people"
on public.event_people for select
to authenticated
using ((select private.owns_event(event_id)));

create policy "People can read their own roster entry"
on public.event_people for select
to authenticated
using (user_id = (select auth.uid()));

create policy "Owners can add event people"
on public.event_people for insert
to authenticated
with check (
  (select private.owns_event(event_id))
  and added_by = (select auth.uid())
);

create policy "Owners can update event people"
on public.event_people for update
to authenticated
using ((select private.owns_event(event_id)))
with check (
  (select private.owns_event(event_id))
  and added_by = (select auth.uid())
);

create policy "Owners can remove event people"
on public.event_people for delete
to authenticated
using ((select private.owns_event(event_id)));

create or replace function public.join_event_by_code(invite_code text)
returns table (
  event_id uuid,
  title text,
  event_type text,
  starts_at timestamptz,
  join_code text
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := (select auth.uid());
  matched_event public.events%rowtype;
  member_name text;
begin
  if current_user_id is null then
    raise exception 'Authentication required';
  end if;

  select *
  into matched_event
  from public.events
  where public.events.join_code = upper(trim(invite_code))
    and public.events.status <> 'cancelled'
  limit 1;

  if matched_event.id is null then
    raise exception 'Event not found';
  end if;

  if matched_event.owner_id <> current_user_id
    and not exists (
      select 1
      from public.event_people
      where public.event_people.event_id = matched_event.id
        and public.event_people.user_id = current_user_id
    ) then
    select display_name
    into member_name
    from public.profiles
    where id = current_user_id;

    insert into public.event_people (event_id, user_id, name, role, added_by)
    values (
      matched_event.id,
      current_user_id,
      coalesce(nullif(trim(member_name), ''), 'Guest'),
      'guest',
      current_user_id
    );
  end if;

  return query
  select
    matched_event.id,
    matched_event.title,
    matched_event.event_type,
    matched_event.starts_at,
    matched_event.join_code;
end;
$$;

revoke all on function public.join_event_by_code(text) from public, anon, authenticated;
grant execute on function public.join_event_by_code(text) to authenticated;
