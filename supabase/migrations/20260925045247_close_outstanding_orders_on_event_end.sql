-- Closing a night freezes the queue and its wrapped totals in the same transaction.
create or replace function private.close_event_orders()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.drink_requests
  set status = 'cancelled', cancelled_at = coalesce(cancelled_at, now())
  where event_id = new.id and status = 'assigned';
  return new;
end;
$$;

revoke all on function private.close_event_orders() from public, anon, authenticated;

create trigger close_event_orders
after update of status on public.events
for each row
when (old.status is distinct from new.status and new.status in ('completed', 'cancelled'))
execute function private.close_event_orders();

-- A direct RPC call must not add a late pour to a closed recap, including on
-- events that were closed before the trigger above existed.
create or replace function private.complete_drink_request(target_request_id uuid)
returns table(request_id uuid, event_id uuid, completed boolean)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  actor uuid := auth.uid();
  ticket public.drink_requests%rowtype;
begin
  if actor is null then raise exception 'Authentication required'; end if;
  select r.* into ticket from public.drink_requests r where r.id = target_request_id for update;
  if ticket.id is null then raise exception 'This order no longer exists'; end if;
  if not private.can_manage_event(ticket.event_id) then raise exception 'Only the bar team can complete an order'; end if;
  if ticket.status = 'completed' then return query select ticket.id, ticket.event_id, true; return; end if;
  if ticket.status <> 'assigned' then raise exception 'This order was cancelled'; end if;
  if exists (select 1 from public.events e where e.id = ticket.event_id and e.status in ('completed', 'cancelled')) then
    raise exception 'This event has ended';
  end if;
  update public.drink_requests
  set status = 'completed', completed_at = now(), assigned_bartender_id = actor,
      assigned_at = coalesce(ticket.assigned_at, now())
  where id = ticket.id;
  insert into public.event_drinks(event_id, served_by, request_id)
  values(ticket.event_id, actor, ticket.id)
  on conflict(request_id) where request_id is not null do nothing;
  return query select ticket.id, ticket.event_id, true;
end;
$$;
