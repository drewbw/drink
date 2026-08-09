-- Anyone running the bar can finish, undo or clear any ticket on the board.
--
-- The previous version checked event_people for a 'bartender' or 'host' row directly, which misses
-- the event owner when they joined their own night as a guest: can_manage_event() counts them, that
-- check did not, so the app offered them a button the database then refused. Every one of these now
-- asks the same question the app asks.

create or replace function private.complete_drink_request(target_request_id uuid)
returns table (request_id uuid, event_id uuid, completed boolean)
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := (select auth.uid());
  matched_request public.drink_requests%rowtype;
begin
  if current_user_id is null then raise exception 'Authentication required'; end if;

  select * into matched_request from public.drink_requests
  where id = target_request_id for update;
  if matched_request.id is null then raise exception 'This order no longer exists'; end if;
  if matched_request.status = 'completed' then
    -- Two bartenders reaching for the same ticket is not an error; the first one wins.
    return query select matched_request.id, matched_request.event_id, true;
    return;
  end if;
  if matched_request.status <> 'assigned' then raise exception 'This order was cancelled'; end if;

  if not (select private.can_manage_event(matched_request.event_id)) then
    raise exception 'Only the bar team can complete an order';
  end if;

  update public.drink_requests
  set status = 'completed',
      completed_at = now(),
      assigned_bartender_id = current_user_id,
      assigned_at = case when matched_request.assigned_bartender_id is null then now() else matched_request.assigned_at end
  where id = matched_request.id;

  insert into public.event_drinks (event_id, served_by, request_id)
  values (matched_request.event_id, current_user_id, matched_request.id)
  on conflict (request_id) where request_id is not null do nothing;

  return query select matched_request.id, matched_request.event_id, true;
end;
$$;

create or replace function private.reopen_drink_request(target_request_id uuid)
returns table (request_id uuid, reopened boolean)
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := (select auth.uid());
  matched_request public.drink_requests%rowtype;
begin
  if current_user_id is null then raise exception 'Authentication required'; end if;
  select * into matched_request from public.drink_requests
  where id = target_request_id and status = 'completed' for update;
  if matched_request.id is null then raise exception 'This order has already moved on'; end if;

  if not (select private.can_manage_event(matched_request.event_id)) then
    raise exception 'Only the bar team can undo an order';
  end if;

  delete from public.event_drinks where request_id = matched_request.id;
  update public.drink_requests set status = 'assigned', completed_at = null where id = matched_request.id;
  return query select matched_request.id, true;
end;
$$;

create or replace function private.cancel_drink_request(target_request_id uuid)
returns table (request_id uuid, cancelled boolean)
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := (select auth.uid());
  matched_request public.drink_requests%rowtype;
begin
  if current_user_id is null then raise exception 'Authentication required'; end if;
  select * into matched_request from public.drink_requests
  where id = target_request_id and status = 'assigned' for update;
  if matched_request.id is null then raise exception 'This order is no longer waiting'; end if;

  if matched_request.requester_id <> current_user_id
    and not (select private.can_manage_event(matched_request.event_id)) then
    raise exception 'Only the bar team can cancel an order';
  end if;

  update public.drink_requests set status = 'cancelled', cancelled_at = now()
  where id = matched_request.id;
  return query select matched_request.id, true;
end;
$$;
