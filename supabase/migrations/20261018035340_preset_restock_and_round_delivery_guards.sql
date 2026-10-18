create or replace function private.apply_bar_stock_preset(target_event_id uuid, stock_items jsonb) returns void
language plpgsql security definer set search_path='' as $$
declare item jsonb; automatic boolean;
begin
  if auth.uid() is null or not private.can_manage_event(target_event_id) then raise exception 'Only the bar team can apply stock presets'; end if;
  perform 1 from public.events where id=target_event_id and status in ('live','upcoming') for update;
  if not found then raise exception 'This event has ended'; end if;
  if stock_items is null or jsonb_typeof(stock_items)<>'array' or jsonb_array_length(stock_items) not between 1 and 200 then raise exception 'Choose 1–200 stock items'; end if;
  for item in select value from jsonb_array_elements(stock_items) loop
    if item->>'kind' is null or item->>'kind' not in ('alcohol','mixer','water','cocktail')
      or coalesce(item->>'item_key','') !~ '^[a-z0-9][a-z0-9-]{0,99}$'
      or length(btrim(coalesce(item->>'name',''))) not between 1 and 60
      or length(coalesce(item->>'detail',''))>180
      or coalesce(item->>'quantity','') !~ '^[0-9]{1,3}(\.[0-9]{1,4})?$'
      or (item->>'quantity')::numeric<=0 or (item->>'quantity')::numeric>999
      then raise exception 'Check the preset items and quantities'; end if;
  end loop;
  if exists(select 1 from jsonb_array_elements(stock_items) v group by v->>'kind',v->>'item_key' having count(*)>1) then raise exception 'A preset cannot contain duplicate items'; end if;
  select auto_quantity into automatic from public.event_stock_settings where event_id=target_event_id;
  if automatic then update public.event_stock_settings set auto_quantity=false where event_id=target_event_id; end if;
  insert into public.event_bar_items(event_id,kind,item_key,name,detail,available,guest_disabled,custom,position,quantity,created_by)
  select target_event_id,v->>'kind',v->>'item_key',btrim(v->>'name'),nullif(btrim(v->>'detail'),''),true,false,coalesce((v->>'custom')::boolean,false),900,(v->>'quantity')::numeric,auth.uid()
    from jsonb_array_elements(stock_items) v
  on conflict(event_id,kind,item_key) do update set name=excluded.name,detail=excluded.detail,available=true,guest_disabled=false,quantity=excluded.quantity;
  if automatic then update public.event_stock_settings set auto_quantity=true where event_id=target_event_id; end if;
end $$;

CREATE OR REPLACE FUNCTION private.dispatch_drink2_push()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare j record; r record; response jsonb; item jsonb; request_id bigint; batch jsonb; ids uuid[]; receipt_ids jsonb; pos integer;
begin
  if not pg_try_advisory_xact_lock(71240852) then return; end if;
  for j in select * from private.drink2_push_jobs where status in ('sending','checking') order by updated_at limit 500 for update skip locked loop
    select * into r from net._http_response where id=j.http_request_id;
    if r.id is null then
      if j.updated_at<now()-interval '2 minutes' then
        update private.drink2_push_jobs set status=case when j.status='checking' then 'accepted' when attempts<3 then 'pending' else 'failed' end,last_error='Transport response timed out',available_at=now()+interval '30 seconds',updated_at=now() where id=j.id;
      end if;
      continue;
    end if;
    begin response:=r.content::jsonb; exception when others then response:='{}'::jsonb; end;
    if coalesce(r.status_code,0)<>200 then
      update private.drink2_push_jobs set status=case when attempts>=3 or (r.status_code between 400 and 499 and r.status_code<>429) then 'failed' when j.status='checking' then 'accepted' else 'pending' end,last_error=coalesce(r.error_msg,'Push HTTP '||r.status_code),available_at=now()+interval '30 seconds',updated_at=now() where id=j.id;
      continue;
    end if;
    item:=case when j.status='checking' then response->'data'->j.receipt_id when jsonb_typeof(response->'data')='array' then response->'data'->j.ticket_index else response->'data' end;
    if item->>'status'='ok' and (j.status='checking' or item->>'id' is not null) then
      update private.drink2_push_jobs set status=case when j.status='checking' then 'delivered' else 'accepted' end,receipt_id=coalesce(item->>'id',j.receipt_id),available_at=now()+interval '1 minute',updated_at=now(),last_error=null where id=j.id;
    elsif item->>'status'='error' then
      if item->'details'->>'error'='DeviceNotRegistered' then delete from public.device_push_tokens where expo_push_token=j.token and user_id=j.recipient; end if;
      update private.drink2_push_jobs set status=case when item->'details'->>'error'='MessageRateExceeded' and attempts<3 then 'pending' else 'failed' end,last_error=left(item::text,1000),available_at=now()+interval '30 seconds',updated_at=now() where id=j.id;
    else
      update private.drink2_push_jobs set status=case when j.status='checking' and j.created_at>now()-interval '1 day' then 'accepted' else 'failed' end,last_error='Push receipt not yet available',available_at=now()+interval '5 minutes',updated_at=now() where id=j.id;
    end if;
  end loop;

  -- Batch receipt checks too. Every job retains its own receipt identity.
  receipt_ids:='[]'::jsonb; ids:='{}'::uuid[];
  for j in select * from private.drink2_push_jobs where status='accepted' and available_at<=now() order by created_at limit 100 for update skip locked loop
    if j.created_at<now()-interval '1 day' then update private.drink2_push_jobs set status='failed',last_error='Receipt expired' where id=j.id; continue; end if;
    receipt_ids:=receipt_ids||jsonb_build_array(j.receipt_id); ids:=array_append(ids,j.id);
  end loop;
  if cardinality(ids)>0 then
    request_id:=net.http_post(url:='https://exp.host/--/api/v2/push/getReceipts',headers:='{"Content-Type":"application/json","Accept":"application/json"}'::jsonb,body:=jsonb_build_object('ids',receipt_ids),timeout_milliseconds:=10000);
    update private.drink2_push_jobs set status='checking',http_request_id=request_id,updated_at=now() where id=any(ids);
  end if;

  batch:='[]'::jsonb; ids:='{}'::uuid[]; pos:=0;
  for j in select jobs.*,coalesce(p.notification_sound,true) as audible from private.drink2_push_jobs jobs left join public.notification_preferences p on p.user_id=jobs.recipient
    where jobs.status='pending' and jobs.available_at<=now() order by jobs.created_at limit 100 for update of jobs skip locked loop
    if j.created_at<now()-interval '1 hour' or not private.drink2_notification_allowed(j.recipient,j.kind)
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
      select 1 from public.bartender_rounds r join public.events e on e.id=r.event_id
      where r.id=(j.payload->'data'->>'roundId')::uuid and r.closed_at is null and r.expires_at>now() and r.ordered_drinks<r.max_drinks
      and e.status in ('upcoming','live') and (e.owner_id=j.recipient or exists(select 1 from public.event_people p where p.event_id=e.id and p.user_id=j.recipient))
      and not exists(select 1 from public.bartender_round_orders o where o.round_id=r.id and o.user_id=j.recipient)
    ) then update private.drink2_push_jobs set status='skipped',updated_at=now() where id=j.id; continue; end if;
    -- Undo can lower the rolling count while the push waits for transport.
    if j.kind in ('pace-warning','safe-ride') and (
      (select count(*) from public.drink_requests d where d.requester_id=j.recipient and d.status='completed' and d.alcohol is not null and d.strength<>'none' and d.completed_at>now()-interval '24 hours') < case when j.kind='safe-ride' then 9 else 7 end
      or (j.kind='pace-warning' and exists(select 1 from public.activity_notifications a where a.recipient=j.recipient and a.kind='safe-ride' and a.created_at>now()-interval '24 hours'))
    ) then update private.drink2_push_jobs set status='skipped',updated_at=now() where id=j.id; continue; end if;
    batch:=batch||jsonb_build_array(j.payload||jsonb_build_object('to',j.token,'sound',case when j.audible then 'bell.wav' else null end,'channelId',case when j.audible then 'drink-bell-v1' else 'drink-silent-v1' end,'priority','high','ttl',3600,'data',j.payload->'data'||jsonb_build_object('notificationId',j.id)));
    ids:=array_append(ids,j.id);
    update private.drink2_push_jobs set ticket_index=pos where id=j.id;
    pos:=pos+1;
  end loop;
  if cardinality(ids)>0 then
    request_id:=net.http_post(url:='https://exp.host/--/api/v2/push/send',headers:='{"Content-Type":"application/json","Accept":"application/json"}'::jsonb,body:=batch,timeout_milliseconds:=10000);
    update private.drink2_push_jobs set status='sending',attempts=attempts+1,http_request_id=request_id,updated_at=now() where id=any(ids);
  end if;
  delete from private.drink2_push_jobs where created_at<now()-interval '7 days';
end $function$
;
