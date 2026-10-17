begin;
do $qa$
declare h uuid:=gen_random_uuid(); g uuid:=gen_random_uuid(); a uuid:=gen_random_uuid(); x uuid:=gen_random_uuid(); google_id uuid:=gen_random_uuid(); room uuid; own_photo uuid; other_photo uuid; linked_photo uuid; link text; path text;
begin
 insert into auth.users(id,email,raw_user_meta_data,is_anonymous) values
 (h,h||'@example.invalid',jsonb_build_object('display_name','QA photo host','handle','qa_'||left(replace(h::text,'-',''),15)),false),
 (g,g||'@example.invalid',jsonb_build_object('display_name','QA photo guest','handle','qa_'||left(replace(g::text,'-',''),15)),false),
 (x,x||'@example.invalid',jsonb_build_object('display_name','QA other guest','handle','qa_'||left(replace(x::text,'-',''),15)),false),
 (a,null,jsonb_build_object('display_name','QA photo anonymous'),true);
 insert into auth.users(id,email,raw_user_meta_data,raw_app_meta_data,is_anonymous) values
 (google_id,google_id||'@example.invalid',jsonb_build_object('full_name','QA Google Name','avatar_url','https://example.invalid/google-avatar.jpg'),jsonb_build_object('provider','google'),false);
 perform set_config('request.jwt.claim.role','authenticated',true);
 perform set_config('request.jwt.claim.sub',google_id::text,true); perform public.sync_google_profile_defaults();
 if not exists(select 1 from public.profiles where id=google_id and display_name='QA Google Name' and avatar_url='https://example.invalid/google-avatar.jpg') then raise exception 'Google profile was not inherited'; end if;
 update public.profiles set display_name='QA Chosen Name',avatar_url='https://example.invalid/custom.jpg' where id=google_id;
 perform public.sync_google_profile_defaults();
 if not exists(select 1 from public.profiles where id=google_id and display_name='QA Chosen Name' and avatar_url='https://example.invalid/custom.jpg') then raise exception 'Google overwrote edited profile'; end if;
 update public.profiles set avatar_url=null where id=google_id; perform public.sync_google_profile_defaults();
 if (select avatar_url from public.profiles where id=google_id) is not null then raise exception 'Google reimported a deliberately removed photo'; end if;
 perform set_config('request.jwt.claim.sub',h::text,true);
 insert into public.events(owner_id,title,event_type,starts_at,status) values(h,'QA_ROLLBACK_PHOTO_PROFILE','other',now(),'live') returning id into room;
 insert into public.event_people(event_id,user_id,name,role,added_by) values(room,h,'QA Host','host',h),(room,g,'QA Guest','guest',h),(room,x,'QA Other','guest',h),(room,a,'QA Anonymous','guest',h);
 insert into public.event_photos(event_id,uploader_id,storage_path) values(room,g,room||'/'||g||'/own.jpg') returning id into own_photo;
 insert into public.event_photos(event_id,uploader_id,storage_path) values(room,x,room||'/'||x||'/other.jpg') returning id into other_photo;
 path:=room||'/'||a||'/linked.jpg';
 insert into public.event_photos(event_id,uploader_id,storage_path) values(room,a,path) returning id into linked_photo;
 insert into storage.objects(bucket_id,name,owner_id) values('event-photos',path,a::text);
 perform set_config('request.jwt.claim.sub',a::text,true); link:=public.begin_guest_account_link();
 perform set_config('request.jwt.claim.sub',g::text,true); perform public.finish_guest_account_link(link);
 perform set_config('drink2.qa_photo_guest',g::text,true);perform set_config('drink2.qa_photo_host',h::text,true);
 perform set_config('drink2.qa_photo_own',own_photo::text,true);perform set_config('drink2.qa_photo_other',other_photo::text,true);perform set_config('drink2.qa_photo_linked',linked_photo::text,true);perform set_config('drink2.qa_photo_path',path,true);
end $qa$;
-- Test-only transaction: emulate the Storage API deletion guard; RLS remains enforced.
select set_config('storage.allow_delete_query','true',true);
set local role authenticated;
select set_config('request.jwt.claim.sub',current_setting('drink2.qa_photo_guest'),true);
do $qa$ declare n integer; begin
 delete from public.event_photos where id=current_setting('drink2.qa_photo_other')::uuid; get diagnostics n=row_count; if n<>0 then raise exception 'Guest deleted another guest photo'; end if;
 delete from public.event_photos where id=current_setting('drink2.qa_photo_own')::uuid; get diagnostics n=row_count; if n<>1 then raise exception 'Guest could not delete own photo'; end if;
 delete from storage.objects where bucket_id='event-photos' and name=current_setting('drink2.qa_photo_path'); get diagnostics n=row_count; if n<>1 then raise exception 'Linked guest lost storage deletion rights'; end if;
 delete from public.event_photos where id=current_setting('drink2.qa_photo_linked')::uuid; get diagnostics n=row_count; if n<>1 then raise exception 'Linked guest lost gallery deletion rights'; end if;
end $qa$;
select set_config('request.jwt.claim.sub',current_setting('drink2.qa_photo_host'),true);
do $qa$ declare n integer; begin
 delete from public.event_photos where id=current_setting('drink2.qa_photo_other')::uuid; get diagnostics n=row_count; if n<>1 then raise exception 'Host could not moderate a gallery photo'; end if;
end $qa$;
reset role;
select 'PASS: Google profile inheritance, preserving edits/removal, authenticated own-photo deletion, blocking other-guest deletion, host moderation, and linked guest storage/metadata ownership. Rolled back; no real files changed.' as result;
rollback;
