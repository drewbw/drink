-- Push transport runs outside order transactions, in bounded batches.
alter table private.drink2_push_jobs add column ticket_index integer not null default 0;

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

CREATE OR REPLACE FUNCTION private.queue_drink2_activity()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare person uuid; name text; event_title text; data jsonb;
begin
  if tg_table_name='drink_requests' then
    select title into event_title from public.events where id=new.event_id;
    select display_name into name from public.profiles where id=new.requester_id;
    data := jsonb_build_object('eventId',new.event_id,'requestId',new.id,'screen','EventDetails');
    if tg_op='INSERT' and new.status='assigned' then
      for person in select distinct user_id from public.event_people where event_id=new.event_id and role in ('host','bartender') and user_id is not null
        and user_id is distinct from new.requester_id and user_id is distinct from new.logged_by
        and (new.assigned_bartender_id is null or user_id=new.assigned_bartender_id) loop
        perform private.enqueue_drink2_push(person,'new-order','New order · '||coalesce(event_title,'DRINK2'),coalesce(name,new.for_name,'A guest')||' ordered '||new.drink_name,data,'order:'||new.id);
      end loop;
    elsif tg_op='UPDATE' and new.status='completed' and old.status<>'completed' then
      perform private.enqueue_drink2_push(new.requester_id,'drink-ready','Your drink is ready',new.drink_name||' is ready at '||coalesce(event_title,'the bar')||'.',data,'ready:'||new.id);
    end if;
  elsif tg_table_name='friendships' then
    if new.status='pending' and (tg_op='INSERT' or old.status is distinct from new.status) then
      person := case when new.requested_by=new.user_one then new.user_two else new.user_one end;
      select display_name into name from public.profiles where id=new.requested_by;
      perform private.enqueue_drink2_push(person,'friend-request','New friend request',coalesce(name,'Someone')||' wants to be friends.',jsonb_build_object('screen','Friends','profileId',new.requested_by),'friend:'||new.id||':'||extract(epoch from now())::bigint);
    end if;
  elsif tg_table_name='bartender_requests' then
    if new.status='pending' and (tg_op='INSERT' or old.status is distinct from new.status) then
      select title into event_title from public.events where id=new.event_id;
      perform private.enqueue_drink2_push(new.invitee_id,'bartender-invite','You’re invited to the bar','Help serve at '||coalesce(event_title,'an event')||'.',jsonb_build_object('screen','Home','eventId',new.event_id),'bartender:'||new.id);
    end if;
  end if;
  return new;
end;
$function$;

create or replace function private.drink2_notification_allowed(person uuid,kind text) returns boolean language sql stable security definer set search_path='' as $$
  select coalesce((select push_enabled and case kind when 'new-order' then new_orders when 'drink-ready' then drink_ready when 'nudge' then order_nudges when 'friend-request' then friend_requests when 'bartender-invite' then bartender_invites when 'event-access' then true else false end from public.notification_preferences where user_id=person),true);
$$;

create function private.queue_event_access_notification() returns trigger language plpgsql security definer set search_path='' as $$
declare person uuid; display_name text; title text;
begin
  if tg_table_name='event_access_requests' then
    if new.status<>'pending' then return new; end if;
    if tg_op='UPDATE' and old.status='pending' and old.requested_role=new.requested_role then return new; end if;
    select p.display_name into display_name from public.profiles p where p.id=new.user_id;
    select e.title into title from public.events e where e.id=new.event_id;
    for person in select user_id from public.event_people where event_id=new.event_id and role in ('host','bartender') and user_id is not null and user_id<>new.user_id loop
      perform private.enqueue_drink2_push(person,'event-access',coalesce(display_name,'Someone')||case when new.request_kind='role' then ' is requesting to become a '||new.requested_role else ' is requesting to join' end,coalesce(title,'Your event'),jsonb_build_object('screen','Home','eventId',new.event_id),'access-request:'||new.id||':'||extract(epoch from new.created_at));
    end loop;
  elsif tg_table_name='event_access_notices' then
    perform private.enqueue_drink2_push(new.user_id,'event-access',new.event_title,new.message,jsonb_build_object('screen','Home','eventId',new.event_id),'access-notice:'||new.id);
  end if;
  return new;
end $$;
revoke all on function private.queue_event_access_notification() from public,anon,authenticated;
create trigger event_access_request_notifications after insert or update on public.event_access_requests for each row execute function private.queue_event_access_notification();
create trigger event_access_notice_notifications after insert on public.event_access_notices for each row execute function private.queue_event_access_notification();
select cron.schedule('drink2-push-delivery','5 seconds','select private.dispatch_drink2_push()');
