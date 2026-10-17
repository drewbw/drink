CREATE OR REPLACE FUNCTION private.leave_event(target_event_id uuid)
 RETURNS TABLE(event_id uuid, left_role text, handed_to text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  current_user_id uuid := (select auth.uid());
  membership public.event_people;
  successor_id uuid;
  successor_name text;
begin
  if current_user_id is null then raise exception 'Authentication required'; end if;

  -- Serialize joins, leave, moderation and ownership handover on the event row.
  perform 1 from public.events where id=target_event_id for update;
  select * into membership from public.event_people
  where event_people.event_id = target_event_id and event_people.user_id = current_user_id
  limit 1;
  if membership.id is null then raise exception 'You are not part of this event'; end if;

  if exists (select 1 from public.events where id = target_event_id and owner_id = current_user_id) then
    -- Hosts first, then bartenders, then whoever else has been here longest. Someone has to hold it.
    select team.user_id, team.name
    into successor_id, successor_name
    from public.event_people as team
    where team.event_id = target_event_id
      and team.user_id is not null
      and team.user_id <> current_user_id
    order by case team.role when 'host' then 0 when 'bartender' then 1 else 2 end, team.created_at
    limit 1;

    if successor_id is null then
      -- Last one out closes the event rather than stranding it with an owner who has gone.
      update public.events
      set status = case when status = 'cancelled' then status else 'completed' end,
          ended_at = coalesce(events.ended_at, now()),
          ended_by = coalesce(events.ended_by, current_user_id)
      where id = target_event_id;
    else
      update public.events set owner_id = successor_id where id = target_event_id;
      update public.event_people set role='host' where event_people.event_id=target_event_id and user_id=successor_id and role='guest';
    end if;
  end if;

  -- An unfinished ticket must not remain assigned to a bartender who has left.
  update public.drink_requests set assigned_bartender_id=null where drink_requests.event_id=target_event_id and assigned_bartender_id=current_user_id and status='assigned';
  update public.drink_requests set status='cancelled' where drink_requests.event_id=target_event_id and requester_id=current_user_id and status='assigned';
  delete from public.event_people where id = membership.id;
  delete from public.bartender_requests
  where bartender_requests.event_id = target_event_id and invitee_id = current_user_id and status = 'pending';

  return query select target_event_id, membership.role::text, successor_name;
end;
$function$
;
