-- Every identity, order, photo and notification fixture rolls back. No real notification is sent.
begin;
do $qa$
declare h uuid:=gen_random_uuid(); g uuid:=gen_random_uuid(); a uuid:=gen_random_uuid(); x uuid:=gen_random_uuid(); room uuid; token text; link text; link2 text; req uuid; req2 uuid; req3 uuid; n integer; blocked boolean; original_count integer; initial_name text;
begin
  insert into auth.users(id,email,raw_user_meta_data,is_anonymous) values
    (h,h||'@example.invalid',jsonb_build_object('display_name','QA Host','handle','qa_'||left(replace(h::text,'-',''),15)),false),
    (g,g||'@example.invalid',jsonb_build_object('display_name','QA Member','handle','qa_'||left(replace(g::text,'-',''),15)),false),
    (x,x||'@example.invalid',jsonb_build_object('display_name','QA Outsider','handle','qa_'||left(replace(x::text,'-',''),15)),false),
    (a,null,jsonb_build_object('display_name','QA Guest'),true);
  insert into public.device_push_tokens(user_id,expo_push_token,platform) values (h,'ExpoPushToken[qa_flow_host]','android'),(g,'ExpoPushToken[qa_flow_guest]','android');
  perform set_config('request.jwt.claim.role','authenticated',true);
  perform set_config('request.jwt.claim.sub',h::text,true);
  insert into public.events(owner_id,title,event_type,starts_at,status,visibility,guests_can_order_anything) values(h,'QA_ROLLBACK_CORRECT_FLOW','other',now(),'live','private',true) returning id into room;
  insert into public.event_people(event_id,user_id,name,role,added_by) values(room,h,'QA Host','host',h),(room,g,'QA Member','guest',h);
  select i.token into token from public.event_invites i where i.event_id=room and i.role='guest';
  perform set_config('request.jwt.claim.sub',g::text,true);
  for n in 1..20 loop perform public.join_event_with_role(token,null,'guest'); end loop;
  if (select count(*) from public.event_people where event_id=room and user_id=g)<>1 then raise exception 'Repeat invite duplicated the existing member'; end if;
  select request_id into req3 from public.create_drink_request(room,null,'Gin & tonic','Bourbon','Coke','strong','','',false,'qa-explicit-recipe-stable','pickup','1:2',250);
  if not exists(select 1 from public.drink_requests where id=req3 and alcohol='Bourbon' and mixer='Coke' and strength='strong') then raise exception 'Catalog name collision overwrote explicit recipe'; end if;
  perform public.cancel_drink_request(req3);
  select request_id into req3 from public.create_drink_request(room,null,'Bourbon, on the rocks','Bourbon',null,'standard','','',false,'qa-rocks-without-mixer','pickup','1:0',250);
  if not exists(select 1 from public.drink_requests where id=req3 and alcohol='Bourbon' and mixer is null) then raise exception 'On-the-rocks order invented a mixer'; end if;
  perform public.cancel_drink_request(req3);
  -- Multiple drinks while one is in progress, and every retry must resolve to the same ticket.
  for n in 1..100 loop
    select request_id into req from public.create_drink_request(room,null,'Bourbon and Coke','Bourbon','Coke','standard','','',false,'qa-flow-'||n||'-stable','pickup','1:4',250);
    select request_id into req2 from public.create_drink_request(room,null,'Bourbon and Coke','Bourbon','Coke','standard','','',false,'qa-flow-'||n||'-stable','pickup','1:4',250);
    if req<>req2 then raise exception 'Retry duplicated order %',n; end if;
  end loop;
  if (select count(*) from public.drink_requests where event_id=room and status='assigned')<>100 then raise exception 'Multiple concurrent orders lost or duplicated'; end if;
  perform set_config('request.jwt.claim.sub',h::text,true);
  perform public.complete_drink_request(req);
  select id into req2 from public.drink_requests where event_id=room and id<>req and status='assigned' limit 1;
  perform public.complete_drink_request(req2);
  update public.drink_requests set completed_at=now()-interval '1 day' where id in (req,req2);
  perform set_config('request.jwt.claim.sub',g::text,true);
  if (select count(*) from public.get_uncollected_pickups(room))<>2 then raise exception 'Old or multiple ready pickups disappeared'; end if;
  perform set_config('request.jwt.claim.sub',x::text,true);
  blocked:=false; begin perform public.mark_drink_picked_up(req); exception when others then blocked:=true; end;
  if not blocked then raise exception 'Outsider collected another person order'; end if;
  if exists(select 1 from public.get_uncollected_pickups(room)) then raise exception 'Outsider read pickups'; end if;
  perform set_config('request.jwt.claim.sub',g::text,true);
  perform public.mark_drink_picked_up(req); perform public.mark_drink_picked_up(req);
  if (select count(*) from public.get_uncollected_pickups(room))<>1 then raise exception 'Pickup did not clear persistently or was not idempotent'; end if;
  perform set_config('request.jwt.claim.sub',h::text,true);
  blocked:=false; begin perform public.reopen_drink_request(req); exception when others then blocked:=true; end;
  if not blocked then raise exception 'Collected drink was reopened'; end if;
  select request_id into req3 from public.create_drink_request(room,null,'Coke',null,'Coke','none','','QA Member',true,'qa-named-member-stable','delivery','0:1',250);
  if (select requester_id from public.drink_requests where id=req3) is distinct from g then raise exception 'Named existing member became a duplicate walk-up'; end if;
  if (select count(*) from public.search_event_order_people(room,'QA Member'))<>1 then raise exception 'Staff member picker failed'; end if;
  update public.events set title='QA_ROLLBACK_CORRECT_FLOW_UPDATED' where id=room;
  if not exists(select 1 from private.drink2_push_jobs where recipient=g and kind='event-update') then raise exception 'Attendee event update missing'; end if;
  perform set_config('request.jwt.claim.sub',g::text,true);
  if exists(select 1 from public.search_event_order_people(room,'QA')) then raise exception 'Guest accessed staff member picker'; end if;
  perform public.cancel_drink_request(req3);
  if not exists(select 1 from private.drink2_push_jobs where recipient=h and kind='order-cancelled') then raise exception 'Bar team cancellation alert missing'; end if;
  perform set_config('request.jwt.claim.sub',a::text,true);
  perform public.join_event_with_role(token,null,'guest');
  link:=public.begin_guest_account_link(); link2:=public.begin_guest_account_link();
  select request_id into req3 from public.create_drink_request(room,null,'Coke',null,'Coke','none','','',false,'qa-anon-member-stable','pickup','0:1',250);
  perform set_config('request.jwt.claim.sub',g::text,true);
  perform public.finish_guest_account_link(link); perform public.finish_guest_account_link(link);
  if (select count(*) from public.event_people where event_id=room and user_id in (a,g))<>1 then raise exception 'Account merge left duplicate memberships'; end if;
  if (select requester_id from public.drink_requests where id=req3) is distinct from g then raise exception 'Account merge lost pending order'; end if;
  perform set_config('request.jwt.claim.sub',x::text,true);
  blocked:=false; begin perform public.finish_guest_account_link(link2); exception when others then blocked:=true; end;
  if not blocked then raise exception 'Another account replayed a consumed guest claim'; end if;
  perform set_config('request.jwt.claim.sub',a::text,true);
  blocked:=false; begin perform public.join_event_with_role(token,null,'guest'); exception when others then blocked:=true; end;
  if not blocked then raise exception 'Merged anonymous session rejoined and recreated a duplicate'; end if;
  perform set_config('request.jwt.claim.sub',h::text,true);
  update public.events set status='cancelled' where id=room;
  update public.events set status='cancelled' where id=room;
  if (select count(*) from private.drink2_push_jobs where recipient=g and payload->>'title'='Event cancelled')<>1 then raise exception 'Event cancellation alert missing or duplicated'; end if;
  perform set_config('drink2.qa_flow_member',g::text,true); perform set_config('drink2.qa_flow_room',room::text,true);
end $qa$;
set local role authenticated;
select set_config('request.jwt.claim.sub',current_setting('drink2.qa_flow_member'),true);
do $$ begin
  if (select count(*) from public.get_uncollected_pickups(current_setting('drink2.qa_flow_room')::uuid))<>1 then raise exception 'Real authenticated role cannot retrieve pickups'; end if;
end $$;
reset role;
select 'PASS: repeat invitations; 100 distinct orders plus 100 retries; multiple old pickups; persistent/idempotent/isolated pickup; blocked undo after collection; named member attribution; staff search isolation; important updates/cancellation; guest merge and retries; blocked cross-account replay and anonymous rejoin. All fixtures rolled back.' as result;
rollback;
