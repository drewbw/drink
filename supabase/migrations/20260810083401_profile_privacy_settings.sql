-- Profile discovery and request preferences are enforced at the data boundary.
alter table public.profiles
  add column if not exists profile_visibility text not null default 'everyone',
  add column if not exists allow_friend_requests boolean not null default true,
  add column if not exists friend_request_alerts boolean not null default true;

alter table public.profiles
  drop constraint if exists profiles_profile_visibility_check;

alter table public.profiles
  add constraint profiles_profile_visibility_check
  check (profile_visibility in ('everyone', 'friends', 'private'));

drop policy if exists "Authenticated people can read profiles" on public.profiles;
drop policy if exists "Profiles are publicly readable" on public.profiles;

create policy "People can read profiles visible to them"
on public.profiles
for select
to authenticated
using (
  id = (select auth.uid())
  or profile_visibility = 'everyone'
  or (
    profile_visibility = 'friends'
    and exists (
      select 1
      from public.friendships
      where friendships.user_one = least(profiles.id, (select auth.uid()))
        and friendships.user_two = greatest(profiles.id, (select auth.uid()))
        and friendships.status = 'accepted'
    )
  )
  or exists (
    select 1
    from public.friendships
    where friendships.user_one = least(profiles.id, (select auth.uid()))
      and friendships.user_two = greatest(profiles.id, (select auth.uid()))
      and friendships.status = 'pending'
  )
  or exists (
    select 1
    from public.event_people viewer
    join public.event_people subject on subject.event_id = viewer.event_id
    where viewer.user_id = (select auth.uid())
      and subject.user_id = profiles.id
  )
);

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
  if not exists (
    select 1 from public.profiles
    where id = target_user_id and allow_friend_requests
  ) then
    raise exception 'This person is not accepting friend requests';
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

create or replace function public.search_profiles(search_term text)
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
    and (profiles.allow_friend_requests or friendships.id is not null)
    and (
      profiles.profile_visibility = 'everyone'
      or (
        profiles.profile_visibility = 'friends'
        and (
          friendships.status = 'accepted'
          or exists (
            select 1
            from public.event_people viewer
            join public.event_people subject on subject.event_id = viewer.event_id
            where viewer.user_id = (select auth.uid())
              and subject.user_id = profiles.id
          )
        )
      )
    )
    and (
      profiles.display_name ilike '%' || trim(search_term) || '%'
      or profiles.handle ilike '%' || trim(leading '@' from search_term) || '%'
    )
  order by
    case when lower(profiles.handle) = lower(trim(leading '@' from search_term)) then 0 else 1 end,
    profiles.display_name
  limit 30;
$$;

revoke all on function private.send_friend_request(uuid) from public, anon;
grant execute on function private.send_friend_request(uuid) to authenticated;
revoke all on function public.search_profiles(text) from public, anon;
grant execute on function public.search_profiles(text) to authenticated;
