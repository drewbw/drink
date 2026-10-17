begin;
do $qa$
declare host_id uuid:=gen_random_uuid(); guest_id uuid:=gen_random_uuid(); stranger uuid:=gen_random_uuid(); room uuid; req uuid; repeat_req uuid; ticket uuid; metrics record; clock record;
begin
  insert into auth.users(id,email,raw_user_meta_data,is_anonymous) values
    (host_id,host_id||'@example.invalid',jsonb_build_object('display_name','QA stats host','handle','qa_'||left(replace(host_id::text,'-',''),15)),false),
    (guest_id,guest_id||'@example.invalid',jsonb_build_object('display_name','QA stats guest','handle','qa_'||left(replace(guest_id::text,'-',''),15)),false),
    (stranger,stranger||'@example.invalid',jsonb_build_object('display_name','QA stats outsider','handle','qa_'||left(replace(stranger::text,'-',''),15)),false);
  perform set_config('request.jwt.claim.sub',host_id::text,true);
  perform set_config('request.jwt.claim.role','authenticated',true);
  select id into room from public.create_event_atomic('QA_ROLLBACK_STATS_PICKUP','other',now(),'private','host','[]','America/New_York');
  update public.events set guests_can_order_anything=true where id=room;
  insert into public.event_bar_items(event_id,kind,item_key,name,available,custom,position) values(room,'mixer','qa-house-mix','House mix',true,true,999);
  insert into public.event_people(event_id,user_id,name,role,added_by) values(room,guest_id,'QA Guest','guest',host_id);
  insert into public.device_push_tokens(user_id,expo_push_token,platform) values(guest_id,'ExpoPushToken[qa_stats_pickup]','android');
  select * into clock from public.get_event_clock(room);
  if clock.time_zone is distinct from 'America/New_York' or extract(hour from clock.celebration_at at time zone clock.time_zone)<>0
    or extract(day from clock.celebration_at at time zone clock.time_zone)<>1 or extract(month from clock.celebration_at at time zone clock.time_zone)<>1 then raise exception 'Shared event midnight incorrect'; end if;
  begin update public.events set time_zone='Mars/Invalid' where id=room; raise exception 'Invalid timezone accepted'; exception when raise_exception then if sqlerrm<>'Choose a valid event timezone' then raise; end if; end;
  select * into metrics from public.get_event_fun_stats(room);
  if metrics.total_served<>0 or metrics.sugar_grams is distinct from 0::numeric then raise exception 'Empty event estimates incorrect'; end if;
  perform set_config('request.jwt.claim.sub',guest_id::text,true);
  select request_id into req from public.create_drink_request(room,null,'Bourbon Coke','Bourbon','Coke','standard','','',false,'qa_pickup_'||guest_id,'pickup','1:4',250);
  select request_id into repeat_req from public.create_drink_request(room,null,'Bourbon Coke','Bourbon','Coke','standard','','',false,'qa_pickup_'||guest_id,'pickup','1:4',250);
  if repeat_req<>req or (select count(*) from public.drink_requests where event_id=room)<>1 then raise exception 'Pickup retry duplicated order'; end if;
  if not exists(select 1 from public.get_event_drink_requests(room) where request_id=req and fulfilment_mode='pickup' and serve_ratio='1:4') then raise exception 'Pickup/ratio missing from queue API'; end if;
  select * into metrics from public.get_event_fun_stats(room);
  if metrics.total_served<>0 then raise exception 'Unserved order counted'; end if;
  perform set_config('request.jwt.claim.sub',host_id::text,true);
  perform public.complete_drink_request(req);
  perform public.complete_drink_request(req);
  if not exists(select 1 from private.drink2_push_jobs where recipient=guest_id and payload->>'title'='Ready for collection' and payload->'data'->>'fulfilmentMode'='pickup') then raise exception 'Pickup collection notification missing'; end if;
  select * into metrics from public.get_event_fun_stats(room);
  if metrics.total_served<>1 or metrics.sugar_grams<>21.2 or metrics.volume_ml<>250 or metrics.cup_stack_metres<>0.09 then raise exception 'Pickup recipe/ratio estimate incorrect: %',row_to_json(metrics); end if;
  perform public.reopen_drink_request(req);
  perform private.dispatch_drink2_push();
  if not exists(select 1 from private.drink2_push_jobs where recipient=guest_id and kind='drink-ready' and status='skipped') then raise exception 'Undone ready alert was not suppressed'; end if;
  select * into metrics from public.get_event_fun_stats(room);
  if metrics.total_served<>0 or metrics.sugar_grams is distinct from 0::numeric then raise exception 'Undo did not subtract estimates'; end if;
  perform public.complete_drink_request(req);
  if (select count(*) from private.drink2_push_jobs where recipient=guest_id and kind='drink-ready' and status='pending')<>1 then raise exception 'Re-readiness after undo lost the alert'; end if;

  perform set_config('request.jwt.claim.sub',guest_id::text,true);
  select request_id into ticket from public.create_drink_request(room,null,'Bourbon Diet','Bourbon','Diet coke','standard','','',false,null,null,'1:4',250);
  perform set_config('request.jwt.claim.sub',host_id::text,true); perform public.complete_drink_request(ticket);
  if not exists(select 1 from private.drink2_push_jobs where payload->'data'->>'requestId'=ticket::text and payload->>'title'='Your drink was delivered') then raise exception 'Optional mode did not retain delivery behavior'; end if;
  perform set_config('request.jwt.claim.sub',guest_id::text,true);
  select request_id into ticket from public.create_drink_request(room,null,'Strong Coke','Bourbon','Coke','strong','','',false,null,'delivery','1:1',250);
  perform set_config('request.jwt.claim.sub',host_id::text,true); perform public.complete_drink_request(ticket);
  perform set_config('request.jwt.claim.sub',guest_id::text,true);
  select request_id into ticket from public.create_drink_request(room,null,'House mix','Bourbon','House mix','standard','','',false,null,null,'1:4',250);
  perform set_config('request.jwt.claim.sub',host_id::text,true); perform public.complete_drink_request(ticket);
  select * into metrics from public.get_event_fun_stats(room);
  if metrics.total_served<>4 or metrics.sugar_grams<>34.45 or metrics.sugar_unknown<>1 or metrics.volume_ml<>1000 or metrics.cup_stack_metres<>0.36
    or abs(metrics.bathtub_count-1000.0/150000)>0.0000001 then raise exception 'Aggregate ratios, unknowns or volume incorrect: %',row_to_json(metrics); end if;
  perform set_config('request.jwt.claim.sub',stranger::text,true);
  begin perform public.get_event_fun_stats(room); raise exception 'Outsider read private event stats'; exception when raise_exception then if sqlerrm<>'Event access required' then raise; end if; end;
  if exists(select 1 from public.get_event_clock(room)) then raise exception 'Outsider read event clock'; end if;
  perform set_config('drink2.qa_stats_room',room::text,true);
  perform set_config('drink2.qa_stats_guest',guest_id::text,true);
end $qa$;
set local role authenticated;
select set_config('request.jwt.claim.sub',current_setting('drink2.qa_stats_guest'),true);
do $$ begin
  if not exists(select 1 from public.get_event_fun_stats(current_setting('drink2.qa_stats_room')::uuid) where total_served=4) then raise exception 'Authenticated guest cannot read stats'; end if;
  if not exists(select 1 from public.get_event_clock(current_setting('drink2.qa_stats_room')::uuid)) then raise exception 'Authenticated guest cannot read shared clock'; end if;
end $$;
reset role;
select 'PASS: pickup/default delivery, native push wording, retry/undo/re-readiness, exact ratio estimates, sugar-free/unknown coverage, shared timezone midnight and authenticated isolation. Rolled back; no real alert sent.' as result;
rollback;
