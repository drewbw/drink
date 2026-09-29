-- System-generated member_* handles are placeholders, not public tags. Keep them out of the
-- people picker so search only presents profiles that have claimed a real handle.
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
  with input as (
    select lower(trim(leading '@' from coalesce(search_term, ''))) as needle
  )
  select
    profiles.id,
    profiles.display_name,
    profiles.handle,
    profiles.avatar_url,
    friendships.id,
    friendships.status,
    friendships.requested_by
  from public.profiles
  cross join input
  left join public.friendships on
    friendships.user_one = least(profiles.id, (select auth.uid()))
    and friendships.user_two = greatest(profiles.id, (select auth.uid()))
  where (select auth.uid()) is not null
    and profiles.id <> (select auth.uid())
    and profiles.handle !~ '^member_[0-9a-f]{8,13}$'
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
      input.needle = ''
      or lower(profiles.display_name) like '%' || input.needle || '%'
      or lower(profiles.handle) like '%' || input.needle || '%'
    )
  order by
    case
      when input.needle <> '' and lower(profiles.handle) = input.needle then 0
      when input.needle <> '' and lower(profiles.handle) like input.needle || '%' then 1
      when input.needle <> '' and lower(profiles.display_name) like input.needle || '%' then 2
      else 3
    end,
    profiles.display_name,
    profiles.handle
  limit 40;
$$;

revoke all on function public.search_profiles(text) from public, anon;
grant execute on function public.search_profiles(text) to authenticated;
