create or replace function private.list_verified_profiles(profile_ids uuid[])
returns table(profile_id uuid)
language sql stable security definer set search_path = ''
as $$
  select p.id
  from public.profiles p
  where (select auth.uid()) is not null
    and cardinality(profile_ids) between 1 and 100
    and p.id = any(profile_ids)
    and (
      exists (select 1 from public.friendships f where f.user_one = p.id and f.status = 'accepted')
      or exists (select 1 from public.friendships f where f.user_two = p.id and f.status = 'accepted')
    )
    and exists (
      select e.id from public.events e where e.owner_id = p.id and e.status <> 'cancelled'
      union
      select ep.event_id from public.event_people ep
      join public.events e on e.id = ep.event_id
      where ep.user_id = p.id and e.status <> 'cancelled'
      offset 5 limit 1
    );
$$;

create or replace function public.list_verified_profiles(profile_ids uuid[])
returns table(profile_id uuid)
language sql stable set search_path = ''
as $$
  select badge.profile_id
  from private.list_verified_profiles(profile_ids) badge
  join public.profiles visible on visible.id = badge.profile_id;
$$;

revoke all on function private.list_verified_profiles(uuid[]) from public, anon, authenticated;
revoke all on function public.list_verified_profiles(uuid[]) from public, anon, authenticated;
grant execute on function private.list_verified_profiles(uuid[]) to authenticated;
grant execute on function public.list_verified_profiles(uuid[]) to authenticated;
