-- Four push categories. The existing invitation flag preserves old users' opt-outs.
alter table public.notification_preferences add column event_ended boolean not null default true;

create or replace function private.drink2_notification_allowed(person uuid,kind text)
returns boolean language sql stable security definer set search_path='' as $$
  select case when kind in ('new-order','drink-ready','event-invite','bartender-invite','event-ended') then
    coalesce((select p.push_enabled and case kind
      when 'new-order' then p.new_orders
      when 'drink-ready' then p.drink_ready
      when 'event-invite' then p.bartender_invites
      when 'bartender-invite' then p.bartender_invites
      when 'event-ended' then p.event_ended
      else false end from public.notification_preferences p where p.user_id=person),true)
    else false end;
$$;

create or replace function private.queue_drink2_activity()
returns trigger language plpgsql security definer set search_path='' as $$
declare person uuid; name text; event_title text; data jsonb;
begin
  if tg_table_name='drink_requests' then
    select title into event_title from public.events where id=new.event_id;
    select display_name into name from public.profiles where id=new.requester_id;
    data:=jsonb_build_object('eventId',new.event_id,'requestId',new.id,'screen','EventDetails');
    if tg_op='INSERT' and new.status='assigned' then
      -- Every host/bartender can see new orders, including tickets assigned to a teammate.
      for person in select distinct user_id from public.event_people where event_id=new.event_id
        and role in ('host','bartender') and user_id is not null
        and user_id is distinct from new.requester_id and user_id is distinct from new.logged_by loop
        perform private.enqueue_drink2_push(person,'new-order','Someone ordered a drink',
          coalesce(name,new.for_name,'A guest')||' ordered '||new.drink_name||' at '||coalesce(event_title,'the bar')||'.',data,'order:'||new.id);
      end loop;
    elsif tg_op='UPDATE' and new.status='completed' and old.status<>'completed' then
      perform private.enqueue_drink2_push(new.requester_id,'drink-ready','Your drink was delivered',
        new.drink_name||' was marked as delivered at '||coalesce(event_title,'the bar')||'.',data,'ready:'||new.id);
    end if;
  elsif tg_table_name='bartender_requests' then
    if new.status='pending' and (tg_op='INSERT' or old.status is distinct from new.status) then
      select title into event_title from public.events where id=new.event_id and status in ('upcoming','live');
      if event_title is not null then
        select display_name into name from public.profiles where id=new.requester_id;
        perform private.enqueue_drink2_push(new.invitee_id,'event-invite','Event invitation',
          coalesce(name,'A host')||' invited you to bartend at '||event_title||'.',
          jsonb_build_object('screen','Home','eventId',new.event_id,'inviteRequestId',new.id),
          'bartender:'||new.id||':'||extract(epoch from new.created_at));
      end if;
    end if;
  end if;
  -- Friend requests, reminders and moderation are handled inside the app.
  return new;
end;
$$;

create function private.queue_drink2_event_activity()
returns trigger language plpgsql security definer set search_path='' as $$
declare person uuid; room public.events%rowtype; inviter text;
begin
  if tg_table_name='events' then
    -- The status-transition trigger and per-token key also guard repeated end_event calls.
    for person in select distinct user_id from public.event_people where event_id=new.id and user_id is not null
      union select new.owner_id loop
      if person is distinct from coalesce(new.ended_by,auth.uid()) then
        perform private.enqueue_drink2_push(person,'event-ended','Event ended',new.title||' has ended. View the recap.',
          jsonb_build_object('screen','EventWrapped','eventId',new.id),'ended:'||new.id);
      end if;
    end loop;
  elsif tg_table_name='event_people' then
    -- Joining your own QR link, accepting an invite or approved re-entry is not a new invitation.
    if new.user_id is null or new.added_by is null or new.user_id=new.added_by or new.user_id=auth.uid()
      or exists(select 1 from public.event_access_requests where event_id=new.event_id and user_id=new.user_id and request_kind='join') then return new; end if;
    select * into room from public.events where id=new.event_id and status in ('upcoming','live');
    if room.id is null then return new; end if;
    select display_name into inviter from public.profiles where id=new.added_by;
    perform private.enqueue_drink2_push(new.user_id,'event-invite','Event invitation',
      coalesce(inviter,'A host')||' invited you to '||room.title||' as a '||new.role||'.',
      jsonb_build_object('screen','EventDetails','eventId',room.id),'event-invite:'||new.id);
  end if;
  return new;
end;
$$;
revoke all on function private.queue_drink2_event_activity() from public,anon,authenticated;
create trigger drink2_event_invitation_notifications after insert on public.event_people
for each row execute function private.queue_drink2_event_activity();
create trigger drink2_event_ended_notifications after update of status on public.events
for each row when (old.status is distinct from new.status and new.status='completed')
execute function private.queue_drink2_event_activity();

create or replace function private.dispatch_drink2_push() returns void language plpgsql security definer set search_path='' as $$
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
    if j.kind='drink-ready' and not exists(select 1 from public.drink_requests where id=(j.payload->'data'->>'requestId')::uuid and status='completed') then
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
end $$;
