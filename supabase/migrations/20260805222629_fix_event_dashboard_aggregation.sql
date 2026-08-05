create or replace function private.get_event_dashboard(target_event_id uuid)
returns table (
  event_id uuid,
  viewer_role text,
  can_manage boolean,
  total_drinks bigint,
  guest_count bigint,
  host_count bigint,
  bartender_count bigint,
  photo_count bigint,
  top_bartender_name text,
  top_bartender_drinks bigint,
  duration_minutes integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := (select auth.uid());
begin
  if current_user_id is null or not (
    (select private.owns_event(target_event_id))
    or (select private.is_event_member(target_event_id))
  ) then
    raise exception 'Event access required';
  end if;

  return query
  with current_membership as (
    select members.role
    from public.event_people as members
    where members.event_id = target_event_id
      and members.user_id = current_user_id
    limit 1
  ), top_server as (
    select profiles.display_name, count(*) as serves
    from public.event_drinks as drinks
    join public.profiles on profiles.id = drinks.served_by
    join public.event_people as members
      on members.event_id = drinks.event_id
      and members.user_id = drinks.served_by
      and members.role = 'bartender'
    where drinks.event_id = target_event_id
    group by profiles.id, profiles.display_name
    order by serves desc, profiles.display_name
    limit 1
  )
  select
    events.id,
    coalesce((select current_membership.role from current_membership), case when events.owner_id = current_user_id then 'host' else 'guest' end),
    (select private.can_manage_event(target_event_id)),
    (select count(*) from public.event_drinks as drinks where drinks.event_id = target_event_id),
    (select count(*) from public.event_people as members where members.event_id = target_event_id and members.role = 'guest'),
    (select count(*) from public.event_people as members where members.event_id = target_event_id and members.role = 'host'),
    (select count(*) from public.event_people as members where members.event_id = target_event_id and members.role = 'bartender'),
    (select count(*) from public.event_photos as photos where photos.event_id = target_event_id),
    coalesce((select top_server.display_name from top_server), 'No serves logged'),
    coalesce((select top_server.serves from top_server), 0),
    greatest(0, floor(extract(epoch from (coalesce(events.ended_at, now()) - events.starts_at)) / 60)::integer)
  from public.events as events
  where events.id = target_event_id;
end;
$$;
