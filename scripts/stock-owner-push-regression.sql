begin;
do $qa$
declare owner_key uuid:=gen_random_uuid(); room uuid; job_id uuid; actual text;
begin
  insert into auth.users(id,email,raw_user_meta_data,is_anonymous)
    values(owner_key,owner_key||'@example.invalid',jsonb_build_object('display_name','QA stock owner','handle','qa_'||left(replace(owner_key::text,'-',''),15)),false);
  perform set_config('request.jwt.claim.sub',owner_key::text,true);
  perform set_config('request.jwt.claim.role','authenticated',true);
  select id into room from public.create_event_atomic('QA_ROLLBACK_OWNER_PUSH','other',now(),'private','host','[]','Pacific/Auckland');
  update public.event_people set role='guest' where event_id=room and user_id=owner_key;
  insert into public.device_push_tokens(user_id,expo_push_token,platform) values(owner_key,'ExpoPushToken[qa_v38_owner]','android');
  insert into public.event_bar_items(event_id,kind,item_key,name,quantity,available) values(room,'alcohol','gin','Gin',1,true)
    on conflict(event_id,kind,item_key) do update set quantity=1,available=true;
  update public.event_bar_items set quantity=0 where event_id=room and item_key='gin';
  select id into job_id from private.drink2_push_jobs where recipient=owner_key and kind='stock-empty' order by created_at desc limit 1;
  if job_id is null then raise exception 'Owner stock alert did not queue'; end if;
  if not exists(select 1 from public.get_service_notices() where kind='stock-empty') then raise exception 'Owner restock popup missing'; end if;
  perform private.dispatch_drink2_push();
  select status into actual from private.drink2_push_jobs where id=job_id;
  if actual<>'sending' then raise exception 'Owner stock phone alert was %',actual; end if;
end $qa$;
select 'STOCK_OWNER_PUSH_OK' as result;
rollback;
