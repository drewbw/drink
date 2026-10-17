-- Profile history includes hosted and attended events. Private names/IDs/dates are returned only to the profile owner.
create or replace function private.profile_events(target_profile_id uuid)
returns table(event_id uuid,title text,starts_at timestamptz,visibility text)
language sql stable security definer set search_path='' as $$
select case when e.visibility='public' or target_profile_id=(select auth.uid()) then e.id end,
case when e.visibility='public' or target_profile_id=(select auth.uid()) then e.title else 'Private event' end,
case when e.visibility='public' or target_profile_id=(select auth.uid()) then e.starts_at end,e.visibility
from public.events e where (select auth.uid()) is not null
and (e.owner_id=target_profile_id or exists(select 1 from public.event_people ep where ep.event_id=e.id and ep.user_id=target_profile_id))
and e.status<>'cancelled' order by e.starts_at desc,e.id limit 100;
$$;
CREATE OR REPLACE FUNCTION private.get_public_profile_activity(target_profile_id uuid, activity_type text)
 RETURNS TABLE(activity_kind text, item_id uuid, title text, subtitle text, occurred_at timestamp with time zone, profile_id uuid, handle text, avatar_url text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with permitted as (
    select target_profile_id as profile_id
    where (select auth.uid()) is not null
      and activity_type in ('events', 'drinks', 'pours', 'friends')
      and exists (select 1 from public.profiles p where p.id = target_profile_id)
  ), activity as (
    select 'events'::text as activity_kind,
      case when e.visibility = 'public' or target_profile_id = (select auth.uid()) then e.id end as item_id,
      case when e.visibility = 'public' or target_profile_id = (select auth.uid()) then e.title else 'Private event' end as title,
      case when e.visibility = 'public' or target_profile_id = (select auth.uid()) then case when e.owner_id=target_profile_id then 'Hosted event' else 'Attended event' end else 'Private event' end as subtitle,
      case when e.visibility = 'public' or target_profile_id = (select auth.uid()) then e.starts_at end as occurred_at,
      null::uuid as profile_id, null::text as handle, null::text as avatar_url
    from permitted join public.events e on (e.owner_id = permitted.profile_id or exists (select 1 from public.event_people ep where ep.event_id=e.id and ep.user_id=permitted.profile_id))
    where activity_type = 'events' and e.status <> 'cancelled'

    union all

    select 'drinks', r.id, r.drink_name,
      case when e.visibility = 'public' or target_profile_id = (select auth.uid()) then e.title else 'Private event' end,
      r.created_at, null::uuid, null::text, null::text
    from permitted
    join public.drink_requests r on r.requester_id = permitted.profile_id
    join public.events e on e.id = r.event_id
    where activity_type = 'drinks' and r.status <> 'cancelled'

    union all

    select 'pours', d.id, coalesce(r.drink_name, 'Drink poured'),
      case when e.visibility = 'public' or target_profile_id = (select auth.uid()) then e.title else 'Private event' end,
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
$function$
;
CREATE OR REPLACE FUNCTION private.get_public_profile_stats(target_profile_id uuid)
 RETURNS TABLE(events bigint, completed bigint, friends bigint, drinks bigint, pours bigint)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select
    (select count(*) from public.events e where (e.owner_id=target_profile_id or exists (select 1 from public.event_people ep where ep.event_id=e.id and ep.user_id=target_profile_id)) and e.status<>'cancelled'),
    (select count(*) from public.events e where (e.owner_id=target_profile_id or exists (select 1 from public.event_people ep where ep.event_id=e.id and ep.user_id=target_profile_id)) and e.status='completed'),
    (select count(*) from public.friendships f where target_profile_id in (f.user_one,f.user_two) and f.status='accepted'),
    (select count(*) from public.drink_requests r where r.requester_id=target_profile_id and r.status<>'cancelled'),
    (select count(*) from public.event_drinks d where d.served_by=target_profile_id)
  where (select auth.uid()) is not null
    and exists(select 1 from public.profiles p where p.id=target_profile_id);
$function$
;

