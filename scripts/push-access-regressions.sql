begin;
do $qa$
declare host_id uuid:=gen_random_uuid(); bar_id uuid:=gen_random_uuid(); guest_id uuid:=gen_random_uuid(); room uuid; req uuid; next_req uuid; person uuid;
begin
  insert into auth.users(id,email,raw_user_meta_data,is_anonymous) values
    (host_id,host_id||'@example.invalid',jsonb_build_object('display_name','QA push access host','handle','qa_'||left(replace(host_id::text,'-',''),15)),false),
    (bar_id,bar_id||'@example.invalid',jsonb_build_object('display_name','QA push access bartender','handle','qa_'||left(replace(bar_id::text,'-',''),15)),false),
    (guest_id,guest_id||'@example.invalid',jsonb_build_object('display_name','QA push access guest','handle','qa_'||left(replace(guest_id::text,'-',''),15)),false);
  perform set_config('request.jwt.claim.sub',host_id::text,true);
  perform set_config('request.jwt.claim.role','authenticated',true);
  insert into public.events(owner_id,title,event_type,starts_at,status,guests_can_order_anything)
    values(host_id,'QA_ROLLBACK_PUSH_ACCESS','other',now(),'live',true) returning id into room;
  insert into public.event_people(event_id,user_id,name,role,added_by) values
    (room,host_id,'QA Host','host',host_id),(room,bar_id,'QA Bartender','bartender',host_id),(room,guest_id,'QA Guest','guest',host_id);
  insert into public.device_push_tokens(user_id,expo_push_token,platform) values
    (host_id,'ExpoPushToken[qa_access_host]','android'),(bar_id,'ExpoPushToken[qa_access_bar]','android'),(guest_id,'ExpoPushToken[qa_access_guest]','android');
  perform set_config('request.jwt.claim.sub',guest_id::text,true);
  select request_id into req from public.create_drink_request(room,null,'Coke',null,'Coke','none','','',false);
  perform set_config('request.jwt.claim.sub',bar_id::text,true);
  perform public.request_event_role_change(room,'guest');
  perform private.dispatch_drink2_push();
  if not exists(select 1 from private.drink2_push_jobs where recipient=bar_id and payload->'data'->>'requestId'=req::text and status='skipped') then raise exception 'Demoted bartender received queued new-order push'; end if;
  if not exists(select 1 from private.drink2_push_jobs where recipient=host_id and payload->'data'->>'requestId'=req::text and status='sending') then raise exception 'Active host did not receive queued new-order push'; end if;

  perform set_config('request.jwt.claim.sub',host_id::text,true);
  update public.event_people set role='bartender' where event_id=room and user_id=bar_id;
  perform set_config('request.jwt.claim.sub',guest_id::text,true);
  select request_id into next_req from public.create_drink_request(room,null,'Coke',null,'Coke','none','','',false);
  perform set_config('request.jwt.claim.sub',host_id::text,true);
  select id into person from public.event_people where event_id=room and user_id=bar_id;
  perform public.kick_event_person(person);
  perform private.dispatch_drink2_push();
  if not exists(select 1 from private.drink2_push_jobs where recipient=bar_id and payload->'data'->>'requestId'=next_req::text and status='skipped') then raise exception 'Kicked bartender received queued new-order push'; end if;

  perform public.complete_drink_request(req);
  perform public.complete_drink_request(next_req);
  perform set_config('request.jwt.claim.sub',guest_id::text,true);
  select request_id into req from public.create_drink_request(room,null,'Coke',null,'Coke','none','','',false);
  perform set_config('request.jwt.claim.sub',host_id::text,true);
  perform public.complete_drink_request(req);
  select id into person from public.event_people where event_id=room and user_id=guest_id;
  perform public.kick_event_person(person);
  perform private.dispatch_drink2_push();
  if not exists(select 1 from private.drink2_push_jobs where recipient=host_id and kind='new-order' and payload->'data'->>'requestId'=req::text and status='skipped') then raise exception 'Already delivered ticket generated stale new-order push'; end if;
  if exists(select 1 from private.drink2_push_jobs where recipient=guest_id and kind='drink-ready' and status<>'skipped') then raise exception 'Removed guest received queued delivery push'; end if;
  perform public.end_event(room);
  perform private.enqueue_drink2_push(guest_id,'event-ended','QA','QA',jsonb_build_object('eventId',room,'screen','EventWrapped'),'qa:access-ended');
  perform private.dispatch_drink2_push();
  if not exists(select 1 from private.drink2_push_jobs where recipient=guest_id and kind='event-ended' and status='skipped') then raise exception 'Removed guest received queued ended push'; end if;
end $qa$;
select 'PASS: queued alerts recheck membership, bartender role and ticket state; active host still receives new orders. All fixtures/network requests rolled back.' as result;
rollback;
