-- Disposable identities, tokens, jobs and pg_net requests all roll back. No real alert is sent.
begin;
do $qa$
declare
  ids uuid[]:=array[gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid()];
  labels text[]:=array['Host','Bartender','Guest','QR guest','Kicked guest','Invited bartender'];
  room uuid; req uuid; pending uuid; person uuid; count_before bigint; http_id bigint; body jsonb; idx integer;
begin
  for idx in 1..6 loop
    insert into auth.users(id,email,raw_user_meta_data,is_anonymous) values(ids[idx],ids[idx]||'@example.invalid',
      jsonb_build_object('display_name','QA '||labels[idx],'handle','qa_'||left(replace(ids[idx]::text,'-',''),15)),false);
    insert into public.device_push_tokens(user_id,expo_push_token,platform) values(ids[idx],'ExpoPushToken[qa_four_'||idx||']','android');
  end loop;
  perform set_config('request.jwt.claim.sub',ids[1]::text,true);
  perform set_config('request.jwt.claim.role','authenticated',true);
  insert into public.events(owner_id,title,event_type,starts_at,status,guests_can_order_anything)
    values(ids[1],'QA_ROLLBACK_FOUR_NOTIFICATIONS','other',now(),'live',true) returning id into room;
  insert into public.event_people(event_id,user_id,name,role,added_by) values
    (room,ids[1],'QA Host','host',ids[1]),(room,ids[2],'QA Bartender','bartender',ids[1]),(room,ids[3],'QA Guest','guest',ids[1]);
  if (select count(*) from private.drink2_push_jobs where recipient=any(ids) and kind='event-invite')<>2 then raise exception 'Direct event invitations missing or self-invite sent'; end if;
  if exists(select 1 from private.drink2_push_jobs where recipient=any(ids) and payload->'data'->>'screen'<>'EventDetails') then raise exception 'Direct invitation route incorrect'; end if;
  for idx in 4..5 loop
    perform set_config('request.jwt.claim.sub',ids[idx]::text,true);
    insert into public.event_people(event_id,user_id,name,role,added_by) values(room,ids[idx],'QA '||labels[idx],'guest',ids[idx]);
  end loop;
  if (select count(*) from private.drink2_push_jobs where recipient=any(ids) and kind='event-invite')<>2 then raise exception 'QR join generated a self-invitation'; end if;
  perform set_config('request.jwt.claim.sub',ids[1]::text,true);
  select request_id into pending from public.request_bartender(room,'qa_'||left(replace(ids[6]::text,'-',''),15));
  if not exists(select 1 from private.drink2_push_jobs where recipient=ids[6] and kind='event-invite' and payload->'data'->>'screen'='Home' and payload->'data'->>'inviteRequestId'=pending::text) then raise exception 'Bartender invitation/acceptance route missing'; end if;
  -- Accepting an invitation must suppress its now-stale queued alert and avoid a second invite.
  perform set_config('request.jwt.claim.sub',ids[6]::text,true);
  perform public.respond_bartender_request(pending,true);
  if (select count(*) from private.drink2_push_jobs where recipient=ids[6] and kind='event-invite')<>1 then raise exception 'Accepted invitation duplicated'; end if;
  perform private.dispatch_drink2_push();
  if not exists(select 1 from private.drink2_push_jobs where recipient=ids[6] and kind='event-invite' and status='skipped') then raise exception 'Accepted invitation still sent'; end if;
  delete from private.drink2_push_jobs where recipient=any(ids);

  -- Default preferences, including accounts with no saved row; sender receives no new-order alert.
  perform set_config('request.jwt.claim.sub',ids[3]::text,true);
  select request_id into req from public.create_drink_request(room,null,'Coke',null,'Coke','none','','',false);
  if (select count(*) from private.drink2_push_jobs where recipient=any(ids) and kind='new-order')<>3 then raise exception 'New orders must reach the entire bar team'; end if;
  if exists(select 1 from private.drink2_push_jobs where recipient=ids[3] and kind='new-order') then raise exception 'Guest received new-order alert'; end if;
  perform set_config('request.jwt.claim.sub',ids[1]::text,true);
  perform public.complete_drink_request(req);
  perform public.complete_drink_request(req);
  if (select count(*) from private.drink2_push_jobs where recipient=any(ids) and kind='drink-ready')<>1
    or not exists(select 1 from private.drink2_push_jobs where recipient=ids[3] and kind='drink-ready' and payload->>'title'='Your drink was delivered') then raise exception 'Delivery recipient/message/idempotency incorrect'; end if;

  insert into public.notification_preferences(user_id,new_orders) values(ids[2],false) on conflict(user_id) do update set new_orders=false;
  insert into public.notification_preferences(user_id,drink_ready) values(ids[3],false) on conflict(user_id) do update set drink_ready=false;
  insert into public.notification_preferences(user_id,push_enabled) values(ids[4],false) on conflict(user_id) do update set push_enabled=false;
  perform set_config('request.jwt.claim.sub',ids[3]::text,true);
  select request_id into req from public.create_drink_request(room,null,'Coke',null,'Coke','none','','',false);
  if (select count(*) from private.drink2_push_jobs where recipient=ids[2] and kind='new-order')<>1 then raise exception 'New-order opt-out ignored'; end if;
  perform set_config('request.jwt.claim.sub',ids[1]::text,true);
  perform public.complete_drink_request(req);
  if (select count(*) from private.drink2_push_jobs where recipient=ids[3] and kind='drink-ready')<>1 then raise exception 'Delivery opt-out ignored'; end if;
  if private.drink2_notification_allowed(ids[4],'event-invite') or private.drink2_notification_allowed(ids[4],'event-ended')
    or private.drink2_notification_allowed(ids[4],'new-order') or private.drink2_notification_allowed(ids[4],'drink-ready') then raise exception 'Master opt-out ignored'; end if;
  update public.notification_preferences set bartender_invites=false where user_id=ids[2];
  if private.drink2_notification_allowed(ids[2],'event-invite') or private.drink2_notification_allowed(ids[2],'bartender-invite') then raise exception 'Existing invitation opt-out lost'; end if;
  if private.drink2_notification_allowed(ids[1],'friend-request') or private.drink2_notification_allowed(ids[1],'nudge')
    or private.drink2_notification_allowed(ids[1],'unknown') then raise exception 'Unknown notification kind allowed'; end if;
  if not private.drink2_notification_allowed(ids[1],'event-access') or not private.drink2_notification_allowed(ids[1],'event-update') or not private.drink2_notification_allowed(ids[1],'order-cancelled') then raise exception 'Important notification categories missing'; end if;

  -- Kicked members and the person ending the event receive no ended alert.
  select id into person from public.event_people where event_id=room and user_id=ids[5];
  perform public.kick_event_person(person);
  if not exists(select 1 from private.drink2_push_jobs where recipient=ids[5] and kind='event-access') then raise exception 'Important moderation notice did not generate push'; end if;
  update public.notification_preferences set event_ended=false where user_id=ids[3];
  update public.notification_preferences set push_enabled=true where user_id=ids[4];
  perform public.end_event(room);
  if (select count(*) from private.drink2_push_jobs where recipient=any(ids) and kind='event-ended')<>3 then raise exception 'Ended recipients or opt-out incorrect'; end if;
  if exists(select 1 from private.drink2_push_jobs where recipient in (ids[1],ids[3],ids[5]) and kind='event-ended') then raise exception 'Ended alert reached initiator, opted-out or removed member'; end if;
  if exists(select 1 from private.drink2_push_jobs where recipient=any(ids) and kind='event-ended' and payload->'data'->>'screen'<>'EventWrapped') then raise exception 'Ended alert does not open recap'; end if;
  select count(*) into count_before from private.drink2_push_jobs where recipient=any(ids);
  perform public.end_event(room);
  update public.events set title='QA_ROLLBACK_FOUR_NOTIFICATIONS_EDITED' where id=room;
  if (select count(*) from private.drink2_push_jobs where recipient=any(ids))<>count_before then raise exception 'Repeated end call or title edit duplicated push'; end if;

  -- Current preferences are checked again at dispatch, after enqueueing.
  update public.notification_preferences set event_ended=false where user_id=ids[2];
  update private.drink2_push_jobs set status='skipped' where recipient=any(ids) and kind<>'event-ended';
  perform private.dispatch_drink2_push();
  if not exists(select 1 from private.drink2_push_jobs where recipient=ids[2] and kind='event-ended' and status='skipped') then raise exception 'Late opt-out ignored'; end if;
  select http_request_id into http_id from private.drink2_push_jobs where recipient=ids[4] and kind='event-ended';
  select convert_from(q.body,'UTF8')::jsonb into body from net.http_request_queue q where q.id=http_id;
  if jsonb_array_length(body) is distinct from 2 or body->0->'data'->>'notificationKind' is distinct from 'event-ended' then raise exception 'Ended alerts not batched correctly'; end if;
end $qa$;
select 'PASS: all four triggers, correct recipients, self/QR suppression, invitations, acceptance, opt-outs, repeat-end deduplication, recap routing and bounded transport. Rolled back; no real alert sent.' as result;
rollback;
