begin;
do $qa$
declare host_id uuid:=gen_random_uuid(); guest_id uuid:=gen_random_uuid(); outsider uuid:=gen_random_uuid(); guests uuid[]; room uuid;
begin
  select array_agg(gen_random_uuid()) into guests from generate_series(1,30);
  insert into auth.users(id,email,raw_user_meta_data,is_anonymous)
  select id,id||'@example.invalid',jsonb_build_object('display_name','QA round','handle','qa_'||left(replace(id::text,'-',''),15)),false from unnest(guests||array[host_id,guest_id,outsider]) id;
  perform set_config('request.jwt.claim.sub',host_id::text,true); perform set_config('request.jwt.claim.role','authenticated',true);
  select id into room from public.create_event_atomic('QA_ROUNDS_ROLLBACK','other',now(),'private','host','[]','Pacific/Auckland');
  insert into public.event_people(event_id,user_id,name,role,added_by) select room,id,'Guest','guest',host_id from unnest(guests||array[guest_id]) id;
  update public.events set guests_can_order_anything=true where id=room;
  perform public.prepare_event_stock(room);
  insert into public.device_push_tokens(user_id,expo_push_token,platform) values(host_id,'ExpoPushToken[qa_round_host]','android'),(guest_id,'ExpoPushToken[qa_round_guest]','android');
  perform set_config('drink2.qa_round_fixture',jsonb_build_object('host',host_id,'guest',guest_id,'outsider',outsider,'room',room,'guests',to_jsonb(guests))::text,true);
end $qa$;

set local role authenticated;
do $qa$
declare fixture jsonb:=current_setting('drink2.qa_round_fixture')::jsonb; host_id uuid:=(fixture->>'host')::uuid; guest_id uuid:=(fixture->>'guest')::uuid;
  outsider uuid:=(fixture->>'outsider')::uuid; room uuid:=(fixture->>'room')::uuid; round_id uuid; req uuid; again uuid; preset uuid; person uuid; n int:=0;
  payload jsonb:='[{"kind":"alcohol","item_key":"gin","name":"Gin","custom":false,"quantity":3},{"kind":"mixer","item_key":"coke","name":"Coke","quantity":4},{"kind":"water","item_key":"ice","name":"Ice","quantity":2}]';
begin
  perform set_config('request.jwt.claim.sub',host_id::text,true);
  insert into public.bar_stock_presets(name,items) values('QA house bar',payload) returning id into preset;
  perform public.set_stock_automation(room,true,1);
  perform public.apply_bar_stock_preset(room,payload);
  if not (select auto_quantity from public.event_stock_settings where event_id=room) then raise exception 'Preset changed auto tracking'; end if;
  if (select quantity from public.event_bar_items where event_id=room and item_key='gin')<>3 then raise exception 'Preset lost bottle counts'; end if;
  if (select quantity from public.event_bar_items where event_id=room and item_key='coke')<>4 then raise exception 'Preset lost mixer counts'; end if;
  begin perform public.apply_bar_stock_preset(room,payload||'[{}]'); raise exception 'Invalid preset accepted'; exception when raise_exception then if sqlerrm='Invalid preset accepted' then raise; end if; end;
  if (select quantity from public.event_bar_items where event_id=room and item_key='gin')<>3 then raise exception 'Invalid preset partially applied'; end if;
  perform set_config('request.jwt.claim.sub',guest_id::text,true);
  if exists(select 1 from public.bar_stock_presets where id=preset) then raise exception 'Another user read a personal preset'; end if;
  begin insert into public.bar_stock_presets(user_id,name,items) values(host_id,'Stolen preset',payload); raise exception 'Preset impersonation allowed'; exception when insufficient_privilege then null; end;
  begin perform public.apply_bar_stock_preset(room,payload); raise exception 'Guest restocked the bar'; exception when raise_exception then if sqlerrm<>'Only the bar team can apply stock presets' then raise; end if; end;
  begin perform public.start_bartender_round(room,10,'qa_guest_round'); raise exception 'Guest started round'; exception when raise_exception then if sqlerrm<>'Only the bar team can start a round' then raise; end if; end;
  perform set_config('request.jwt.claim.sub',host_id::text,true);
  round_id:=public.start_bartender_round(room,10,'qa_round_retry');
  if public.start_bartender_round(room,10,'qa_round_retry')<>round_id then raise exception 'Round retry duplicated'; end if;
  begin perform public.start_bartender_round(room,20,'qa_round_duplicate'); raise exception 'Overlapping rounds accepted'; exception when raise_exception then if sqlerrm<>'There is already a round open' then raise; end if; end;
  perform set_config('request.jwt.claim.sub',guest_id::text,true);
  if not exists(select 1 from public.get_service_notices() where kind='bartender-round' and data->>'roundId'=round_id::text) then raise exception 'Round invitation missing'; end if;
  select request_id into req from public.request_bartender_round_drink(round_id,room,null,'Gin & Coke','Gin','Coke','standard','','',false,'qa_round_order','pickup','1:4',250);
  select request_id into again from public.request_bartender_round_drink(round_id,room,null,'Gin & Coke','Gin','Coke','standard','','',false,'qa_round_order','pickup','1:4',250);
  if again<>req then raise exception 'Order retry duplicated'; end if;
  select request_id into again from public.request_bartender_round_drink(round_id,room,null,'Gin & Coke','Gin','Coke','standard','','',false,'qa_round_another_key','pickup','1:4',250);
  if again<>req then raise exception 'One-person limit bypassed'; end if;
  if exists(select 1 from public.get_service_notices() where kind='bartender-round') then raise exception 'Claimed round still shows invitation'; end if;
  for person in select value::text::uuid from jsonb_array_elements_text(fixture->'guests') loop
    perform set_config('request.jwt.claim.sub',person::text,true);
    n:=n+1;
    if n<=9 then
      perform public.request_bartender_round_drink(round_id,room,null,'Gin & Coke','Gin','Coke','standard','','',false,'qa_round_person_'||n,'delivery','1:4',250);
    else
      begin perform public.request_bartender_round_drink(round_id,room,null,'Gin & Coke','Gin','Coke','standard','','',false,'qa_round_full_'||n,'delivery','1:4',250); raise exception 'Round exceeded cap'; exception when raise_exception then if sqlerrm<>'This round has finished' then raise; end if; end;
    end if;
  end loop;
  if (select ordered_drinks from public.bartender_rounds where id=round_id)<>10 then raise exception 'Wrong round count'; end if;
  perform set_config('request.jwt.claim.sub',outsider::text,true);
  if exists(select 1 from public.bartender_rounds where id=round_id) then raise exception 'Outsider read round'; end if;
  begin perform public.request_bartender_round_drink(round_id,room,null,'Gin','Gin','','standard','','',false,'qa_outsider_order','delivery','1:0',250); raise exception 'Outsider ordered'; exception when raise_exception then if sqlerrm<>'Join this active event to order' then raise; end if; end;
  perform set_config('request.jwt.claim.sub',host_id::text,true);
  round_id:=public.start_bartender_round(room,20,'qa_round_close');
  perform public.close_bartender_round(round_id);
  perform set_config('request.jwt.claim.sub',guest_id::text,true);
  begin perform public.request_bartender_round_drink(round_id,room,null,'Gin','Gin','','standard','','',false,'qa_closed_order','delivery','1:0',250); raise exception 'Closed round accepted order'; exception when raise_exception then if sqlerrm<>'This round has finished' then raise; end if; end;
end $qa$;
reset role;
do $qa$
declare fixture jsonb:=current_setting('drink2.qa_round_fixture')::jsonb; room uuid:=(fixture->>'room')::uuid;
begin
  if (select count(*) from public.activity_notifications where kind='bartender-round' and data->>'eventId'=room::text)<>64 then raise exception 'Round fanout duplicated or missed members'; end if;
  if not exists(select 1 from private.drink2_push_jobs where kind='bartender-round' and payload->>'categoryId'='bartender-round' and payload->'data'->>'eventId'=room::text) then raise exception 'Round push category missing'; end if;
  if has_function_privilege('anon','public.start_bartender_round(uuid,integer,text)','execute') then raise exception 'Anonymous role can start round'; end if;
end $qa$;
select jsonb_build_object('result','STOCK_PRESETS_ROUNDS_OK','members',32,'accepted_orders',10,'rejected_over_cap',21,'cleanup','transaction rollback') result;
rollback;
