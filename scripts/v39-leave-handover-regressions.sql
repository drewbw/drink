begin;
do $qa$
declare owner_key uuid:=gen_random_uuid(); guest_key uuid:=gen_random_uuid(); room uuid; ticket uuid;
begin
insert into auth.users(id,email,raw_user_meta_data,is_anonymous) select id,id||'@example.invalid',jsonb_build_object('display_name','QA leave','handle','qa_'||left(replace(id::text,'-',''),15)),false from unnest(array[owner_key,guest_key]) id;
perform set_config('request.jwt.claim.sub',owner_key::text,true);perform set_config('request.jwt.claim.role','authenticated',true);
select id into room from public.create_event_atomic('QA_V39_HANDOVER','other',now(),'public','host','[]','Pacific/Auckland');
insert into public.event_people(event_id,user_id,name,role,added_by) values(room,guest_key,'Guest','guest',owner_key);
update public.events set guests_can_order_anything=true where id=room;
perform set_config('request.jwt.claim.sub',guest_key::text,true);
select request_id into ticket from public.create_drink_request(room,null,'Coke',null,'Coke','none','','',false,'qa_handover_'||guest_key,'delivery','0:1',250);
perform set_config('request.jwt.claim.sub',owner_key::text,true);
perform public.leave_event(room);
if (select owner_id from public.events where id=room)<>guest_key then raise exception 'Owner was stranded';end if;
if (select role from public.event_people where event_id=room and user_id=guest_key)<>'host' then raise exception 'Successor has no manager access';end if;
if (select assigned_bartender_id from public.drink_requests where id=ticket) is not null then raise exception 'Ticket still assigned to departed bartender';end if;
perform set_config('request.jwt.claim.sub',guest_key::text,true);perform public.complete_drink_request(ticket);perform public.leave_event(room);
if (select status from public.events where id=room)<>'completed' then raise exception 'Last owner did not close event';end if;
end $qa$;
select 'EVENT_HANDOVER_AND_LEAVE_OK' as result;
rollback;
