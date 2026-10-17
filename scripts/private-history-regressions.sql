begin;
do $qa$
declare host_id uuid:=gen_random_uuid(); guest_id uuid:=gen_random_uuid(); stranger_id uuid:=gen_random_uuid(); private_room uuid; public_room uuid; owned_room uuid;
begin
  insert into auth.users(id,email,raw_user_meta_data,is_anonymous) values
  (host_id,host_id||'@example.invalid',jsonb_build_object('display_name','QA history host','handle','qa_'||left(replace(host_id::text,'-',''),15)),false),
  (guest_id,guest_id||'@example.invalid',jsonb_build_object('display_name','QA history guest','handle','qa_'||left(replace(guest_id::text,'-',''),15)),false),
  (stranger_id,stranger_id||'@example.invalid',jsonb_build_object('display_name','QA history viewer','handle','qa_'||left(replace(stranger_id::text,'-',''),15)),false);
  perform set_config('request.jwt.claim.sub',host_id::text,true);
  perform set_config('request.jwt.claim.role','authenticated',true);
  select id into private_room from public.create_event_atomic('QA_ROLLBACK_SECRET_HISTORY','other',now(),'private','host','[]');
  select id into public_room from public.create_event_atomic('QA_ROLLBACK_PUBLIC_HISTORY','other',now(),'public','host','[]');
  insert into public.event_people(event_id,user_id,name,role,added_by) values(private_room,guest_id,'Guest','guest',host_id),(public_room,guest_id,'Guest','guest',host_id);
  perform set_config('request.jwt.claim.sub',guest_id::text,true);
  select id into owned_room from public.create_event_atomic('QA_ROLLBACK_OWN_SECRET_HISTORY','other',now(),'private','host','[]');
  perform set_config('qa.history.guest',guest_id::text,true);
  perform set_config('qa.history.viewer',stranger_id::text,true);
end;
$qa$;
set local role authenticated;
do $qa$
declare target uuid:=current_setting('qa.history.guest')::uuid; viewer uuid:=current_setting('qa.history.viewer')::uuid; n integer; metrics record;
begin
  perform set_config('request.jwt.claim.sub',viewer::text,true);
  select count(*) into n from public.get_public_profile_activity(target,'events');
  if n<>3 then raise exception 'Attended private/public events missing: %',n; end if;
  select count(*) into n from public.get_public_profile_activity(target,'events') where title='Private event' and item_id is null and occurred_at is null;
  if n<>2 then raise exception 'Private event identity leaked or rows hidden'; end if;
  if not exists(select 1 from public.get_public_profile_activity(target,'events') where title='QA_ROLLBACK_PUBLIC_HISTORY' and item_id is not null) then raise exception 'Public history hidden'; end if;
  select * into metrics from public.get_public_profile_stats(target);
  if metrics.events<>3 then raise exception 'Stats do not match attended history'; end if;
  select count(*) into n from public.profile_events(target) where visibility='private' and title='Private event' and event_id is null and starts_at is null;
  if n<>2 then raise exception 'Legacy profile history privacy incorrect'; end if;
  perform set_config('request.jwt.claim.sub',target::text,true);
  select count(*) into n from public.get_public_profile_activity(target,'events') where item_id is not null and occurred_at is not null and title<>'Private event';
  if n<>3 then raise exception 'Own private event names were hidden'; end if;
  perform set_config('request.jwt.claim.sub','',true);
  if exists(select 1 from public.get_public_profile_activity(target,'events')) then raise exception 'Signed-out activity leaked'; end if;
end;
$qa$;
select 'PASS: authenticated attendee history, private placeholders without IDs/dates, own real names, matching counts, signed-out denial. All fixtures rolled back.' as result;
rollback;
