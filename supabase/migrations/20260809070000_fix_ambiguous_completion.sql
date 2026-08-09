-- "column reference is ambiguous" when marking a drink delivered.
--
-- These functions declare RETURNS TABLE (request_id, event_id, ...), and plpgsql turns every one of
-- those output columns into a variable. The serve was then recorded with:
--
--   on conflict (request_id) where request_id is not null do nothing
--
-- where `request_id` in the index predicate matches both the event_drinks column and the output
-- variable, so Postgres refuses to guess. This has been in complete_drink_request since the first
-- drinks migration; the app hid it behind a hardcoded "only the assigned bartender" alert, which is
-- why it read as a permissions problem for so long.
--
-- Every column reference below is table-qualified, the conflict clause is replaced with an explicit
-- check, and #variable_conflict use_column makes the column win anywhere one was missed.

create or replace function private.complete_drink_request(target_request_id uuid)
returns table (request_id uuid, event_id uuid, completed boolean)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  actor uuid := (select auth.uid());
  ticket public.drink_requests%rowtype;
begin
  if actor is null then raise exception 'Authentication required'; end if;

  select requests.* into ticket
  from public.drink_requests as requests
  where requests.id = target_request_id
  for update;

  if ticket.id is null then raise exception 'This order no longer exists'; end if;
  -- Two bartenders reaching for the same ticket is not an error; the first one wins.
  if ticket.status = 'completed' then
    return query select ticket.id, ticket.event_id, true;
    return;
  end if;
  if ticket.status <> 'assigned' then raise exception 'This order was cancelled'; end if;

  if not (select private.can_manage_event(ticket.event_id)) then
    raise exception 'Only the bar team can complete an order';
  end if;

  update public.drink_requests as requests
  set status = 'completed',
      completed_at = now(),
      assigned_bartender_id = actor,
      assigned_at = case when ticket.assigned_bartender_id is null then now() else ticket.assigned_at end
  where requests.id = ticket.id;

  if not exists (
    select 1 from public.event_drinks as drinks where drinks.request_id = ticket.id
  ) then
    begin
      insert into public.event_drinks (event_id, served_by, request_id)
      values (ticket.event_id, actor, ticket.id);
    exception when unique_violation then
      null;
    end;
  end if;

  return query select ticket.id, ticket.event_id, true;
end;
$$;

create or replace function private.reopen_drink_request(target_request_id uuid)
returns table (request_id uuid, reopened boolean)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  actor uuid := (select auth.uid());
  ticket public.drink_requests%rowtype;
begin
  if actor is null then raise exception 'Authentication required'; end if;

  select requests.* into ticket
  from public.drink_requests as requests
  where requests.id = target_request_id and requests.status = 'completed'
  for update;
  if ticket.id is null then raise exception 'This order has already moved on'; end if;

  if not (select private.can_manage_event(ticket.event_id)) then
    raise exception 'Only the bar team can undo an order';
  end if;

  delete from public.event_drinks as drinks where drinks.request_id = ticket.id;
  update public.drink_requests as requests
  set status = 'assigned', completed_at = null
  where requests.id = ticket.id;

  return query select ticket.id, true;
end;
$$;

create or replace function private.cancel_drink_request(target_request_id uuid)
returns table (request_id uuid, cancelled boolean)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  actor uuid := (select auth.uid());
  ticket public.drink_requests%rowtype;
begin
  if actor is null then raise exception 'Authentication required'; end if;

  select requests.* into ticket
  from public.drink_requests as requests
  where requests.id = target_request_id and requests.status = 'assigned'
  for update;
  if ticket.id is null then raise exception 'This order is no longer waiting'; end if;

  if ticket.requester_id <> actor and not (select private.can_manage_event(ticket.event_id)) then
    raise exception 'Only the bar team can cancel an order';
  end if;

  update public.drink_requests as requests
  set status = 'cancelled', cancelled_at = now()
  where requests.id = ticket.id;

  return query select ticket.id, true;
end;
$$;
