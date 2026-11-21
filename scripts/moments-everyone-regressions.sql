-- Run inside BEGIN/ROLLBACK. Synthetic identities and posts never become visible.
do $$
declare a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); c uuid:=gen_random_uuid();
  pub uuid:=gen_random_uuid(); priv uuid:=gen_random_uuid(); newer uuid:=gen_random_uuid(); pending uuid:=gen_random_uuid();
  result jsonb; rejected boolean; path text; stamp timestamptz;
begin
  insert into auth.users(id,email,is_anonymous,raw_user_meta_data) values
    (a,'moment-qa-'||a||'@example.invalid',true,'{"display_name":"Moment test author"}'),
    (b,'moment-qa-'||b||'@example.invalid',true,'{"display_name":"Moment test friend"}'),
    (c,'moment-qa-'||c||'@example.invalid',true,'{"display_name":"Moment test viewer"}');
  insert into private.moment_posts(id,author_id,kind,media_path,thumbnail_path,mime,bytes,published_at,expires_at,audience) values
    (pub,a,'photo',a||'/'||pub||'/media.jpg',a||'/'||pub||'/thumbnail.jpg','image/jpeg',100,now()-interval '1 minute',now()+interval '48 hours','everyone'),
    (priv,a,'photo',a||'/'||priv||'/media.jpg',a||'/'||priv||'/thumbnail.jpg','image/jpeg',100,now()-interval '1 minute',now()+interval '48 hours','friends');
  insert into private.moment_recipients(post_id,user_id) values(pub,b),(priv,b);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',c,'role','authenticated')::text,true);
  if not private.moment_readable(pub,c) or private.moment_readable(priv,c) or private.moment_readable(pub,null) then raise exception 'FAIL audience authorization'; end if;
  if not private.moment_storage_readable(a||'/'||pub||'/media.jpg') or private.moment_storage_readable(a||'/'||priv||'/media.jpg') then raise exception 'FAIL Storage authorization'; end if;
  result:=public.moments_api('feed',jsonb_build_object('mode','everyone','post_id',pub));
  if jsonb_array_length(result->'posts')<>1 or result->'posts'->0->'view_count'<>'null'::jsonb or result->'posts'->0->'reaction_count'<>'null'::jsonb or result->'posts'->0 ? 'recipients' then raise exception 'FAIL public feed projection'; end if;
  if jsonb_array_length(public.moments_api('feed',jsonb_build_object('mode','everyone','post_id',priv))->'posts')<>0 then raise exception 'FAIL private post in public feed'; end if;
  if jsonb_array_length(public.moments_api('feed',jsonb_build_object('post_id',pub))->'posts')<>1 then raise exception 'FAIL public direct link'; end if;
  rejected:=false;
  begin perform public.moments_api('details',jsonb_build_object('id',pub)); exception when insufficient_privilege then rejected:=true; end;
  if not rejected then raise exception 'FAIL reader activity access'; end if;
  perform public.moments_api('seen',jsonb_build_object('id',pub));
  perform public.moments_api('react',jsonb_build_object('id',pub,'emoji','🔥'));
  if not exists(select 1 from private.moment_recipients where post_id=pub and user_id=c and seen_at is not null and reaction='🔥' and not delivered) then raise exception 'FAIL public receipts or reactions'; end if;
  if jsonb_array_length(public.moments_api('feed',jsonb_build_object('mode','friends','post_id',pub))->'posts')<>1 then raise exception 'FAIL direct link after reaction'; end if;
  if exists(select 1 from jsonb_array_elements(public.moments_api('feed','{"mode":"friends"}')->'posts') x where x->>'id'=pub::text) then raise exception 'FAIL reaction became friend delivery'; end if;
  if (public.moments_api('summary','{}')->>'unseen')::int<>0 then raise exception 'FAIL public post counted as unread delivery'; end if;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'role','authenticated')::text,true);
  if not exists(select 1 from jsonb_array_elements(public.moments_api('details',jsonb_build_object('id',pub))->'people') x where x->>'id'=c::text and x->>'reaction'='🔥') then raise exception 'FAIL author activity'; end if;
  -- Public publication accepts zero friends, but still enforces complete media.
  perform public.moments_api('prepare',jsonb_build_object('id',pending,'kind','photo','mime','image/jpeg','bytes',100,'duration',0));
  rejected:=false;
  begin perform public.moments_api('publish',jsonb_build_object('id',pending,'audience','everyone','recipients','[]'::jsonb)); exception when others then
    if sqlerrm like 'Upload is incomplete%' then rejected:=true; else raise; end if;
  end;
  if not rejected then raise exception 'FAIL public publication media validation'; end if;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',c,'role','authenticated')::text,true);
  perform public.moments_api('relation',jsonb_build_object('target',a,'blocked',true));
  select blocked_at into stamp from private.moment_relations where owner_id=c and target_id=a;
  perform public.moments_api('relation',jsonb_build_object('target',a,'muted',true));
  if stamp is distinct from (select blocked_at from private.moment_relations where owner_id=c and target_id=a) then raise exception 'FAIL block timestamp changed on mute'; end if;
  if not private.moment_readable(pub,c) then raise exception 'FAIL old public access revoked'; end if;
  insert into private.moment_posts(id,author_id,kind,media_path,thumbnail_path,mime,bytes,published_at,expires_at,audience)
    values(newer,a,'photo',a||'/'||newer||'/media.jpg',a||'/'||newer||'/thumbnail.jpg','image/jpeg',100,now(),now()+interval '48 hours','everyone');
  if private.moment_readable(newer,c) then raise exception 'FAIL future blocked public post accessible'; end if;
  rejected:=false;
  begin perform public.moments_api('react',jsonb_build_object('id',pub,'emoji','😂')); exception when insufficient_privilege then rejected:=true; end;
  if not rejected then raise exception 'FAIL blocked public interaction'; end if;
  update private.moment_posts set expires_at=now()-interval '1 second' where id=pub;
  if private.moment_readable(pub,c) or not private.moment_readable(pub,a) then raise exception 'FAIL public expiry or archive'; end if;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'role','authenticated')::text,true);
  if jsonb_array_length(public.moments_api('feed',jsonb_build_object('mode','archive','post_id',pub))->'posts')<>1 then raise exception 'FAIL public author archive'; end if;
  if has_function_privilege('anon','public.moments_api(text,jsonb)','execute') then raise exception 'FAIL anonymous RPC grant'; end if;
end $$;
select 'MOMENTS_EVERYONE_OK access, Storage, feeds, private activity, receipts, reactions, unread isolation, publish validation, blocking, expiry, archive' as result;
