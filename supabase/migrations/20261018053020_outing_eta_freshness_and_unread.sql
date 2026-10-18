alter table public.outing_locations add column eta_recorded_at timestamptz;
create index outing_locations_expiry_idx on public.outing_locations(expires_at);
update public.outing_locations set eta_seconds=null;
create or replace function private.update_outing(target_event_id uuid,operation text,payload jsonb,action_key text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); room public.events%rowtype; manager boolean; saved uuid; item public.outing_items%rowtype; recipient uuid;
 details public.outing_details%rowtype; observed timestamptz; eta_at timestamptz; seconds integer; lat double precision; lon double precision; accuracy double precision;
begin
 if actor is null or not private.is_event_member(target_event_id) then raise exception 'Join this outing to continue'; end if;
 select * into room from public.events where id=target_event_id and event_type='outings' for update;
 if not found then raise exception 'Outing not found'; end if;
 manager:=private.can_manage_event(room.id);
 if operation='chat-read' then
  update public.activity_notifications set read_at=now() where recipient=actor and kind='outing-chat' and data->>'eventId'=room.id::text and read_at is null and created_at<=least(now(),(payload->>'through')::timestamptz);
  return '{}'::jsonb;
 end if;
 if operation='location-stop' then delete from public.outing_locations where event_id=room.id and user_id=actor; return '{}'::jsonb; end if;
 if room.status not in ('upcoming','live') then raise exception 'This outing has ended'; end if;
 if payload is null or jsonb_typeof(payload)<>'object' then raise exception 'Invalid outing update'; end if;
 case operation
 when 'rsvp' then
  if payload->>'response' is null or payload->>'response' not in ('yes','maybe','no') then raise exception 'Choose Coming, Maybe or Not coming'; end if;
  insert into public.outing_rsvps(event_id,user_id,response) values(room.id,actor,payload->>'response') on conflict(event_id,user_id) do update set response=excluded.response,updated_at=now();
  if payload->>'response'<>'yes' then delete from public.outing_locations where event_id=room.id and user_id=actor; end if;
 when 'details' then
  if not manager then raise exception 'Only organizers can change the plan'; end if;
  if payload ? 'starts_at' then
   if (payload->>'starts_at')::timestamptz<now()-interval '1 day' then raise exception 'Choose a valid meeting time'; end if;
   update public.events set starts_at=(payload->>'starts_at')::timestamptz where id=room.id;
  end if;
  insert into public.outing_details(event_id,description,place_name,latitude,longitude) values(room.id,coalesce(payload->>'description',''),coalesce(payload->>'place_name',''),(payload->>'latitude')::double precision,(payload->>'longitude')::double precision)
   on conflict(event_id) do update set description=excluded.description,place_name=excluded.place_name,latitude=excluded.latitude,longitude=excluded.longitude,updated_at=clock_timestamp();
  -- Old routes must not be compared with a changed destination or meeting time.
  update public.outing_locations set eta_seconds=null where event_id=room.id;
  for recipient in select user_id from public.event_people where event_id=room.id and user_id is not null and user_id<>actor loop
   perform private.enqueue_drink2_push(recipient,'outing-plan','Plan updated',room.title||': check the meeting time and place.',jsonb_build_object('screen','EventDetails','eventId',room.id),'outing-plan:'||room.id||':'||extract(epoch from clock_timestamp()));
  end loop;
 when 'item-add' then
  if action_key is null or length(action_key) not between 8 and 120 then raise exception 'An action key is required'; end if;
  select id into saved from public.outing_items where created_by=actor and client_key=action_key;
  if saved is not null then
   if not exists(select 1 from public.outing_items where id=saved and event_id=room.id) then raise exception 'This action belongs to another outing'; end if;
   return jsonb_build_object('id',saved);
  end if;
  if (select count(*) from public.outing_items where event_id=room.id)>=300 then raise exception 'This outing already has 300 list items'; end if;
  insert into public.outing_items(event_id,created_by,client_key,kind,name,quantity,cost) values(room.id,actor,action_key,payload->>'kind',btrim(payload->>'name'),coalesce(payload->>'quantity',''),nullif(payload->>'cost','')::numeric) returning id into saved;
 when 'item-update' then
  select * into item from public.outing_items where id=(payload->>'id')::uuid and event_id=room.id for update;
  if not found then raise exception 'This list item is no longer available'; end if;
  if payload ? 'done' then update public.outing_items set done=(payload->>'done')::boolean where id=item.id; end if;
  if payload ? 'claim' then
   if item.claimed_by is not null and item.claimed_by<>actor and not manager then raise exception 'Someone has already claimed this item'; end if;
   update public.outing_items set claimed_by=case when (payload->>'claim')::boolean then actor else null end where id=item.id;
  end if;
 when 'item-delete' then
  delete from public.outing_items where id=(payload->>'id')::uuid and event_id=room.id and (created_by=actor or manager);
  if not found then raise exception 'Only the item creator or organizers can remove it'; end if;
 when 'chat-send' then
  if action_key is null or length(action_key) not between 8 and 120 then raise exception 'A message key is required'; end if;
  select id into saved from public.outing_messages where sender_id=actor and client_key=action_key;
  if saved is not null then
   if not exists(select 1 from public.outing_messages where id=saved and event_id=room.id) then raise exception 'This message belongs to another outing'; end if;
   return jsonb_build_object('id',saved);
  end if;
  if exists(select 1 from public.outing_messages where sender_id=actor and created_at>clock_timestamp()-interval '1 second') then raise exception 'Give your last message a moment'; end if;
  insert into public.outing_messages(event_id,sender_id,client_key,body) values(room.id,actor,action_key,btrim(payload->>'body')) returning id into saved;
  for recipient in select user_id from public.event_people where event_id=room.id and user_id is not null and user_id<>actor loop
   perform private.enqueue_drink2_push(recipient,'outing-chat',room.title,left(coalesce((select display_name from public.profiles where id=actor),'Someone')||': '||btrim(payload->>'body'),200),jsonb_build_object('screen','EventDetails','eventId',room.id,'outingTab','chat','messageId',saved),'outing-message:'||saved);
  end loop;
 when 'chat-delete' then
  delete from public.outing_messages where id=(payload->>'id')::uuid and event_id=room.id and (sender_id=actor or manager);
  if not found then raise exception 'Only the sender or organizers can delete this message'; end if;
 when 'location' then
  if not exists(select 1 from public.outing_rsvps where event_id=room.id and user_id=actor and response='yes') then raise exception 'Set your RSVP to Coming before sharing location'; end if;
  observed:=(payload->>'recorded_at')::timestamptz;
  if observed is null or observed<now()-interval '3 minutes' or observed>now()+interval '1 minute' then raise exception 'Location is too old. Get a fresh position'; end if;
  lat:=(payload->>'latitude')::double precision; lon:=(payload->>'longitude')::double precision; accuracy:=(payload->>'accuracy')::double precision;
  select * into details from public.outing_details where event_id=room.id;
  eta_at:=(payload->>'eta_recorded_at')::timestamptz;
  seconds:=case when eta_at between now()-interval '3 minutes' and now()+interval '1 minute' and (payload->>'meeting_version')::timestamptz=details.updated_at then (payload->>'eta_seconds')::integer else null end;
  insert into public.outing_locations(event_id,user_id,latitude,longitude,accuracy,eta_seconds,eta_recorded_at,travel_mode,recorded_at,expires_at,meeting_version)
   values(room.id,actor,lat,lon,accuracy,seconds,eta_at,coalesce(payload->>'travel_mode','driving'),observed,now()+interval '3 minutes',details.updated_at)
   on conflict(event_id,user_id) do update set latitude=excluded.latitude,longitude=excluded.longitude,accuracy=excluded.accuracy,eta_seconds=excluded.eta_seconds,eta_recorded_at=excluded.eta_recorded_at,travel_mode=excluded.travel_mode,recorded_at=excluded.recorded_at,expires_at=excluded.expires_at,meeting_version=excluded.meeting_version
   where outing_locations.recorded_at<=excluded.recorded_at;
  if seconds is not null and seconds>60 and accuracy<=150 and eta_at+make_interval(secs=>seconds)>room.starts_at+interval '1 minute'
   and room.starts_at between now()-interval '2 hours' and now()+interval '6 hours' then
    perform private.enqueue_drink2_push(actor,'outing-late','You are running late',room.title||': your estimated arrival is after the meeting time.',jsonb_build_object('screen','EventDetails','eventId',room.id,'outingTab','location','meetingTime',room.starts_at,'meetingVersion',details.updated_at),'outing-late:'||room.id||':'||room.starts_at||':'||coalesce(details.updated_at::text,''));
  end if;
 when 'finish' then
  if not manager then raise exception 'Only organizers can finish this outing'; end if;
  update public.events set status='completed',ended_at=now(),ended_by=actor where id=room.id;
  delete from public.outing_locations where event_id=room.id;
 else raise exception 'Unknown outing action';
 end case;
 return jsonb_build_object('id',saved);
end $$;

create or replace function private.outing_snapshot(target_event_id uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare room public.events%rowtype; result jsonb;
begin
 if auth.uid() is null or not private.is_event_member(target_event_id) then raise exception 'Join this outing to continue'; end if;
 select * into room from public.events where id=target_event_id and event_type='outings';
 if not found then raise exception 'Outing not found'; end if;
 select jsonb_build_object('event',to_jsonb(room),'user_id',auth.uid(),'can_manage',private.can_manage_event(room.id),
  'details',coalesce((select to_jsonb(d) from public.outing_details d where event_id=room.id),jsonb_build_object('event_id',room.id,'description','','place_name','','latitude',null,'longitude',null,'updated_at',room.created_at)),
  'people',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'user_id',p.user_id,'name',p.name,'avatar_url',pr.avatar_url,'role',p.role,'response',coalesce(r.response,case when p.user_id=room.owner_id then 'yes' else 'maybe' end)) order by p.created_at,p.id)
   from public.event_people p left join public.profiles pr on pr.id=p.user_id left join public.outing_rsvps r on r.event_id=p.event_id and r.user_id=p.user_id where p.event_id=room.id),'[]'::jsonb),
  'items',coalesce((select jsonb_agg(to_jsonb(i) order by i.created_at,i.id) from public.outing_items i where i.event_id=room.id),'[]'::jsonb),
  'stats',jsonb_build_object('unread_messages',(select count(*) from public.activity_notifications where recipient=auth.uid() and kind='outing-chat' and data->>'eventId'=room.id::text and read_at is null),'messages',(select count(*) from public.outing_messages where event_id=room.id),'photos',(select count(*) from public.event_photos where event_id=room.id),'items_done',(select count(*) from public.outing_items where event_id=room.id and done),'items_total',(select count(*) from public.outing_items where event_id=room.id),'shopping_total',(select coalesce(sum(cost),0) from public.outing_items where event_id=room.id and kind='shopping'))
 ) into result;
 return result;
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


select cron.schedule('drink2-outing-location-cleanup','*/5 * * * *',$job$delete from public.outing_locations where expires_at<now()$job$);

