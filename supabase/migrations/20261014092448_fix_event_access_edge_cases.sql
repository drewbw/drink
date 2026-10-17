CREATE OR REPLACE FUNCTION private.complete_drink_request(target_request_id uuid)
 RETURNS TABLE(request_id uuid, event_id uuid, completed boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
declare actor uuid:=auth.uid(); ticket public.drink_requests%rowtype; room_status text;
begin
  if actor is null then raise exception 'Authentication required'; end if;
  select * into ticket from public.drink_requests where id=target_request_id;
  if ticket.id is null then raise exception 'This order no longer exists'; end if;
  select status into room_status from public.events where id=ticket.event_id for update;
  select * into ticket from public.drink_requests where id=target_request_id for update;
  if not private.can_manage_event(ticket.event_id) then raise exception 'Only the bar team can complete an order'; end if;
  if ticket.status='completed' then return query select ticket.id,ticket.event_id,true; return; end if;
  if ticket.status<>'assigned' then raise exception 'This order was cancelled'; end if;
  if room_status in ('completed','cancelled') then raise exception 'This event has ended'; end if;
  update public.drink_requests set status='completed',completed_at=clock_timestamp(),assigned_bartender_id=actor,assigned_at=coalesce(ticket.assigned_at,now()) where id=ticket.id;
  insert into public.event_drinks(event_id,served_by,request_id) values(ticket.event_id,actor,ticket.id) on conflict(request_id) where request_id is not null do nothing;
  return query select ticket.id,ticket.event_id,true;
end $function$;
