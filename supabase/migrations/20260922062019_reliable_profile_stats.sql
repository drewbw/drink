drop function if exists public.get_public_profile_stats(uuid);
drop function if exists private.get_public_profile_stats(uuid);

create function private.get_public_profile_stats(target_profile_id uuid)
returns table(events bigint,completed bigint,friends bigint,drinks bigint,pours bigint)
language sql stable security definer set search_path='' as $$
  select
    (select count(*) from public.events e where e.owner_id=target_profile_id and e.status<>'cancelled'),
    (select count(*) from public.events e where e.owner_id=target_profile_id and e.status='completed'),
    (select count(*) from public.friendships f where target_profile_id in (f.user_one,f.user_two) and f.status='accepted'),
    (select count(*) from public.drink_requests r where r.requester_id=target_profile_id and r.status<>'cancelled'),
    (select count(*) from public.event_drinks d where d.served_by=target_profile_id)
  where (select auth.uid()) is not null
    and exists(select 1 from public.profiles p where p.id=target_profile_id);
$$;
revoke all on function private.get_public_profile_stats(uuid) from public,anon;
grant execute on function private.get_public_profile_stats(uuid) to authenticated;

create function public.get_public_profile_stats(target_profile_id uuid)
returns table(events bigint,completed bigint,friends bigint,drinks bigint,pours bigint)
language sql stable security invoker set search_path='' as $$
  select * from private.get_public_profile_stats(target_profile_id);
$$;
revoke all on function public.get_public_profile_stats(uuid) from public,anon;
grant execute on function public.get_public_profile_stats(uuid) to authenticated;
