-- Rank ladder v2: Rookie (0) -> Apprentice (10) -> Pro (25) -> Champion (50)
-- -> Master (100) -> Mythic (250) -> Elite (1000 or profiles.is_elite).
-- CREATE OR REPLACE keeps existing signatures and grants.

create or replace function private.get_profile_division(target_profile_id uuid)
 returns table(profile_id uuid, serves bigint, division_name text, next_division text, next_at integer)
 language sql
 stable security definer
 set search_path to ''
as $function$
  with totals as (
    select p.id, p.is_elite, count(d.id)::bigint as serves
    from public.profiles p
    left join public.event_drinks d on d.served_by = p.id
    where p.id = target_profile_id and (select auth.uid()) is not null
    group by p.id, p.is_elite
  )
  select id, serves,
    case
      when is_elite or serves >= 1000 then 'Elite'
      when serves >= 250 then 'Mythic'
      when serves >= 100 then 'Master'
      when serves >= 50 then 'Champion'
      when serves >= 25 then 'Pro'
      when serves >= 10 then 'Apprentice'
      else 'Rookie'
    end,
    case
      when is_elite or serves >= 1000 then 'Elite'
      when serves >= 250 then 'Elite'
      when serves >= 100 then 'Mythic'
      when serves >= 50 then 'Master'
      when serves >= 25 then 'Champion'
      when serves >= 10 then 'Pro'
      else 'Apprentice'
    end,
    case
      when is_elite or serves >= 1000 then 1000
      when serves >= 250 then 1000
      when serves >= 100 then 250
      when serves >= 50 then 100
      when serves >= 25 then 50
      when serves >= 10 then 25
      else 10
    end
  from totals;
$function$;

create or replace function private.get_friend_profile_cards()
 returns table(friendship_id uuid, profile_id uuid, display_name text, handle text, avatar_url text, bio text, rank text, friend_count bigint)
 language sql
 stable security definer
 set search_path to ''
as $function$
  with accepted as (
    select f.id as friendship_id,
      case when f.user_one=(select auth.uid()) then f.user_two else f.user_one end as friend_id
    from public.friendships f
    where (select auth.uid()) is not null
      and (select auth.uid()) in (f.user_one,f.user_two)
      and f.status='accepted'
  ),
  serves as (
    select a.friend_id,count(d.id)::bigint as total
    from accepted a left join public.event_drinks d on d.served_by=a.friend_id
    group by a.friend_id
  ),
  counts as (
    select a.friend_id,count(f.id)::bigint as total
    from accepted a
    left join public.friendships f on a.friend_id in (f.user_one,f.user_two) and f.status='accepted'
    group by a.friend_id
  )
  select a.friendship_id,p.id,p.display_name,p.handle,p.avatar_url,p.bio,
    case when p.is_elite or coalesce(s.total,0)>=1000 then 'Elite'
      when s.total>=250 then 'Mythic' when s.total>=100 then 'Master'
      when s.total>=50 then 'Champion' when s.total>=25 then 'Pro'
      when s.total>=10 then 'Apprentice' else 'Rookie' end,
    coalesce(c.total,0)
  from accepted a
  join public.profiles p on p.id=a.friend_id
  left join serves s on s.friend_id=a.friend_id
  left join counts c on c.friend_id=a.friend_id
  order by p.display_name,p.handle;
$function$;

revoke all on function private.get_profile_division(uuid) from public, anon;
grant execute on function private.get_profile_division(uuid) to authenticated;
revoke all on function private.get_friend_profile_cards() from public, anon;
grant execute on function private.get_friend_profile_cards() to authenticated;

insert into supabase_migrations.schema_migrations(version, name, statements)
values ('20261122130000', 'rank_ladder_v2', array['rank ladder v2: Rookie/Apprentice/Pro/Champion/Master/Mythic/Elite'])
on conflict (version) do nothing;

notify pgrst, 'reload schema';
