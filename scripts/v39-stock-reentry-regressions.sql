begin;
do $qa$
declare host_id uuid:=gen_random_uuid(); guest_id uuid:=gen_random_uuid(); room uuid; request_key uuid; v_before numeric; token text; n int; joined uuid;
begin
insert into auth.users(id,email,raw_user_meta_data,is_anonymous) select id,id||'@example.invalid',jsonb_build_object('display_name','QA v39','handle','qa_'||left(replace(id::text,'-',''),15)),false from unnest(array[host_id,guest_id]) id;
perform set_config('request.jwt.claim.sub',host_id::text,true);perform set_config('request.jwt.claim.role','authenticated',true);
select id into room from public.create_event_atomic('QA_V39_STOCK','other',now(),null,'host','[]','Pacific/Auckland');
if (select visibility from public.events where id=room)<>'public' then raise exception 'Event default is not public';end if;
update public.events set guests_can_order_anything=true where id=room;
perform public.prepare_event_stock(room);
if not exists(select 1 from public.event_bar_items where event_id=room and kind='alcohol' and available) then raise exception 'Only ice is stocked';end if;
if not exists(select 1 from public.event_bar_items where event_id=room and item_key='v-blue' and name='V Blue' and available) then raise exception 'V Blue missing';end if;
update public.event_bar_items set quantity=2 where event_id=room and item_key='v-energy';
perform public.prepare_event_stock(room);
if (select quantity from public.event_bar_items where event_id=room and item_key='v-energy')<>2 then raise exception 'Prepare overwrote a count';end if;
update public.event_bar_items set guest_disabled=true,available=false where event_id=room and item_key='gin';
perform public.prepare_event_stock(room);
if (select available from public.event_bar_items where event_id=room and item_key='gin') then raise exception 'Prepared stock revived a disabled item';end if;
perform public.set_stock_automation(room,true,1);
select i.token into token from public.event_invites i where i.event_id=room and role='guest' and revoked_at is null;
perform set_config('request.jwt.claim.sub',guest_id::text,true);
for n in 1..3 loop
select event_id into joined from public.join_event_with_role(token,null,'guest');perform public.leave_event(room);
end loop;
select event_id into joined from public.join_event_with_role(token,null,'guest');
begin perform public.prepare_event_stock(room);raise exception 'Guest prepared stock';exception when raise_exception then if sqlerrm<>'Only the bar team can prepare stock' then raise;end if;end;
select request_id into request_key from public.create_drink_request(room,null,'V Blue','', 'V Blue','none','Serve: none ice | highball glass | 0:1','',false,'qa_blue_'||guest_id,'delivery','0:1',250);
perform set_config('request.jwt.claim.sub',host_id::text,true);perform public.complete_drink_request(request_key);
if (select quantity from public.event_bar_items where event_id=room and item_key='v-blue')<>9 then raise exception 'V Blue not independently deducted';end if;
if (select quantity from public.event_bar_items where event_id=room and item_key='v-energy')<>2 then raise exception 'Blue reduced Green';end if;
perform set_config('request.jwt.claim.sub',guest_id::text,true);
select request_id into request_key from public.create_drink_request(room,null,'V','', 'V','none','Serve: none ice | highball glass | 0:1','',false,'qa_green_'||guest_id,'delivery','0:1',250);
perform set_config('request.jwt.claim.sub',host_id::text,true);perform public.complete_drink_request(request_key);
if (select quantity from public.event_bar_items where event_id=room and item_key='v-energy')<>1 then raise exception 'Legacy V did not reduce Green';end if;
end $qa$;
select 'V39_STOCK_PUBLIC_V_REENTRY_OK' as result;
rollback;
