-- Elite is now earned at 1,000 drinks poured (or awarded by DRINK2).
CREATE OR REPLACE FUNCTION private.get_profile_division(target_profile_id uuid)
 RETURNS TABLE(profile_id uuid, serves bigint, division_name text, next_division text, next_at integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
      when serves >= 100 then 'Headliner'
      when serves >= 50 then 'Pour Pro'
      when serves >= 25 then 'Mixer'
      when serves >= 10 then 'Shaker'
      else 'Rookie'
    end,
    case
      when is_elite or serves >= 1000 then 'Elite'
      when serves >= 100 then 'Elite'
      when serves >= 50 then 'Headliner'
      when serves >= 25 then 'Pour Pro'
      when serves >= 10 then 'Mixer'
      else 'Shaker'
    end,
    case
      when is_elite or serves >= 1000 then 1000
      when serves >= 100 then 1000
      when serves >= 50 then 100
      when serves >= 25 then 50
      when serves >= 10 then 25
      else 10
    end
  from totals;
$function$;

CREATE OR REPLACE FUNCTION private.get_friend_profile_cards()
 RETURNS TABLE(friendship_id uuid, profile_id uuid, display_name text, handle text, avatar_url text, bio text, rank text, friend_count bigint)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
      when s.total>=100 then 'Headliner' when s.total>=50 then 'Pour Pro'
      when s.total>=25 then 'Mixer' when s.total>=10 then 'Shaker' else 'Rookie' end,
    coalesce(c.total,0)
  from accepted a
  join public.profiles p on p.id=a.friend_id
  left join serves s on s.friend_id=a.friend_id
  left join counts c on c.friend_id=a.friend_id
  order by p.display_name,p.handle;
$function$;

CREATE OR REPLACE FUNCTION private.guard_elite_badge()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if new.show_elite_badge and not coalesce(new.is_elite, false) then
    if (select count(*) from public.event_drinks d where d.served_by = new.id) < 1000 then
      new.show_elite_badge := false;
    end if;
  end if;
  return new;
end;
$function$;

-- One batched lookup for the small icons that sit beside a name: national flag and elite diamond.
create or replace function public.get_profile_badges(profile_ids uuid[])
returns table(id uuid, country_code text, elite_diamond boolean)
language sql stable security definer set search_path = ''
as $$
  select p.id,
    case when p.show_flag then p.country_code end,
    (p.show_elite_badge and (p.is_elite or (select count(*) from public.event_drinks d where d.served_by = p.id) >= 1000))
  from public.profiles p
  where (select auth.uid()) is not null
    and p.id = any(profile_ids[1:200])
    and ((p.show_flag and p.country_code is not null) or p.show_elite_badge);
$$;
revoke all on function public.get_profile_badges(uuid[]) from public, anon;
grant execute on function public.get_profile_badges(uuid[]) to authenticated;

-- Anyone who turned the diamond on but is no longer eligible under the 1,000 rule.
update public.profiles p set show_elite_badge = false
where p.show_elite_badge and not p.is_elite
  and (select count(*) from public.event_drinks d where d.served_by = p.id) < 1000;

notify pgrst, 'reload schema';