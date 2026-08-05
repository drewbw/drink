alter table public.events
  add column if not exists ended_at timestamptz,
  add column if not exists ended_by uuid references auth.users(id) on delete set null;

create or replace function private.can_manage_event(target_event_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select private.owns_event(target_event_id)) or exists (
    select 1
    from public.event_people
    where event_id = target_event_id
      and user_id = (select auth.uid())
      and role in ('host', 'bartender')
  );
$$;

revoke all on function private.can_manage_event(uuid) from public, anon, authenticated;
grant execute on function private.can_manage_event(uuid) to authenticated;

drop policy if exists "Owners can read event people" on public.event_people;
drop policy if exists "People can read their own roster entry" on public.event_people;

create policy "Event members can read the event roster"
on public.event_people for select
to authenticated
using (
  (select private.owns_event(event_id))
  or (select private.is_event_member(event_id))
);

create table public.event_drinks (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  served_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create index event_drinks_event_created_idx on public.event_drinks (event_id, created_at desc);
create index event_drinks_server_idx on public.event_drinks (served_by, event_id);

alter table public.event_drinks enable row level security;
grant select on public.event_drinks to authenticated;

create policy "Event members can read drink activity"
on public.event_drinks for select
to authenticated
using (
  (select private.owns_event(event_id))
  or (select private.is_event_member(event_id))
);

create or replace function private.preview_event_join(invite_token text, invite_code text)
returns table (event_id uuid, title text, event_type text, starts_at timestamptz, event_status text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := (select auth.uid());
  matched_event public.events%rowtype;
begin
  if current_user_id is null then
    raise exception 'Authentication required';
  end if;

  if nullif(trim(invite_token), '') is not null then
    select events.* into matched_event
    from public.event_invites
    join public.events as events on events.id = event_invites.event_id
    where event_invites.token = lower(trim(invite_token))
      and event_invites.revoked_at is null
      and events.status <> 'cancelled'
    limit 1;
  elsif nullif(trim(invite_code), '') is not null then
    select * into matched_event
    from public.events
    where join_code = upper(trim(invite_code))
      and status <> 'cancelled'
    limit 1;
  end if;

  if matched_event.id is null then
    raise exception 'Event not found';
  end if;

  return query select matched_event.id, matched_event.title, matched_event.event_type,
    matched_event.starts_at, matched_event.status;
end;
$$;

create or replace function private.join_event_with_role(invite_token text, invite_code text, selected_role text)
returns table (event_id uuid, title text, event_type text, starts_at timestamptz, joined_role text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := (select auth.uid());
  matched_event public.events%rowtype;
  current_person public.event_people%rowtype;
  member_name text;
begin
  if current_user_id is null then
    raise exception 'Authentication required';
  end if;
  if selected_role not in ('host', 'bartender', 'guest') then
    raise exception 'Choose a valid event role';
  end if;

  if nullif(trim(invite_token), '') is not null then
    select events.* into matched_event
    from public.event_invites
    join public.events as events on events.id = event_invites.event_id
    where event_invites.token = lower(trim(invite_token))
      and event_invites.revoked_at is null
      and events.status <> 'cancelled'
    limit 1;
  elsif nullif(trim(invite_code), '') is not null then
    select * into matched_event
    from public.events
    where join_code = upper(trim(invite_code))
      and status <> 'cancelled'
    limit 1;
  end if;

  if matched_event.id is null then
    raise exception 'Event not found';
  end if;

  select * into current_person
  from public.event_people
  where event_people.event_id = matched_event.id
    and event_people.user_id = current_user_id
  limit 1;

  if current_person.id is null then
    select display_name into member_name from public.profiles where id = current_user_id;
    insert into public.event_people (event_id, user_id, name, role, added_by)
    values (
      matched_event.id,
      current_user_id,
      coalesce(nullif(trim(member_name), ''), 'Guest'),
      selected_role,
      current_user_id
    )
    returning * into current_person;
  end if;

  return query select matched_event.id, matched_event.title, matched_event.event_type,
    matched_event.starts_at, current_person.role;
end;
$$;

create or replace function private.record_drink_served(target_event_id uuid)
returns table (drink_id uuid, total_drinks bigint)
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := (select auth.uid());
  saved_id uuid;
begin
  if current_user_id is null or not (select private.can_manage_event(target_event_id)) then
    raise exception 'Only hosts and bartenders can record drinks';
  end if;
  if not exists (
    select 1 from public.events
    where id = target_event_id and status not in ('completed', 'cancelled')
  ) then
    raise exception 'This event has ended';
  end if;

  insert into public.event_drinks (event_id, served_by)
  values (target_event_id, current_user_id)
  returning id into saved_id;

  update public.events
  set status = 'live'
  where id = target_event_id and status = 'upcoming';

  return query select saved_id, count(*)
  from public.event_drinks where event_id = target_event_id;
end;
$$;

create or replace function private.end_event(target_event_id uuid)
returns table (event_id uuid, event_status text, ended_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := (select auth.uid());
  saved_event public.events%rowtype;
begin
  if current_user_id is null or not (select private.can_manage_event(target_event_id)) then
    raise exception 'Only hosts and bartenders can end this event';
  end if;

  update public.events
  set status = 'completed',
      ended_at = coalesce(events.ended_at, now()),
      ended_by = coalesce(events.ended_by, current_user_id)
  where id = target_event_id and status <> 'cancelled'
  returning * into saved_event;

  if saved_event.id is null then
    raise exception 'Event not found';
  end if;

  return query select saved_event.id, saved_event.status, saved_event.ended_at;
end;
$$;

create or replace function private.get_event_dashboard(target_event_id uuid)
returns table (
  event_id uuid,
  viewer_role text,
  can_manage boolean,
  total_drinks bigint,
  guest_count bigint,
  host_count bigint,
  bartender_count bigint,
  photo_count bigint,
  top_bartender_name text,
  top_bartender_drinks bigint,
  duration_minutes integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := (select auth.uid());
begin
  if current_user_id is null or not (
    (select private.owns_event(target_event_id))
    or (select private.is_event_member(target_event_id))
  ) then
    raise exception 'Event access required';
  end if;

  return query
  with current_membership as (
    select role from public.event_people
    where event_id = target_event_id and user_id = current_user_id
    limit 1
  ), top_server as (
    select profiles.display_name, count(*) as serves
    from public.event_drinks
    join public.profiles on profiles.id = event_drinks.served_by
    where event_drinks.event_id = target_event_id
    group by profiles.id, profiles.display_name
    order by serves desc, profiles.display_name
    limit 1
  )
  select
    events.id,
    coalesce((select role from current_membership), case when events.owner_id = current_user_id then 'host' else 'guest' end),
    (select private.can_manage_event(target_event_id)),
    (select count(*) from public.event_drinks where event_drinks.event_id = target_event_id),
    (select count(*) from public.event_people where event_people.event_id = target_event_id and role = 'guest'),
    (select count(*) from public.event_people where event_people.event_id = target_event_id and role = 'host'),
    (select count(*) from public.event_people where event_people.event_id = target_event_id and role = 'bartender'),
    (select count(*) from public.event_photos where event_photos.event_id = target_event_id),
    coalesce((select display_name from top_server), 'No serves logged'),
    coalesce((select serves from top_server), 0),
    greatest(0, floor(extract(epoch from (coalesce(events.ended_at, now()) - events.starts_at)) / 60)::integer)
  from public.events
  where events.id = target_event_id;
end;
$$;

revoke all on function private.preview_event_join(text, text) from public, anon, authenticated;
revoke all on function private.join_event_with_role(text, text, text) from public, anon, authenticated;
revoke all on function private.record_drink_served(uuid) from public, anon, authenticated;
revoke all on function private.end_event(uuid) from public, anon, authenticated;
revoke all on function private.get_event_dashboard(uuid) from public, anon, authenticated;

grant execute on function private.preview_event_join(text, text) to authenticated;
grant execute on function private.join_event_with_role(text, text, text) to authenticated;
grant execute on function private.record_drink_served(uuid) to authenticated;
grant execute on function private.end_event(uuid) to authenticated;
grant execute on function private.get_event_dashboard(uuid) to authenticated;

create function public.preview_event_join(invite_token text default null, invite_code text default null)
returns table (event_id uuid, title text, event_type text, starts_at timestamptz, event_status text)
language sql stable security invoker set search_path = ''
as $$ select * from private.preview_event_join(invite_token, invite_code) $$;

create function public.join_event_with_role(invite_token text default null, invite_code text default null, selected_role text default 'guest')
returns table (event_id uuid, title text, event_type text, starts_at timestamptz, joined_role text)
language sql security invoker set search_path = ''
as $$ select * from private.join_event_with_role(invite_token, invite_code, selected_role) $$;

create function public.record_drink_served(target_event_id uuid)
returns table (drink_id uuid, total_drinks bigint)
language sql security invoker set search_path = ''
as $$ select * from private.record_drink_served(target_event_id) $$;

create function public.end_event(target_event_id uuid)
returns table (event_id uuid, event_status text, ended_at timestamptz)
language sql security invoker set search_path = ''
as $$ select * from private.end_event(target_event_id) $$;

create function public.get_event_dashboard(target_event_id uuid)
returns table (
  event_id uuid, viewer_role text, can_manage boolean, total_drinks bigint,
  guest_count bigint, host_count bigint, bartender_count bigint, photo_count bigint,
  top_bartender_name text, top_bartender_drinks bigint, duration_minutes integer
)
language sql stable security invoker set search_path = ''
as $$ select * from private.get_event_dashboard(target_event_id) $$;

revoke all on function public.preview_event_join(text, text) from public, anon, authenticated;
revoke all on function public.join_event_with_role(text, text, text) from public, anon, authenticated;
revoke all on function public.record_drink_served(uuid) from public, anon, authenticated;
revoke all on function public.end_event(uuid) from public, anon, authenticated;
revoke all on function public.get_event_dashboard(uuid) from public, anon, authenticated;

grant execute on function public.preview_event_join(text, text) to authenticated;
grant execute on function public.join_event_with_role(text, text, text) to authenticated;
grant execute on function public.record_drink_served(uuid) to authenticated;
grant execute on function public.end_event(uuid) to authenticated;
grant execute on function public.get_event_dashboard(uuid) to authenticated;

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'event_drinks'
  ) then
    alter publication supabase_realtime add table public.event_drinks;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'events'
  ) then
    alter publication supabase_realtime add table public.events;
  end if;
end;
$$;
