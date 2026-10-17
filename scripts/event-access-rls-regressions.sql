-- Exercise the actual authenticated role, rather than a superuser bypass of RLS.
-- All fixtures, notices, requests, and queued work are rolled back.
begin;
do $fixture$
declare host_id uuid:=gen_random_uuid(); guest_id uuid:=gen_random_uuid(); outsider_id uuid:=gen_random_uuid(); room uuid; person uuid;
begin
  insert into auth.users(id,email,raw_user_meta_data,is_anonymous) values
    (host_id,host_id||'@example.invalid',jsonb_build_object('display_name','QA RLS host','handle','qa_'||left(replace(host_id::text,'-',''),15)),false),
    (guest_id,guest_id||'@example.invalid',jsonb_build_object('display_name','QA RLS guest','handle','qa_'||left(replace(guest_id::text,'-',''),15)),false),
    (outsider_id,outsider_id||'@example.invalid',jsonb_build_object('display_name','QA RLS outsider','handle','qa_'||left(replace(outsider_id::text,'-',''),15)),false);
  perform set_config('request.jwt.claim.sub',host_id::text,true);
  perform set_config('request.jwt.claim.role','authenticated',true);
  insert into public.events(owner_id,title,event_type,starts_at,status,visibility,guests_can_order_anything)
    values(host_id,'QA_ROLLBACK_RLS','other',now(),'live','private',true) returning id into room;
  insert into public.event_people(event_id,user_id,name,role,added_by) values
    (room,host_id,'QA RLS host','host',host_id),(room,guest_id,'QA RLS guest','guest',host_id);
  select id into person from public.event_people where event_id=room and user_id=guest_id;
  perform public.kick_event_person(person);
  perform set_config('request.jwt.claim.sub',guest_id::text,true);
  perform public.request_event_reentry(room);
  perform set_config('qa.rls.host',host_id::text,true);
  perform set_config('qa.rls.guest',guest_id::text,true);
  perform set_config('qa.rls.outsider',outsider_id::text,true);
  perform set_config('qa.rls.room',room::text,true);
end $fixture$;
set local role authenticated;
do $outsider$
declare denied boolean:=false;
begin
  perform set_config('request.jwt.claim.sub',current_setting('qa.rls.outsider'),true);
  if exists(select 1 from public.event_access_notices where event_id=current_setting('qa.rls.room')::uuid)
    or exists(select 1 from public.event_access_requests where event_id=current_setting('qa.rls.room')::uuid)
    or exists(select 1 from public.event_member_restrictions where event_id=current_setting('qa.rls.room')::uuid)
    then raise exception 'Outsider read private event moderation data'; end if;
  begin
    insert into public.event_access_notices(event_id,user_id,event_title,kind,message)
      values(current_setting('qa.rls.room')::uuid,current_setting('qa.rls.guest')::uuid,'QA','kicked','Forged');
  exception when insufficient_privilege then denied:=true;
  end;
  if not denied then raise exception 'Direct moderation write was allowed'; end if;
end $outsider$;
do $guest$
begin
  perform set_config('request.jwt.claim.sub',current_setting('qa.rls.guest'),true);
  if not exists(select 1 from public.event_access_notices where event_id=current_setting('qa.rls.room')::uuid)
    or not exists(select 1 from public.event_access_requests where event_id=current_setting('qa.rls.room')::uuid)
    or not exists(select 1 from public.event_member_restrictions where event_id=current_setting('qa.rls.room')::uuid)
    then raise exception 'Guest could not read their own notice, restriction, or request'; end if;
end $guest$;
do $manager$
begin
  perform set_config('request.jwt.claim.sub',current_setting('qa.rls.host'),true);
  if not exists(select 1 from public.event_access_requests where event_id=current_setting('qa.rls.room')::uuid)
    then raise exception 'Manager could not read join request'; end if;
  if exists(select 1 from public.event_access_notices where event_id=current_setting('qa.rls.room')::uuid)
    then raise exception 'Manager read a notice belonging to another user'; end if;
end $manager$;
reset role;
select 'PASS: outsider isolation, direct-write denial, guest self-access, manager request access, notice ownership. All fixtures rolled back.' as result;
rollback;
