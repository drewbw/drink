-- Run in the SQL editor. Uses three existing identities only inside this transaction.
-- Checks guest ordering, permissions, delivery, recap, closing, and rollback.
begin;

do $qa$
declare
  v_owner uuid;
  v_guest uuid;
  v_outsider uuid;
  v_event_id uuid;
  v_join_code text;
  v_delivered_id uuid;
  v_pending_id uuid;
  v_denied boolean;
begin
  select id into v_owner from auth.users where deleted_at is null order by created_at desc limit 1;
  select id into v_guest from auth.users where deleted_at is null order by created_at desc offset 1 limit 1;
  select id into v_outsider from auth.users where deleted_at is null order by created_at desc offset 2 limit 1;
  if v_owner is null or v_guest is null or v_outsider is null then
    raise exception 'Three test identities are required';
  end if;
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  execute 'set local role authenticated';
  select id, join_code into v_event_id, v_join_code from public.create_event_atomic(
    'QA_ROLLBACK_EVENT_LIFECYCLE', 'other', now() - interval '1 hour', 'private', 'host', '[]'::jsonb);
  perform set_config('app.qa_event_id', v_event_id::text, true);
  update public.events set status = 'live', guests_can_order_anything = true where id = v_event_id;

  perform set_config('request.jwt.claim.sub', v_guest::text, true);
  perform public.join_event_by_code(v_join_code);
  if not exists (select 1 from public.event_people where event_id = v_event_id and user_id = v_guest and role = 'guest') then
    raise exception 'Joining by code did not create a guest membership';
  end if;
  select request_id into v_delivered_id from public.create_drink_request(
    v_event_id, null, 'Gin and tonic', 'Gin', 'Tonic water', 'standard', '', '', false);
  select request_id into v_pending_id from public.create_drink_request(
    v_event_id, null, 'Gin and tonic', 'Gin', 'Tonic water', 'standard', '', '', false);
  if v_delivered_id is null or v_pending_id is null then raise exception 'Guest orders missing'; end if;
  v_denied := false;
  begin perform public.complete_drink_request(v_delivered_id);
  exception when others then v_denied := true; end;
  if not v_denied then raise exception 'Guest completed an order'; end if;

  perform set_config('request.jwt.claim.sub', v_outsider::text, true);
  if (select count(*) from public.get_event_drink_requests(v_event_id)) <> 0 then
    raise exception 'Outsider saw the private queue';
  end if;
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  perform public.complete_drink_request(v_delivered_id);
  perform public.complete_drink_request(v_delivered_id);
  if (select count(*) from public.event_drinks where request_id = v_delivered_id) <> 1 then
    raise exception 'Repeated completion created a second pour';
  end if;

  perform set_config('request.jwt.claim.sub', v_guest::text, true);
  if (select count(*) from public.get_event_drink_requests(v_event_id)
      where requester_id = v_guest and request_status = 'completed'
        and completed_at >= now() - interval '90 seconds') <> 1 then
    raise exception 'Guest cannot read recent delivery';
  end if;

  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  perform public.end_event(v_event_id);
  if (select status from public.drink_requests where id = v_pending_id) <> 'cancelled' then
    raise exception 'Closing did not cancel the waiting order';
  end if;
  v_denied := false;
  begin perform public.complete_drink_request(v_pending_id);
  exception when others then v_denied := true; end;
  if not v_denied then raise exception 'Closed order was completed'; end if;
  perform set_config('request.jwt.claim.sub', v_guest::text, true);
  v_denied := false;
  begin perform public.create_drink_request(
    v_event_id, null, 'Gin and tonic', 'Gin', 'Tonic water', 'standard', '', '', false);
  exception when others then v_denied := true; end;
  if not v_denied then raise exception 'Closed event accepted an order'; end if;
  if (select total_drinks from public.get_event_wrapped(v_event_id)) <> 1 then
    raise exception 'Final recap count is wrong';
  end if;
end $qa$;

select
  (select status from public.events where id = current_setting('app.qa_event_id')::uuid) as event_status,
  (select count(*) from public.drink_requests where event_id = current_setting('app.qa_event_id')::uuid) as orders,
  (select count(*) from public.event_drinks where event_id = current_setting('app.qa_event_id')::uuid) as pours;

rollback;
