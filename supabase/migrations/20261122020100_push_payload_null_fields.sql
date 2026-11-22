-- Expo rejected whole push batches with HTTP 400 VALIDATION_ERROR ("categoryId: Expected string,
-- received null") because enqueue_drink2_push stores categoryId=null for every kind except
-- bartender-round. One such job failed every message in its batch. The dispatcher now strips
-- null top-level fields (data is kept verbatim), and the enqueue function no longer writes them.

create or replace function private.dispatch_drink2_push()
returns void
language plpgsql
security definer
set search_path to ''
as $function$
declare
  j record;
  http_res record;
  response jsonb;
  item jsonb;
  push_error text;
  request_id bigint;
  batch jsonb;
  ids uuid[];
  receipt_ids jsonb;
  pos integer;
  max_attempts constant integer := 5;
begin
  if not pg_try_advisory_xact_lock(71240852) then return; end if;

  -- 1) Process transport responses for sent batches and receipt checks.
  for j in select * from private.drink2_push_jobs where status in ('sending','checking') order by updated_at limit 500 for update skip locked loop
    begin
      -- SELECT INTO always gives the record a structure (all-null when no row matches).
      select * into http_res from net._http_response where id = j.http_request_id;
      if http_res.id is null then
        -- No response yet. pg_net normally answers within the 10s timeout; recover anything older.
        if j.updated_at < now() - interval '2 minutes' or j.http_request_id is null then
          update private.drink2_push_jobs set
            status = case when j.status = 'checking' then 'accepted' when j.attempts < max_attempts then 'pending' else 'failed' end,
            last_error = 'Transport response timed out',
            available_at = now() + private.drink2_push_backoff(j.attempts),
            updated_at = now()
          where id = j.id;
        end if;
        continue;
      end if;
      begin response := http_res.content::jsonb; exception when others then response := '{}'::jsonb; end;
      if coalesce(http_res.status_code, 0) <> 200 then
        update private.drink2_push_jobs set
          status = case
            when j.status = 'checking' then 'accepted'
            when http_res.status_code between 400 and 499 and http_res.status_code not in (408, 429) then 'failed'
            when j.attempts >= max_attempts then 'failed'
            else 'pending' end,
          last_error = left(coalesce(http_res.error_msg, 'Push HTTP ' || http_res.status_code) || ' ' || coalesce(http_res.content, ''), 1000),
          available_at = now() + private.drink2_push_backoff(j.attempts),
          updated_at = now()
        where id = j.id;
        continue;
      end if;
      item := case
        when j.status = 'checking' then response->'data'->j.receipt_id
        when jsonb_typeof(response->'data') = 'array' then response->'data'->j.ticket_index
        else response->'data' end;
      push_error := item->'details'->>'error';
      if item->>'status' = 'ok' and (j.status = 'checking' or item->>'id' is not null) then
        update private.drink2_push_jobs set
          status = case when j.status = 'checking' then 'delivered' else 'accepted' end,
          receipt_id = coalesce(item->>'id', j.receipt_id),
          available_at = now() + interval '1 minute', updated_at = now(), last_error = null
        where id = j.id;
      elsif item->>'status' = 'error' then
        if push_error = 'DeviceNotRegistered' then
          delete from public.device_push_tokens where expo_push_token = j.token;
        end if;
        update private.drink2_push_jobs set
          status = case when push_error = 'MessageRateExceeded' and j.attempts < max_attempts and j.status = 'sending' then 'pending' else 'failed' end,
          last_error = left(item::text, 1000),
          available_at = now() + private.drink2_push_backoff(j.attempts),
          updated_at = now()
        where id = j.id;
      elsif j.status = 'checking' then
        -- Receipts can take a while to appear; keep polling for up to a day.
        update private.drink2_push_jobs set
          status = case when j.created_at > now() - interval '1 day' then 'accepted' else 'failed' end,
          last_error = 'Push receipt not yet available',
          available_at = now() + interval '5 minutes', updated_at = now()
        where id = j.id;
      else
        -- Ticket missing from a 200 response: retry the send.
        update private.drink2_push_jobs set
          status = case when j.attempts < max_attempts then 'pending' else 'failed' end,
          last_error = left('Push ticket missing: ' || coalesce(http_res.content, ''), 1000),
          available_at = now() + private.drink2_push_backoff(j.attempts),
          updated_at = now()
        where id = j.id;
      end if;
    exception when others then
      update private.drink2_push_jobs set status = 'failed', last_error = left('Dispatcher response error: ' || sqlerrm, 1000), updated_at = now() where id = j.id;
    end;
  end loop;

  -- 2) Batch receipt checks. Every job retains its own receipt identity.
  receipt_ids := '[]'::jsonb; ids := '{}'::uuid[];
  for j in select * from private.drink2_push_jobs where status = 'accepted' and available_at <= now() order by created_at limit 300 for update skip locked loop
    begin
      if j.receipt_id is null or j.created_at < now() - interval '1 day'
        or (j.kind in ('moment-post','moment-reaction') and not private.moment_push_valid(j.recipient, j.kind, j.payload->'data')) then
        update private.drink2_push_jobs set status = 'failed', last_error = 'Receipt expired', updated_at = now() where id = j.id;
        continue;
      end if;
    exception when others then
      update private.drink2_push_jobs set status = 'failed', last_error = left('Dispatcher receipt error: ' || sqlerrm, 1000), updated_at = now() where id = j.id;
      continue;
    end;
    receipt_ids := receipt_ids || jsonb_build_array(j.receipt_id); ids := array_append(ids, j.id);
  end loop;
  if cardinality(ids) > 0 then
    request_id := net.http_post(url := 'https://exp.host/--/api/v2/push/getReceipts', headers := '{"Content-Type":"application/json","Accept":"application/json"}'::jsonb, body := jsonb_build_object('ids', receipt_ids), timeout_milliseconds := 10000);
    update private.drink2_push_jobs set status = 'checking', http_request_id = request_id, updated_at = now() where id = any(ids);
  end if;

  -- 3) Send pending jobs (Expo accepts at most 100 messages per request).
  batch := '[]'::jsonb; ids := '{}'::uuid[]; pos := 0;
  for j in select jobs.*, coalesce(p.notification_sound, true) as audible from private.drink2_push_jobs jobs left join public.notification_preferences p on p.user_id = jobs.recipient
    where jobs.status = 'pending' and jobs.available_at <= now() order by jobs.created_at limit 100 for update of jobs skip locked loop
    begin
      if (j.kind in ('moment-post','moment-reaction') and not private.moment_push_valid(j.recipient,j.kind,j.payload->'data')) or j.created_at<now()-interval '1 hour' or not private.drink2_notification_allowed(j.recipient,j.kind)
        or not exists(select 1 from public.device_push_tokens where expo_push_token=j.token and user_id=j.recipient) then
        update private.drink2_push_jobs set status='skipped',updated_at=now() where id=j.id; continue;
      end if;
      -- Cancel a queued ready alert if the delivery was undone before transport.
      if j.kind='drink-ready' and not exists(select 1 from public.drink_requests where id=(j.payload->'data'->>'requestId')::uuid and status='completed' and picked_up_at is null) then
        update private.drink2_push_jobs set status='skipped',updated_at=now() where id=j.id; continue;
      end if;
      -- Re-check access after enqueueing: roles and membership can change while offline.
      if j.kind in ('new-order','drink-ready','event-ended','event-update','order-cancelled') and j.payload->'data'->>'eventId' is not null and (
        not exists(select 1 from public.events e where e.id=(j.payload->'data'->>'eventId')::uuid and (
          e.owner_id=j.recipient or exists(select 1 from public.event_people p where p.event_id=e.id and p.user_id=j.recipient)))
        or (j.kind='new-order' and not exists(select 1 from public.event_people p
          join public.events e on e.id=p.event_id where p.event_id=(j.payload->'data'->>'eventId')::uuid
          and p.user_id=j.recipient and p.role in ('host','bartender') and e.status in ('upcoming','live')))
        or (j.kind='new-order' and j.payload->'data'->>'requestId' is not null and not exists(
          select 1 from public.drink_requests where id=(j.payload->'data'->>'requestId')::uuid and status='assigned'))) then
        update private.drink2_push_jobs set status='skipped',updated_at=now() where id=j.id; continue;
      end if;
      -- Do not deliver stale invitations after an event ends or the request is answered.
      if j.kind in ('event-invite','bartender-invite') and (
        not exists(select 1 from public.events where id=(j.payload->'data'->>'eventId')::uuid and status in ('upcoming','live'))
        or (j.payload->'data'->>'inviteRequestId' is not null and not exists(
          select 1 from public.bartender_requests where id=(j.payload->'data'->>'inviteRequestId')::uuid and invitee_id=j.recipient and status='pending'))
        or (j.payload->'data'->>'screen'='EventDetails' and not exists(
          select 1 from public.event_people where event_id=(j.payload->'data'->>'eventId')::uuid and user_id=j.recipient))) then
        update private.drink2_push_jobs set status='skipped',updated_at=now() where id=j.id; continue;
      end if;
      -- Discard alerts that lost their audience or became stale while a phone was offline.
      if j.kind in ('nudge','stock-empty','limited-drink') and (
        not exists(select 1 from public.events e where e.id=(j.payload->'data'->>'eventId')::uuid and e.status in ('upcoming','live')
          and (e.owner_id=j.recipient or exists(select 1 from public.event_people p where p.event_id=e.id and p.user_id=j.recipient)))
        or ((j.kind='nudge' or (j.kind='stock-empty' and not exists(select 1 from public.events e where e.id=(j.payload->'data'->>'eventId')::uuid and e.owner_id=j.recipient))) and not exists(select 1 from public.event_people p where p.event_id=(j.payload->'data'->>'eventId')::uuid and p.user_id=j.recipient and p.role in ('host','bartender')))
        or (j.kind='nudge' and not exists(select 1 from public.drink_requests d where d.id=(j.payload->'data'->>'requestId')::uuid and d.status='assigned' and (d.assigned_bartender_id is null or d.assigned_bartender_id=j.recipient)))
        or (j.kind='stock-empty' and not exists(select 1 from public.event_bar_items b where b.id=(j.payload->'data'->>'itemId')::uuid and b.quantity=0 and b.available))
        or (j.kind='limited-drink' and not exists(select 1 from public.event_drink_drops d where d.id=(j.payload->'data'->>'dropId')::uuid and d.claimed_spots<d.total_spots and d.expires_at>now() and not exists(select 1 from public.drink_drop_claims c where c.drop_id=d.id and c.user_id=j.recipient)))
      ) then
        update private.drink2_push_jobs set status='skipped',updated_at=now() where id=j.id; continue;
      end if;
      if j.kind='bartender-round' and not exists(
        select 1 from public.bartender_rounds br join public.events e on e.id=br.event_id
        where br.id=(j.payload->'data'->>'roundId')::uuid and br.closed_at is null and br.expires_at>now() and br.ordered_drinks<br.max_drinks
        and e.status in ('upcoming','live') and (e.owner_id=j.recipient or exists(select 1 from public.event_people p where p.event_id=e.id and p.user_id=j.recipient))
        and not exists(select 1 from public.bartender_round_orders o where o.round_id=br.id and o.user_id=j.recipient)
      ) then update private.drink2_push_jobs set status='skipped',updated_at=now() where id=j.id; continue; end if;
      -- Outing alerts are private and must still match the current plan.
      if j.kind in ('outing-chat','outing-plan','outing-late') and (
        not exists(select 1 from public.events e join public.event_people p on p.event_id=e.id where e.id=(j.payload->'data'->>'eventId')::uuid and e.event_type='outings' and e.status in ('upcoming','live') and p.user_id=j.recipient)
        or (j.kind='outing-chat' and not exists(select 1 from public.outing_messages m where m.id=(j.payload->'data'->>'messageId')::uuid and m.event_id=(j.payload->'data'->>'eventId')::uuid))
        or (j.kind='outing-late' and not exists(select 1 from public.outing_locations l join public.events e on e.id=l.event_id join public.outing_details d on d.event_id=e.id join public.outing_rsvps v on v.event_id=l.event_id and v.user_id=l.user_id
          where l.event_id=(j.payload->'data'->>'eventId')::uuid and l.user_id=j.recipient and v.response='yes' and l.expires_at>now() and l.eta_recorded_at>now()-interval '3 minutes' and l.eta_seconds>60 and l.accuracy<=150
          and e.starts_at=(j.payload->'data'->>'meetingTime')::timestamptz and d.updated_at=(j.payload->'data'->>'meetingVersion')::timestamptz and l.meeting_version=d.updated_at
          and l.eta_recorded_at+make_interval(secs=>l.eta_seconds)>e.starts_at+interval '1 minute'))
      ) then update private.drink2_push_jobs set status='skipped',updated_at=now() where id=j.id; continue; end if;
      -- Undo can lower the rolling count while the push waits for transport.
      if j.kind in ('pace-warning','safe-ride') and (
        (select count(*) from public.drink_requests d where d.requester_id=j.recipient and d.status='completed' and d.alcohol is not null and d.strength<>'none' and d.completed_at>now()-interval '24 hours') < case when j.kind='safe-ride' then 9 else 7 end
        or (j.kind='pace-warning' and exists(select 1 from public.activity_notifications a where a.recipient=j.recipient and a.kind='safe-ride' and a.created_at>now()-interval '24 hours'))
      ) then update private.drink2_push_jobs set status='skipped',updated_at=now() where id=j.id; continue; end if;
    exception when others then
      -- A malformed payload must never block everyone else's notifications.
      update private.drink2_push_jobs set status = 'failed', last_error = left('Dispatcher check error: ' || sqlerrm, 1000), updated_at = now() where id = j.id;
      continue;
    end;
    batch := batch || jsonb_build_array(jsonb_strip_nulls(j.payload - 'data') || jsonb_build_object(
      'to', j.token,
      'sound', case when j.audible and (j.kind <> 'price-drop' or j.payload->'data'->>'alertMode' = 'ringtone') then case when j.kind = 'direct-message' then 'bird.wav' else 'bell.wav' end else null end,
      'channelId', case
        when j.kind = 'direct-message' then case when j.audible then 'drink-chat-bird-v1' else 'drink-silent-v1' end
        when j.kind = 'price-drop' then case when j.audible and j.payload->'data'->>'alertMode' = 'ringtone' then 'drink-price-ring-v1' else 'drink-price-notification-v1' end
        else case when j.audible then 'drink-bell-v1' else 'drink-silent-v1' end end,
      'priority', 'high',
      'ttl', 3600,
      'data', coalesce(j.payload->'data', '{}'::jsonb) || jsonb_build_object('notificationId', j.id)));
    ids := array_append(ids, j.id);
    update private.drink2_push_jobs set ticket_index = pos where id = j.id;
    pos := pos + 1;
  end loop;
  if cardinality(ids) > 0 then
    request_id := net.http_post(url := 'https://exp.host/--/api/v2/push/send', headers := '{"Content-Type":"application/json","Accept":"application/json"}'::jsonb, body := batch, timeout_milliseconds := 10000);
    update private.drink2_push_jobs set status = 'sending', attempts = attempts + 1, http_request_id = request_id, updated_at = now() where id = any(ids);
  end if;

  delete from private.drink2_push_jobs where created_at < now() - interval '7 days';
end $function$;

revoke all on function private.dispatch_drink2_push() from public, anon, authenticated;

create or replace function private.enqueue_drink2_push(person uuid, kind text, title text, body text, data jsonb, dedupe text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if kind='price-drop' then
    if person is null or not private.drink2_notification_allowed(person,kind) then return; end if;
    insert into private.drink2_push_jobs(recipient,token,kind,payload,dedupe_key)
    select person,t.expo_push_token,kind,jsonb_build_object('title',left(title,100),'body',left(coalesce(body,''),200),'data',coalesce(data,'{}'::jsonb)||jsonb_build_object('notificationKind',kind,'alertMode',w.alert_mode)),dedupe
    from public.device_push_tokens t join public.price_watches w on w.user_id=t.user_id
    where t.user_id=person and w.product_id::text=data->>'productId' and w.alerts
    on conflict(dedupe_key,token) do nothing;
    return;
  end if;
  if kind like 'outing-%' or exists(select 1 from public.events e where e.id::text=data->>'eventId' and e.event_type='outings') then return; end if;
  if person is null or kind not in ('new-order','drink-ready','event-invite','bartender-invite','event-ended','event-access','event-update','order-cancelled','nudge','stock-empty','limited-drink','bartender-round','outing-chat','outing-plan','outing-late','pace-warning','safe-ride') then return; end if;
  insert into public.activity_notifications(recipient,kind,title,body,data,dedupe_key)
  values(person,kind,left(title,100),left(coalesce(body,''),200),coalesce(data,'{}'::jsonb)||jsonb_build_object('notificationKind',kind),coalesce(dedupe,gen_random_uuid()::text))
  on conflict(recipient,dedupe_key) do nothing;
  if not private.drink2_notification_allowed(person,kind) then return; end if;
  insert into private.drink2_push_jobs as jobs(recipient,token,kind,payload,dedupe_key)
  select person,t.expo_push_token,kind,jsonb_build_object('title',left(title,100),'body',left(coalesce(body,''),200),'data',coalesce(data,'{}'::jsonb)||jsonb_build_object('notificationKind',kind))||case when kind='bartender-round' then jsonb_build_object('categoryId','bartender-round') else '{}'::jsonb end,dedupe
  from public.device_push_tokens t where t.user_id=person
  on conflict(dedupe_key,token) do update set status='pending',payload=excluded.payload,available_at=now(),updated_at=now()
  where jobs.kind='drink-ready' and jobs.status='skipped' and jobs.attempts=0;
end $function$
;

-- Re-queue real notifications that Expo rejected only because of the null categoryId. The
-- dispatcher re-checks staleness (1 hour), preferences, tokens and event access before sending.
update private.drink2_push_jobs set status='pending', attempts=0, last_error=null, available_at=now(), updated_at=now()
where status='failed' and created_at>now()-interval '1 hour' and last_error like '%categoryId%Expected string, received null%';
