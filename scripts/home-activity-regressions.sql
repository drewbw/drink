-- All fixtures roll back. No real push is sent.
begin;
do $qa$
declare h uuid:=gen_random_uuid(); g uuid:=gen_random_uuid(); other_user uuid:=gen_random_uuid(); anonymous_user uuid:=gen_random_uuid(); room uuid; req uuid; claim text;
begin
  insert into auth.users(id,email,raw_user_meta_data,is_anonymous) values
    (h,h||'@example.invalid',jsonb_build_object('display_name','QA Host','handle','qa_'||left(replace(h::text,'-',''),15)),false),
    (g,g||'@example.invalid',jsonb_build_object('display_name','QA Guest','handle','qa_'||left(replace(g::text,'-',''),15)),false),
    (other_user,other_user||'@example.invalid',jsonb_build_object('display_name','QA Other','handle','qa_'||left(replace(other_user::text,'-',''),15)),false);
  insert into public.notification_preferences(user_id,push_enabled) values(g,false) on conflict(user_id) do update set push_enabled=false;
  perform private.enqueue_drink2_push(g,'event-update','QA INBOX','Without push or device','{}','qa-inbox-once');
  perform private.enqueue_drink2_push(g,'event-update','QA INBOX','Without push or device','{}','qa-inbox-once');
  perform private.enqueue_drink2_push(other_user,'event-update','QA OTHER','Private','{}','qa-inbox-other');
  if (select count(*) from public.activity_notifications where recipient=g and dedupe_key='qa-inbox-once')<>1 then raise exception 'In-app activity absent or duplicated without push'; end if;
  if exists(select 1 from private.drink2_push_jobs where recipient=g) then raise exception 'Push opt-out was bypassed'; end if;
  insert into auth.users(id,raw_user_meta_data,is_anonymous) values(anonymous_user,jsonb_build_object('display_name','QA Anonymous'),true);
  perform private.enqueue_drink2_push(anonymous_user,'event-update','Guest history','Survives sign-in','{}','qa-guest-history');
  perform set_config('request.jwt.claim.sub',anonymous_user::text,true);claim:=public.begin_guest_account_link();
  perform set_config('request.jwt.claim.sub',other_user::text,true);perform public.finish_guest_account_link(claim);perform public.finish_guest_account_link(claim);
  if (select count(*) from public.activity_notifications where recipient=other_user and dedupe_key='qa-guest-history')<>1 or exists(select 1 from public.activity_notifications where recipient=anonymous_user) then raise exception 'Guest sign-in lost or duplicated activity history'; end if;
  perform set_config('request.jwt.claim.role','authenticated',true);perform set_config('request.jwt.claim.sub',h::text,true);
  insert into public.events(owner_id,title,event_type,starts_at,status,guests_can_order_anything) values(h,'QA_ROLLBACK_HOME_ACTIVITY','other',now(),'live',true) returning id into room;
  insert into public.event_people(event_id,user_id,name,role,added_by) values(room,h,'QA Host','host',h),(room,g,'QA Guest','guest',h);
  perform set_config('request.jwt.claim.sub',g::text,true);
  select request_id into req from public.create_drink_request(room,null,'Coke',null,'Coke','none','','',false,'qa-home-activity-request','pickup','0:1',250);
  if not exists(select 1 from public.activity_notifications where recipient=h and kind='new-order' and data->>'requestId'=req::text and read_at is null) then raise exception 'Bar alert missing'; end if;
  perform set_config('request.jwt.claim.sub',h::text,true);perform public.complete_drink_request(req);
  if not exists(select 1 from public.activity_notifications where recipient=g and kind='drink-ready' and data->>'requestId'=req::text and read_at is null) then raise exception 'Ready activity missing for push-disabled guest'; end if;
  if exists(select 1 from public.activity_notifications where kind='new-order' and data->>'requestId'=req::text and read_at is null) then raise exception 'Terminal order alert stayed unread'; end if;
  perform public.reopen_drink_request(req);
  if exists(select 1 from public.activity_notifications where kind='drink-ready' and data->>'requestId'=req::text) then raise exception 'Undo left a false ready alert'; end if;
  perform public.complete_drink_request(req);perform set_config('request.jwt.claim.sub',g::text,true);perform public.mark_drink_picked_up(req);
  if exists(select 1 from public.activity_notifications where kind='drink-ready' and data->>'requestId'=req::text and read_at is null) then raise exception 'Collected pickup stayed unread'; end if;
  perform set_config('drink2.qa_activity_guest',g::text,true);perform set_config('drink2.qa_activity_other',other_user::text,true);
end $qa$;
set local role authenticated;
select set_config('request.jwt.claim.sub',current_setting('drink2.qa_activity_guest'),true);
do $qa$
declare n integer; denied boolean:=false;
begin
  if exists(select 1 from public.activity_notifications where recipient<>auth.uid()) then raise exception 'Activity leaked another account'; end if;
  update public.activity_notifications set read_at=now() where recipient=current_setting('drink2.qa_activity_other')::uuid;get diagnostics n=row_count;
  if n<>0 then raise exception 'Marked another account read'; end if;
  update public.activity_notifications set read_at=now() where dedupe_key='qa-inbox-once';get diagnostics n=row_count;
  if n<>1 then raise exception 'Own read action failed'; end if;
  begin update public.activity_notifications set title='tampered'; exception when insufficient_privilege then denied:=true; end;
  if not denied then raise exception 'Client modified activity content'; end if;
  denied:=false;
  begin insert into public.activity_notifications(recipient,kind,title,dedupe_key) values(auth.uid(),'event-update','forged','forged'); exception when insufficient_privilege then denied:=true; end;
  if not denied then raise exception 'Client forged an activity'; end if;
end $qa$;
reset role;
select 'PASS: durable activity without push/devices; deduplication; completed/undo/pickup reconciliation; own-account RLS; read-only content; no client forgery. Fixtures rolled back.' as result;
rollback;
