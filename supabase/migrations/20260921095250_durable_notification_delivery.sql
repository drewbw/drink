create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron;

-- Private durable outbox. Nothing in this schema is exposed through the client API.
create table private.drink2_push_jobs (
  id uuid primary key default gen_random_uuid(),
  recipient uuid not null references public.profiles(id) on delete cascade,
  token text not null,
  kind text not null,
  payload jsonb not null,
  dedupe_key text not null,
  status text not null default 'pending',
  attempts integer not null default 0,
  http_request_id bigint,
  receipt_id text,
  last_error text,
  available_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(dedupe_key,token)
);
alter table private.drink2_push_jobs enable row level security;
revoke all on private.drink2_push_jobs from public,anon,authenticated;
create index drink2_push_jobs_pending on private.drink2_push_jobs(status,available_at);

create function private.drink2_notification_allowed(person uuid,kind text) returns boolean
language sql stable security definer set search_path='' as $$
  select coalesce((select push_enabled and case kind
    when 'new-order' then new_orders when 'drink-ready' then drink_ready when 'nudge' then order_nudges
    when 'friend-request' then friend_requests when 'bartender-invite' then bartender_invites else false end
    from public.notification_preferences where user_id=person),true);
$$;
revoke all on function private.drink2_notification_allowed(uuid,text) from public,anon,authenticated;

create function private.enqueue_drink2_push(person uuid,kind text,title text,body text,data jsonb,dedupe text) returns void
language plpgsql security definer set search_path='' as $$
begin
  if person is null or not private.drink2_notification_allowed(person,kind) then return; end if;
  insert into private.drink2_push_jobs(recipient,token,kind,payload,dedupe_key)
  select person,t.expo_push_token,kind,jsonb_build_object('title',left(title,100),'body',left(body,200),'data',data || jsonb_build_object('notificationKind',kind)),dedupe
  from public.device_push_tokens t where t.user_id=person
  on conflict(dedupe_key,token) do nothing;
end;
$$;
revoke all on function private.enqueue_drink2_push(uuid,text,text,text,jsonb,text) from public,anon,authenticated;

create function private.dispatch_drink2_push() returns void
language plpgsql security definer set search_path='' as $$
declare j record; r record; response jsonb; item jsonb; audible boolean; request_id bigint;
begin
  if not pg_try_advisory_xact_lock(71240852) then return; end if;
  -- Read both push tickets and subsequent provider receipts; HTTP 200 alone is not success.
  for j in select * from private.drink2_push_jobs where status in ('sending','checking') order by updated_at limit 100 for update skip locked loop
    select * into r from net._http_response where id=j.http_request_id;
    if r.id is null then
      if j.updated_at<now()-interval '2 minutes' then
        update private.drink2_push_jobs set status=case when j.status='checking' then 'accepted' when attempts<3 then 'pending' else 'failed' end,last_error='Transport response timed out',available_at=now()+interval '1 minute',updated_at=now() where id=j.id;
      end if;
      continue;
    end if;
    begin response := r.content::jsonb; exception when others then response := '{}'::jsonb; end;
    if coalesce(r.status_code,0)<>200 then
      update private.drink2_push_jobs set status=case when attempts>=3 or (r.status_code between 400 and 499 and r.status_code<>429) then 'failed' when j.status='checking' then 'accepted' else 'pending' end,last_error=coalesce(r.error_msg,'Push HTTP '||r.status_code),available_at=now()+interval '1 minute',updated_at=now() where id=j.id;
      continue;
    end if;
    item := case when j.status='checking' then response->'data'->j.receipt_id else response->'data' end;
    if item->>'status'='ok' then
      update private.drink2_push_jobs set status=case when j.status='checking' then 'delivered' else 'accepted' end,receipt_id=coalesce(item->>'id',j.receipt_id),available_at=now()+interval '1 minute',updated_at=now(),last_error=null where id=j.id;
    elsif item->>'status'='error' then
      if item->'details'->>'error'='DeviceNotRegistered' then delete from public.device_push_tokens where expo_push_token=j.token and user_id=j.recipient; end if;
      update private.drink2_push_jobs set status=case when item->'details'->>'error'='MessageRateExceeded' and attempts<3 then 'pending' else 'failed' end,last_error=left(item::text,1000),available_at=now()+interval '1 minute',updated_at=now() where id=j.id;
    else
      update private.drink2_push_jobs set status=case when j.status='checking' and j.created_at>now()-interval '1 day' then 'accepted' else 'failed' end,last_error='Push receipt not yet available',available_at=now()+interval '5 minutes',updated_at=now() where id=j.id;
    end if;
  end loop;

  for j in select * from private.drink2_push_jobs where status in ('pending','accepted') and available_at<=now() order by created_at limit 50 for update skip locked loop
    if j.status='accepted' then
      if j.created_at<now()-interval '1 day' then update private.drink2_push_jobs set status='failed',last_error='Receipt expired' where id=j.id; continue; end if;
      request_id := net.http_post(url:='https://exp.host/--/api/v2/push/getReceipts',headers:='{"Content-Type":"application/json","Accept":"application/json"}'::jsonb,body:=jsonb_build_object('ids',jsonb_build_array(j.receipt_id)),timeout_milliseconds:=10000);
      update private.drink2_push_jobs set status='checking',http_request_id=request_id,updated_at=now() where id=j.id;
    else
      if j.created_at<now()-interval '1 hour' or not private.drink2_notification_allowed(j.recipient,j.kind)
        or not exists(select 1 from public.device_push_tokens where expo_push_token=j.token and user_id=j.recipient) then
        update private.drink2_push_jobs set status='skipped',updated_at=now() where id=j.id; continue;
      end if;
      select coalesce((select notification_sound from public.notification_preferences where user_id=j.recipient),true) into audible;
      request_id := net.http_post(url:='https://exp.host/--/api/v2/push/send',headers:='{"Content-Type":"application/json","Accept":"application/json"}'::jsonb,
        body:=j.payload || jsonb_build_object('to',j.token,'sound',case when audible then 'bell.wav' else null end,'channelId',case when audible then 'drink-bell-v1' else 'drink-silent-v1' end,'priority','high','ttl',3600,'data',j.payload->'data'||jsonb_build_object('notificationId',j.id)),timeout_milliseconds:=10000);
      update private.drink2_push_jobs set status='sending',attempts=attempts+1,http_request_id=request_id,updated_at=now() where id=j.id;
    end if;
  end loop;
  delete from private.drink2_push_jobs where created_at<now()-interval '7 days';
end;
$$;
revoke all on function private.dispatch_drink2_push() from public,anon,authenticated;

create function private.queue_drink2_activity() returns trigger
language plpgsql security definer set search_path='' as $$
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
  -- The durable row is saved even if pg_net is temporarily unavailable.
  begin perform private.dispatch_drink2_push(); exception when others then raise warning 'Drink2 push dispatch delayed: %',sqlerrm; end;
  return new;
end;
$$;
revoke all on function private.queue_drink2_activity() from public,anon,authenticated;
create trigger drink2_order_notifications after insert or update of status on public.drink_requests for each row execute function private.queue_drink2_activity();
create trigger drink2_friend_notifications after insert or update of status on public.friendships for each row execute function private.queue_drink2_activity();
create trigger drink2_bartender_notifications after insert or update of status on public.bartender_requests for each row execute function private.queue_drink2_activity();

create table private.drink2_nudges(request_id uuid primary key references public.drink_requests(id) on delete cascade,last_nudged_at timestamptz not null);
alter table private.drink2_nudges enable row level security;
revoke all on private.drink2_nudges from public,anon,authenticated;
create function private.nudge_drink_request(target_request_id uuid) returns void
language plpgsql security definer set search_path='' as $$
declare ticket record; person uuid; name text; claimed uuid;
begin
  select * into ticket from public.drink_requests where id=target_request_id and requester_id=(select auth.uid()) and status='assigned';
  if not found then raise exception 'Pending order not found'; end if;
  insert into private.drink2_nudges values(target_request_id,now()) on conflict(request_id) do update set last_nudged_at=now() where private.drink2_nudges.last_nudged_at<now()-interval '1 minute' returning request_id into claimed;
  if claimed is null then raise exception 'Please wait a minute before reminding the bar again.'; end if;
  select display_name into name from public.profiles where id=auth.uid();
  for person in select distinct user_id from public.event_people where event_id=ticket.event_id and role in ('host','bartender') and user_id is not null and user_id<>auth.uid()
    and (ticket.assigned_bartender_id is null or user_id=ticket.assigned_bartender_id) loop
    perform private.enqueue_drink2_push(person,'nudge','A gentle reminder',coalesce(name,'A guest')||' is waiting for '||ticket.drink_name,jsonb_build_object('eventId',ticket.event_id,'requestId',ticket.id,'screen','EventDetails'),'nudge:'||ticket.id||':'||extract(epoch from now())::bigint);
  end loop;
  begin perform private.dispatch_drink2_push(); exception when others then raise warning 'Drink2 push dispatch delayed: %',sqlerrm; end;
end;
$$;
revoke all on function private.nudge_drink_request(uuid) from public,anon;
grant execute on function private.nudge_drink_request(uuid) to authenticated;
create function public.nudge_drink_request(target_request_id uuid) returns void language sql security invoker set search_path='' as $$ select private.nudge_drink_request(target_request_id); $$;
revoke all on function public.nudge_drink_request(uuid) from public,anon;
grant execute on function public.nudge_drink_request(uuid) to authenticated;

create function private.register_device_push_token(token text,device_platform text) returns void
language plpgsql security definer set search_path='' as $$
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if token !~ '^(ExponentPushToken|ExpoPushToken)\[[A-Za-z0-9_-]+\]$' or device_platform not in ('ios','android') then raise exception 'Invalid device registration'; end if;
  insert into public.device_push_tokens(user_id,expo_push_token,platform,updated_at) values(auth.uid(),token,device_platform,now())
  on conflict(expo_push_token) do update set user_id=auth.uid(),platform=excluded.platform,updated_at=now();
end;
$$;
revoke all on function private.register_device_push_token(text,text) from public,anon;
grant execute on function private.register_device_push_token(text,text) to authenticated;
create function public.register_device_push_token(token text,device_platform text) returns void language sql security invoker set search_path='' as $$ select private.register_device_push_token(token,device_platform); $$;
revoke all on function public.register_device_push_token(text,text) from public,anon;
grant execute on function public.register_device_push_token(text,text) to authenticated;

select cron.schedule('drink2-push-delivery','* * * * *','select private.dispatch_drink2_push()');
