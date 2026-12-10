-- The blue tick at five events: anyone with at least one friend who is in five or more events that weren't cancelled
-- (hosting or attending) is verified. It used to take six (offset 5). Matches isVerifiedMember in
-- src/components/VerifiedBadge.tsx.
create or replace function private.list_verified_profiles(profile_ids uuid[])
returns table(profile_id uuid)
language sql
stable security definer
set search_path to ''
as $function$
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
      offset 4 limit 1
    );
$function$;
