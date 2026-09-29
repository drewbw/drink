-- Elite status and earned divisions must agree in the one rank RPC used on profiles.
create or replace function private.get_profile_division(target_profile_id uuid)
returns table (profile_id uuid, serves bigint, division_name text, next_division text, next_at integer)
language sql stable security definer set search_path = '' as $$
  with totals as (
    select p.id, p.is_elite, count(d.id)::bigint as serves
    from public.profiles p
    left join public.event_drinks d on d.served_by = p.id
    where p.id = target_profile_id and (select auth.uid()) is not null
    group by p.id, p.is_elite
  )
  select id, serves,
    case
      when is_elite or serves >= 250 then 'Elite'
      when serves >= 100 then 'Headliner'
      when serves >= 50 then 'Pour Pro'
      when serves >= 25 then 'Mixer'
      when serves >= 10 then 'Shaker'
      else 'Rookie'
    end,
    case
      when is_elite or serves >= 250 then 'Elite'
      when serves >= 100 then 'Elite'
      when serves >= 50 then 'Headliner'
      when serves >= 25 then 'Pour Pro'
      when serves >= 10 then 'Mixer'
      else 'Shaker'
    end,
    case
      when is_elite or serves >= 250 then 250
      when serves >= 100 then 250
      when serves >= 50 then 100
      when serves >= 25 then 50
      when serves >= 10 then 25
      else 10
    end
  from totals;
$$;

-- Friend activity is an identity list. The friendship date and a friend's rank
-- belong on neither this list nor its API response.
create or replace function private.get_public_profile_activity(target_profile_id uuid, activity_type text)
returns table(activity_kind text, item_id uuid, title text, subtitle text,
  occurred_at timestamptz, profile_id uuid, handle text, avatar_url text)
language sql stable security definer set search_path = '' as $$
  with permitted as (
    select target_profile_id as profile_id
    where (select auth.uid()) is not null
      and activity_type in ('events', 'drinks', 'pours', 'friends')
      and exists (select 1 from public.profiles p where p.id = target_profile_id)
  ), activity as (
    select 'events'::text as activity_kind,
      case when e.visibility = 'public' or e.owner_id = (select auth.uid()) then e.id end as item_id,
      case when e.visibility = 'public' or e.owner_id = (select auth.uid()) then e.title else 'Private event' end as title,
      case when e.visibility = 'public' or e.owner_id = (select auth.uid()) then 'Hosted event' else 'Private event' end as subtitle,
      case when e.visibility = 'public' or e.owner_id = (select auth.uid()) then e.starts_at end as occurred_at,
      null::uuid as profile_id, null::text as handle, null::text as avatar_url
    from permitted join public.events e on e.owner_id = permitted.profile_id
    where activity_type = 'events' and e.status <> 'cancelled'

    union all

    select 'drinks', r.id, r.drink_name,
      case when e.visibility = 'public' or e.owner_id = (select auth.uid()) then e.title else 'Private event' end,
      r.created_at, null::uuid, null::text, null::text
    from permitted
    join public.drink_requests r on r.requester_id = permitted.profile_id
    join public.events e on e.id = r.event_id
    where activity_type = 'drinks' and r.status <> 'cancelled'

    union all

    select 'pours', d.id, coalesce(r.drink_name, 'Drink poured'),
      case when e.visibility = 'public' or e.owner_id = (select auth.uid()) then e.title else 'Private event' end,
      d.created_at, null::uuid, null::text, null::text
    from permitted
    join public.event_drinks d on d.served_by = permitted.profile_id
    join public.events e on e.id = d.event_id
    left join public.drink_requests r on r.id = d.request_id
    where activity_type = 'pours'

    union all

    select 'friends', f.id, p.display_name, '@' || p.handle,
      null::timestamptz, p.id, p.handle, p.avatar_url
    from permitted
    join public.friendships f
      on permitted.profile_id in (f.user_one, f.user_two) and f.status = 'accepted'
    join public.profiles p
      on p.id = case when f.user_one = permitted.profile_id then f.user_two else f.user_one end
    where activity_type = 'friends'
  )
  select activity.activity_kind, activity.item_id, activity.title, activity.subtitle,
    activity.occurred_at, activity.profile_id, activity.handle, activity.avatar_url
  from activity
  order by activity.occurred_at desc nulls last, activity.title;
$$;
