-- An empty bar-team history means 'needs approval' (NULL previously slipped through).
CREATE OR REPLACE FUNCTION private.request_event_role_change(target_event_id uuid, requested_role text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid := auth.uid(); room public.events%rowtype; member_role text; past text; prior public.event_access_requests%rowtype; may_return boolean;
begin
  if actor is null then raise exception 'Authentication required'; end if;
  if requested_role not in ('guest', 'host', 'bartender') then raise exception 'Choose a valid role'; end if;
  select * into room from public.events where id = target_event_id for update;
  if room.id is null or room.status in ('completed', 'cancelled') then raise exception 'This event has ended'; end if;
  select role, past_bar_role into member_role, past from public.event_people where event_id = room.id and user_id = actor for update;
  if member_role is null then raise exception 'Join this event first'; end if;
  if member_role = requested_role then return jsonb_build_object('pending', false); end if;
  if requested_role in ('host', 'bartender') and exists(select 1 from auth.users where id = actor and is_anonymous) then raise exception 'Create an account before joining the bar team'; end if;
  -- Straight back only to the bar-team role you held (or a lower one); hosts approve anything else.
  -- coalesce: an empty history must mean 'needs approval', never 'unknown'.
  may_return := actor = room.owner_id or coalesce(past, '') = 'host' or (coalesce(past, '') = 'bartender' and requested_role = 'bartender');
  if member_role = 'guest' and requested_role in ('host', 'bartender') and not may_return then
    select * into prior from public.event_access_requests where event_id = room.id and user_id = actor and request_kind = 'role';
    if prior.status = 'pending' and prior.requested_role = requested_role then return jsonb_build_object('pending', true); end if;
    if prior.responded_at > now() - interval '5 minutes' then raise exception 'Please wait five minutes before requesting again'; end if;
    insert into public.event_access_requests(event_id, user_id, request_kind, requested_role) values(room.id, actor, 'role', requested_role)
    on conflict(event_id, user_id, request_kind) do update set requested_role = excluded.requested_role, status = 'pending', created_at = now(), responded_at = null, reviewed_by = null;
    return jsonb_build_object('pending', true);
  end if;
  -- A bartender promoting themselves to host also needs approval unless they were host before.
  if member_role = 'bartender' and requested_role = 'host' and not (actor = room.owner_id or coalesce(past, '') = 'host') then
    select * into prior from public.event_access_requests where event_id = room.id and user_id = actor and request_kind = 'role';
    if prior.status = 'pending' and prior.requested_role = requested_role then return jsonb_build_object('pending', true); end if;
    if prior.responded_at > now() - interval '5 minutes' then raise exception 'Please wait five minutes before requesting again'; end if;
    insert into public.event_access_requests(event_id, user_id, request_kind, requested_role) values(room.id, actor, 'role', requested_role)
    on conflict(event_id, user_id, request_kind) do update set requested_role = excluded.requested_role, status = 'pending', created_at = now(), responded_at = null, reviewed_by = null;
    return jsonb_build_object('pending', true);
  end if;
  update public.event_people set role = requested_role where event_id = room.id and user_id = actor;
  if requested_role = 'guest' then update public.drink_requests set assigned_bartender_id = null where event_id = room.id and assigned_bartender_id = actor and status = 'assigned'; end if;
  update public.event_access_requests set status = 'declined', responded_at = now() where event_id = room.id and user_id = actor and request_kind = 'role' and status = 'pending';
  return jsonb_build_object('pending', false);
end $function$
;
