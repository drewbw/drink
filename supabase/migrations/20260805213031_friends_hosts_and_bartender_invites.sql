alter table public.event_people drop constraint if exists event_people_role_check;
update public.event_people set role = 'guest' where role = 'friend';
alter table public.event_people
  add constraint event_people_role_check check (role in ('bartender', 'host', 'guest'));

alter table public.event_invites drop constraint if exists event_invites_role_check;
update public.event_invites set role = 'bartender' where role = 'friend';
alter table public.event_invites
  add constraint event_invites_role_check check (role in ('guest', 'bartender'));

create or replace function private.create_event_invites()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.event_invites (event_id, role, created_by)
  values (new.id, 'guest', new.owner_id), (new.id, 'bartender', new.owner_id)
  on conflict (event_id, role) do nothing;
  return new;
end;
$$;

insert into public.event_invites (event_id, role, created_by)
select events.id, 'bartender', events.owner_id
from public.events
on conflict (event_id, role) do nothing;

create or replace function private.can_upload_event_photo(target_event_id uuid)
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
      and role in ('bartender', 'host')
  );
$$;

create or replace function private.join_event_by_token(invite_token text)
returns table (
  event_id uuid,
  title text,
  event_type text,
  starts_at timestamptz,
  joined_role text
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := (select auth.uid());
  matched_invite public.event_invites%rowtype;
  matched_event public.events%rowtype;
  current_person public.event_people%rowtype;
  member_name text;
begin
  if current_user_id is null then
    raise exception 'Authentication required';
  end if;

  select * into matched_invite
  from public.event_invites
  where token = lower(trim(invite_token))
    and revoked_at is null
  limit 1;

  if matched_invite.id is null then
    raise exception 'Invitation not found';
  end if;

  select * into matched_event
  from public.events
  where id = matched_invite.event_id
    and status <> 'cancelled';

  if matched_event.id is null then
    raise exception 'Event not found';
  end if;

  if matched_invite.role = 'bartender' then
    if matched_event.owner_id = current_user_id then
      raise exception 'The event owner cannot claim their own bartender invitation';
    end if;

    insert into public.bartender_requests (event_id, requester_id, invitee_id)
    values (matched_event.id, matched_event.owner_id, current_user_id)
    on conflict (event_id, invitee_id) do update
    set status = 'pending',
        requester_id = excluded.requester_id,
        created_at = now(),
        responded_at = null;
  elsif matched_event.owner_id <> current_user_id then
    select * into current_person
    from public.event_people
    where event_people.event_id = matched_event.id
      and event_people.user_id = current_user_id
    limit 1;

    if current_person.id is null then
      select display_name into member_name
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
  end if;

  return query select
    matched_event.id,
    matched_event.title,
    matched_event.event_type,
    matched_event.starts_at,
    case when matched_invite.role = 'bartender' then 'bartender_request' else 'guest' end;
end;
$$;

create table public.friendships (
  id uuid primary key default gen_random_uuid(),
  user_one uuid not null references auth.users(id) on delete cascade,
  user_two uuid not null references auth.users(id) on delete cascade,
  requested_by uuid not null references auth.users(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined')),
  created_at timestamptz not null default now(),
  responded_at timestamptz,
  constraint friendships_distinct_users check (user_one < user_two),
  constraint friendships_requester_is_participant check (requested_by in (user_one, user_two)),
  constraint friendships_unique_pair unique (user_one, user_two)
);

create index friendships_user_one_status_idx on public.friendships (user_one, status);
create index friendships_user_two_status_idx on public.friendships (user_two, status);
create index friendships_requested_by_idx on public.friendships (requested_by);

alter table public.friendships enable row level security;
grant select on public.friendships to authenticated;

create policy "Friendship participants can read their relationships"
on public.friendships for select
to authenticated
using ((select auth.uid()) in (user_one, user_two));

create or replace function private.send_friend_request(target_user_id uuid)
returns table (friendship_id uuid, friendship_status text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := (select auth.uid());
  first_user uuid;
  second_user uuid;
  relationship public.friendships%rowtype;
begin
  if current_user_id is null then
    raise exception 'Authentication required';
  end if;
  if target_user_id is null or target_user_id = current_user_id then
    raise exception 'Choose another profile';
  end if;
  if not exists (select 1 from public.profiles where id = target_user_id) then
    raise exception 'Profile not found';
  end if;

  first_user := least(current_user_id, target_user_id);
  second_user := greatest(current_user_id, target_user_id);

  select * into relationship
  from public.friendships
  where user_one = first_user and user_two = second_user
  for update;

  if relationship.id is null then
    insert into public.friendships (user_one, user_two, requested_by)
    values (first_user, second_user, current_user_id)
    returning * into relationship;
  elsif relationship.status = 'pending' and relationship.requested_by = target_user_id then
    update public.friendships
    set status = 'accepted', responded_at = now()
    where id = relationship.id
    returning * into relationship;
  elsif relationship.status <> 'accepted' then
    update public.friendships
    set status = 'pending', requested_by = current_user_id, created_at = now(), responded_at = null
    where id = relationship.id
    returning * into relationship;
  end if;

  return query select relationship.id, relationship.status;
end;
$$;

create or replace function private.respond_friend_request(target_friendship_id uuid, accept_request boolean)
returns table (friendship_id uuid, friendship_status text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := (select auth.uid());
  relationship public.friendships%rowtype;
begin
  if current_user_id is null then
    raise exception 'Authentication required';
  end if;

  select * into relationship
  from public.friendships
  where id = target_friendship_id
    and current_user_id in (user_one, user_two)
    and requested_by <> current_user_id
    and status = 'pending'
  for update;

  if relationship.id is null then
    raise exception 'Friend request not found';
  end if;

  update public.friendships
  set status = case when accept_request then 'accepted' else 'declined' end,
      responded_at = now()
  where id = relationship.id
  returning * into relationship;

  return query select relationship.id, relationship.status;
end;
$$;

revoke all on function private.send_friend_request(uuid) from public, anon, authenticated;
revoke all on function private.respond_friend_request(uuid, boolean) from public, anon, authenticated;
grant execute on function private.send_friend_request(uuid) to authenticated;
grant execute on function private.respond_friend_request(uuid, boolean) to authenticated;

create function public.send_friend_request(target_user_id uuid)
returns table (friendship_id uuid, friendship_status text)
language sql
security invoker
set search_path = ''
as $$ select * from private.send_friend_request(target_user_id) $$;

create function public.respond_friend_request(target_friendship_id uuid, accept_request boolean)
returns table (friendship_id uuid, friendship_status text)
language sql
security invoker
set search_path = ''
as $$ select * from private.respond_friend_request(target_friendship_id, accept_request) $$;

create function public.search_profiles(search_term text)
returns table (
  profile_id uuid,
  display_name text,
  handle text,
  avatar_url text,
  friendship_id uuid,
  friendship_status text,
  requested_by uuid
)
language sql
stable
security invoker
set search_path = ''
as $$
  select
    profiles.id,
    profiles.display_name,
    profiles.handle,
    profiles.avatar_url,
    friendships.id,
    friendships.status,
    friendships.requested_by
  from public.profiles
  left join public.friendships on
    friendships.user_one = least(profiles.id, (select auth.uid()))
    and friendships.user_two = greatest(profiles.id, (select auth.uid()))
  where (select auth.uid()) is not null
    and profiles.id <> (select auth.uid())
    and char_length(trim(search_term)) >= 2
    and (
      profiles.display_name ilike '%' || trim(search_term) || '%'
      or profiles.handle ilike '%' || trim(leading '@' from search_term) || '%'
    )
  order by
    case when lower(profiles.handle) = lower(trim(leading '@' from search_term)) then 0 else 1 end,
    profiles.display_name
  limit 30;
$$;

create function public.get_friends()
returns table (friendship_id uuid, profile_id uuid, display_name text, handle text, avatar_url text)
language sql
stable
security invoker
set search_path = ''
as $$
  select
    friendships.id,
    profiles.id,
    profiles.display_name,
    profiles.handle,
    profiles.avatar_url
  from public.friendships
  join public.profiles on profiles.id = case
    when friendships.user_one = (select auth.uid()) then friendships.user_two
    else friendships.user_one
  end
  where (select auth.uid()) in (friendships.user_one, friendships.user_two)
    and friendships.status = 'accepted'
  order by profiles.display_name;
$$;

create function public.pending_friend_requests()
returns table (friendship_id uuid, profile_id uuid, display_name text, handle text, avatar_url text, created_at timestamptz)
language sql
stable
security invoker
set search_path = ''
as $$
  select
    friendships.id,
    profiles.id,
    profiles.display_name,
    profiles.handle,
    profiles.avatar_url,
    friendships.created_at
  from public.friendships
  join public.profiles on profiles.id = friendships.requested_by
  where (select auth.uid()) in (friendships.user_one, friendships.user_two)
    and friendships.requested_by <> (select auth.uid())
    and friendships.status = 'pending'
  order by friendships.created_at;
$$;

revoke all on function public.send_friend_request(uuid) from public, anon, authenticated;
revoke all on function public.respond_friend_request(uuid, boolean) from public, anon, authenticated;
revoke all on function public.search_profiles(text) from public, anon, authenticated;
revoke all on function public.get_friends() from public, anon, authenticated;
revoke all on function public.pending_friend_requests() from public, anon, authenticated;

grant execute on function public.send_friend_request(uuid) to authenticated;
grant execute on function public.respond_friend_request(uuid, boolean) to authenticated;
grant execute on function public.search_profiles(text) to authenticated;
grant execute on function public.get_friends() to authenticated;
grant execute on function public.pending_friend_requests() to authenticated;

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'friendships'
  ) then
    alter publication supabase_realtime add table public.friendships;
  end if;
end;
$$;
