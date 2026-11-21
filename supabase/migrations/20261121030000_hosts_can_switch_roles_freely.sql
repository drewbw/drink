-- Hosts and bartenders can switch roles as freely as guests can.
-- Removed guardrails:
--   * the event owner can now become a guest (no ownership hand-over required);
--   * the last host/bartender can now become a guest (an event may briefly have no bar team).
-- The owner always keeps their way back: as the event owner they switch straight back to host or
-- bartender without needing anyone's approval. Guests asking to join the bar team still need approval.
create or replace function private.request_event_role_change(target_event_id uuid,requested_role text) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); room public.events%rowtype; member_role text; prior public.event_access_requests%rowtype;
begin
  if actor is null then raise exception 'Authentication required'; end if;
  if requested_role not in ('guest','host','bartender') then raise exception 'Choose a valid role'; end if;
  select * into room from public.events where id=target_event_id for update;
  if room.id is null or room.status in ('completed','cancelled') then raise exception 'This event has ended'; end if;
  select role into member_role from public.event_people where event_id=room.id and user_id=actor for update;
  if member_role is null then raise exception 'Join this event first'; end if;
  if member_role=requested_role then return jsonb_build_object('pending',false); end if;
  if requested_role in ('host','bartender') and exists(select 1 from auth.users where id=actor and is_anonymous) then raise exception 'Create an account before joining the bar team'; end if;
  if member_role='guest' and requested_role in ('host','bartender') and actor<>room.owner_id then
    select * into prior from public.event_access_requests where event_id=room.id and user_id=actor and request_kind='role';
    if prior.status='pending' and prior.requested_role=requested_role then return jsonb_build_object('pending',true); end if;
    if prior.responded_at>now()-interval '5 minutes' then raise exception 'Please wait five minutes before requesting again'; end if;
    insert into public.event_access_requests(event_id,user_id,request_kind,requested_role) values(room.id,actor,'role',requested_role)
    on conflict(event_id,user_id,request_kind) do update set requested_role=excluded.requested_role,status='pending',created_at=now(),responded_at=null,reviewed_by=null;
    return jsonb_build_object('pending',true);
  end if;
  update public.event_people set role=requested_role where event_id=room.id and user_id=actor;
  if requested_role='guest' then update public.drink_requests set assigned_bartender_id=null where event_id=room.id and assigned_bartender_id=actor and status='assigned'; end if;
  update public.event_access_requests set status='declined',responded_at=now() where event_id=room.id and user_id=actor and request_kind='role' and status='pending';
  return jsonb_build_object('pending',false);
end $$;
