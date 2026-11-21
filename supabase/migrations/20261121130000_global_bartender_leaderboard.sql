-- Global bartender leaderboard. Serves are counted exactly like the profile "pours" stat in
-- private.get_public_profile_stats: one public.event_drinks row per drink with served_by = profile.
create index if not exists event_drinks_served_by_idx on public.event_drinks(served_by);

create or replace function public.get_bartender_leaderboard()
returns table(rank int, profile_id uuid, display_name text, handle text, avatar_url text, serves bigint, is_elite boolean)
language sql stable security definer set search_path = ''
as $$
  with totals as (
    select d.served_by as served_by, count(*)::bigint as total
    from public.event_drinks d
    where d.served_by is not null
    group by d.served_by
  )
  select
    (row_number() over (order by t.total desc, p.created_at asc, p.id asc))::int,
    p.id,
    p.display_name,
    p.handle,
    p.avatar_url,
    t.total,
    p.is_elite
  from totals t
  join public.profiles p on p.id = t.served_by
  where (select auth.uid()) is not null
    and t.total > 0
  order by t.total desc, p.created_at asc, p.id asc
  limit 30;
$$;

revoke all on function public.get_bartender_leaderboard() from public, anon;
grant execute on function public.get_bartender_leaderboard() to authenticated;

-- The signed-in bartender's position using the same ordering as the leaderboard.
-- rank is null when the user has not served any drinks yet.
create or replace function public.get_my_bartender_rank()
returns table(rank bigint, serves bigint)
language sql stable security definer set search_path = ''
as $$
  with me as (
    select
      p.id as id,
      p.created_at as created_at,
      (select count(*) from public.event_drinks d where d.served_by = p.id)::bigint as total
    from public.profiles p
    where p.id = (select auth.uid())
  ),
  totals as (
    select d.served_by as served_by, count(*)::bigint as total
    from public.event_drinks d
    where d.served_by is not null
    group by d.served_by
  )
  select
    case when me.total > 0 then 1 + (
      select count(*)
      from totals t
      join public.profiles p on p.id = t.served_by
      where t.total > me.total
         or (t.total = me.total and (p.created_at, p.id) < (me.created_at, me.id))
    ) end::bigint,
    me.total
  from me
  where (select auth.uid()) is not null;
$$;

revoke all on function public.get_my_bartender_rank() from public, anon;
grant execute on function public.get_my_bartender_rank() to authenticated;
