-- Run in the SQL editor. Uses 400 named guests and 600 orders in one transaction.
-- Every row is rolled back. This exercises database totals and closing behavior,
-- but does not simulate 400 authenticated devices or Realtime connections.
begin;

do $qa$
declare
  v_owner_id uuid;
  v_event_id uuid;
  late_order_id uuid;
  dashboard record;
  wrapped_before record;
  wrapped_after record;
  open_orders integer;
  late_completion_denied boolean := false;
begin
  select id into v_owner_id from auth.users where deleted_at is null order by created_at desc limit 1;
  if v_owner_id is null then raise exception 'A test identity is required'; end if;
  perform set_config('request.jwt.claim.sub', v_owner_id::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);

  insert into public.events(owner_id, title, starts_at, status, event_type, visibility, guests_can_order_anything)
  values(v_owner_id, 'QA_ROLLBACK_EVENT_LOAD', now() - interval '4 hours', 'live', 'other', 'private', true)
  returning id into v_event_id;
  perform set_config('app.qa_event_id', v_event_id::text, true);

  insert into public.event_people(event_id, user_id, name, role, added_by)
  values(v_event_id, v_owner_id, 'QA host', 'host', v_owner_id);
  insert into public.event_people(event_id, user_id, name, role, added_by)
  select v_event_id, null, 'Simulated guest ' || lpad(n::text, 3, '0'), 'guest', v_owner_id
  from generate_series(1, 400) n;

  insert into public.drink_requests(event_id, requester_id, assigned_bartender_id,
    drink_name, alcohol, mixer, strength, status, created_at, completed_at,
    walk_up, logged_by, for_name)
  select v_event_id, null, v_owner_id,
    case when n % 5 = 0 then 'Lime soda' else 'Gin and tonic' end,
    case when n % 5 = 0 then null else 'Gin' end,
    'Tonic water', 'standard', case when n <= 400 then 'completed' else 'assigned' end,
    now() - interval '3 hours' + (n || ' seconds')::interval,
    case when n <= 400 then now() - interval '2 hours' + (n || ' seconds')::interval else null end,
    true, v_owner_id, 'Simulated guest ' || lpad((((n - 1) % 400) + 1)::text, 3, '0')
  from generate_series(1, 600) n;
  insert into public.event_drinks(event_id, served_by, request_id, created_at)
  select v_event_id, v_owner_id, id, completed_at
  from public.drink_requests where drink_requests.event_id = v_event_id and status = 'completed';

  select count(*) into open_orders from public.get_event_drink_requests(v_event_id)
  where request_status = 'assigned';
  select id into late_order_id from public.drink_requests
  where drink_requests.event_id = v_event_id and status = 'assigned' limit 1;
  select * into dashboard from public.get_event_dashboard(v_event_id);
  select * into wrapped_before from public.get_event_wrapped(v_event_id);
  if open_orders <> 200 or dashboard.guest_count <> 400 or dashboard.total_drinks <> 400
     or wrapped_before.people <> 401 or wrapped_before.total_drinks <> 400 then
    raise exception 'Pre-close queue, dashboard, or recap mismatch';
  end if;

  execute 'set local role authenticated';
  perform public.end_event(v_event_id);
  if (select count(*) from public.drink_requests
      where drink_requests.event_id = v_event_id and status = 'assigned') <> 0 then
    raise exception 'Closing left assigned orders';
  end if;
  if (select count(*) from public.drink_requests
      where drink_requests.event_id = v_event_id and status = 'cancelled') <> 200 then
    raise exception 'Closing did not cancel the remaining 200 orders';
  end if;
  begin
    perform public.complete_drink_request(late_order_id);
  exception when others then
    late_completion_denied := true;
  end;
  if not late_completion_denied then raise exception 'Late completion was accepted'; end if;
  select * into wrapped_after from public.get_event_wrapped(v_event_id);
  if wrapped_after.total_drinks <> wrapped_before.total_drinks then
    raise exception 'Closing changed the final pour total';
  end if;
end $qa$;

select
  (select count(*) from public.event_people where event_id = current_setting('app.qa_event_id')::uuid) as people,
  (select count(*) from public.drink_requests where event_id = current_setting('app.qa_event_id')::uuid) as orders,
  (select count(*) from public.event_drinks where event_id = current_setting('app.qa_event_id')::uuid) as pours,
  (select status from public.events where id = current_setting('app.qa_event_id')::uuid) as event_status;

rollback;
