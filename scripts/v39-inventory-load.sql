begin;
do $qa$
declare owner_key uuid:=gen_random_uuid(); guests uuid[]; room uuid; person uuid; ticket uuid; n int; again int; started timestamptz:=clock_timestamp(); measured jsonb;
begin
select array_agg(gen_random_uuid()) into guests from generate_series(1,200);
insert into auth.users(id,email,raw_user_meta_data,is_anonymous) select id,id||'@example.invalid',jsonb_build_object('display_name','QA load','handle','qa_'||left(replace(id::text,'-',''),15)),false from unnest(array_append(guests,owner_key)) id;
perform set_config('request.jwt.claim.sub',owner_key::text,true);perform set_config('request.jwt.claim.role','authenticated',true);
select id into room from public.create_event_atomic('QA_V39_LOAD','other',now(),'public','host','[]','Pacific/Auckland');
insert into public.event_people(event_id,user_id,name,role,added_by) select room,id,'Guest '||ordinality,'guest',owner_key from unnest(guests) with ordinality as people(id,ordinality);
update public.events set guests_can_order_anything=true where id=room;
perform public.prepare_event_stock(room);
update public.event_bar_items set quantity=999 where event_id=room and item_key in ('gin','coke','ice');
perform public.set_stock_automation(room,true,1);
foreach person in array guests loop
for n in 1..2 loop
perform set_config('request.jwt.claim.sub',person::text,true);
select request_id into ticket from public.create_drink_request(room,null,'Gin Coke','Gin','Coke','standard','Serve: regular ice | rocks glass | 1:4','',false,'qa_load_'||person||'_'||n,'delivery','1:4',250);
perform set_config('request.jwt.claim.sub',owner_key::text,true);perform public.complete_drink_request(ticket);perform public.complete_drink_request(ticket);
end loop;
end loop;
if (select count(*) from private.drink_stock_ledger l join public.drink_requests d on d.id=l.request_id where d.event_id=room)<>1200 then raise exception 'Load produced duplicate or missing ledger rows';end if;
if (select quantity from public.event_bar_items where event_id=room and item_key='gin')<>970.44 or (select quantity from public.event_bar_items where event_id=room and item_key='coke')<>919 or (select quantity from public.event_bar_items where event_id=room and item_key='ice')<>969 then raise exception 'Load produced incorrect stock totals';end if;
measured:=jsonb_build_object('result','V39_INVENTORY_LOAD_OK','guests',200,'orders',400,'completionCalls',800,'ledgerRows',1200,'seconds',extract(epoch from clock_timestamp()-started));
perform set_config('drink2.qa_v39_load',measured::text,true);
end $qa$;
select current_setting('drink2.qa_v39_load')::jsonb as result;
rollback;
