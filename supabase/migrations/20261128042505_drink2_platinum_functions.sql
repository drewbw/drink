create schema if not exists private;

create or replace function private.is_platinum(target uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.platinum_memberships m
    where m.profile_id = target
      and m.status <> 'expired'
      and (m.expires_at is null or m.expires_at > now())
  );
$$;

-- The signed-in member's own Platinum status.
create or replace function public.get_my_platinum()
returns table(active boolean, status text, store text, expires_at timestamptz, show_badge boolean)
language sql stable security definer set search_path = ''
as $$
  select private.is_platinum(p.id), m.status, m.store, m.expires_at, p.show_platinum_badge
  from public.profiles p
  left join public.platinum_memberships m on m.profile_id = p.id
  where p.id = (select auth.uid());
$$;
grant execute on function public.get_my_platinum() to authenticated;

-- The elite diamond beside names is retired. The original lookup keeps its shape for older app
-- builds but always reports elite_diamond = false; current builds call v2 (adds the Platinum badge).
create or replace function public.get_profile_badges(profile_ids uuid[])
returns table(id uuid, country_code text, elite_diamond boolean)
language sql stable security definer set search_path = ''
as $$
  select p.id, case when p.show_flag then p.country_code end, false
  from public.profiles p
  where (select auth.uid()) is not null
    and p.id = any(profile_ids[1:200])
    and p.show_flag and p.country_code is not null;
$$;

create or replace function public.get_profile_badges_v2(profile_ids uuid[])
returns table(id uuid, country_code text, platinum_badge boolean)
language sql stable security definer set search_path = ''
as $$
  select p.id,
    case when p.show_flag then p.country_code end,
    (p.show_platinum_badge and private.is_platinum(p.id))
  from public.profiles p
  where (select auth.uid()) is not null
    and p.id = any(profile_ids[1:200])
    and ((p.show_flag and p.country_code is not null) or (p.show_platinum_badge and private.is_platinum(p.id)));
$$;
grant execute on function public.get_profile_badges_v2(uuid[]) to authenticated;

-- The global top-30 pourers board is a Platinum feature: non-members get no rows.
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
    p.id, p.display_name, p.handle, p.avatar_url, t.total, p.is_elite
  from totals t
  join public.profiles p on p.id = t.served_by
  where (select auth.uid()) is not null
    and private.is_platinum((select auth.uid()))
    and t.total > 0
  order by t.total desc, p.created_at asc, p.id asc
  limit 30;
$$;
