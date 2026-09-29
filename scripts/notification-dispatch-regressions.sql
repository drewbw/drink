-- Run against disposable QA accounts only. Set drink2.qa_host and drink2.qa_guest first.
-- Every fake device, job, and HTTP request rolls back; no external message is sent.
begin;
do $$
declare host_id uuid:=current_setting('drink2.qa_host')::uuid; guest_id uuid:=current_setting('drink2.qa_guest')::uuid; job record; payload jsonb;
begin
insert into public.device_push_tokens(user_id,expo_push_token,platform) values(host_id,'ExpoPushToken[drink2_qa_host]','android'),(guest_id,'ExpoPushToken[drink2_qa_guest]','android');
update public.notification_preferences set new_orders=true,notification_sound=false where user_id=host_id;
perform private.enqueue_drink2_push(host_id,'new-order','QA','QA','{}','qa:dedupe');
perform private.enqueue_drink2_push(host_id,'new-order','QA','QA','{}','qa:dedupe');
if (select count(*) from private.drink2_push_jobs where dedupe_key='qa:dedupe')<>1 then raise exception 'deduplication failed'; end if;
perform private.dispatch_drink2_push();
select * into job from private.drink2_push_jobs where dedupe_key='qa:dedupe';
select convert_from(body,'UTF8')::jsonb into payload from net.http_request_queue where id=job.http_request_id;
if payload->>'channelId'<>'drink-silent-v1' or payload->>'sound' is not null then raise exception 'silent settings ignored'; end if;
insert into net._http_response(id,status_code,content) values(job.http_request_id,200,'{"data":{"status":"ok","id":"qa-receipt"}}');
perform private.dispatch_drink2_push();
if (select status from private.drink2_push_jobs where id=job.id)<>'accepted' then raise exception 'ticket not accepted'; end if;
update private.drink2_push_jobs set available_at=now()-interval '1 minute' where id=job.id;
perform private.dispatch_drink2_push();
select * into job from private.drink2_push_jobs where id=job.id;
insert into net._http_response(id,status_code,content) values(job.http_request_id,200,'{"data":{"qa-receipt":{"status":"ok"}}}');
perform private.dispatch_drink2_push();
if (select status from private.drink2_push_jobs where id=job.id)<>'delivered' then raise exception 'receipt not processed'; end if;
perform private.enqueue_drink2_push(guest_id,'drink-ready','QA','QA','{}','qa:ready');
perform private.dispatch_drink2_push();
select * into job from private.drink2_push_jobs where dedupe_key='qa:ready';
select convert_from(body,'UTF8')::jsonb into payload from net.http_request_queue where id=job.http_request_id;
if payload->>'sound'<>'bell.wav' or payload->>'channelId'<>'drink-bell-v1' then raise exception 'bell missing'; end if;
insert into net._http_response(id,status_code,content) values(job.http_request_id,200,'{"data":{"status":"error","details":{"error":"DeviceNotRegistered"}}}');
perform private.dispatch_drink2_push();
if (select status from private.drink2_push_jobs where id=job.id)<>'failed' or exists(select 1 from public.device_push_tokens where expo_push_token='ExpoPushToken[drink2_qa_guest]') then raise exception 'invalid device not retired'; end if;
update public.notification_preferences set new_orders=false where user_id=host_id;
perform private.enqueue_drink2_push(host_id,'new-order','QA','QA','{}','qa:disabled');
if exists(select 1 from private.drink2_push_jobs where dedupe_key='qa:disabled') then raise exception 'category optout ignored'; end if;
end $$;
rollback;
select 'PASS: deduplication, silent channel, bell channel, ticket and receipt states, invalid-token retirement, category opt-out. Rolled back; no notification sent.' as result;
