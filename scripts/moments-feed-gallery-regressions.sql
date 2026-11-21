-- Execute in BEGIN/ROLLBACK: no test identity or post is committed.
do $$
declare actor uuid:=gen_random_uuid(); friend uuid:=gen_random_uuid(); outsider uuid:=gen_random_uuid();
  mine uuid:=gen_random_uuid(); old uuid:=gen_random_uuid(); shared uuid:=gen_random_uuid(); pub uuid:=gen_random_uuid(); secret uuid:=gen_random_uuid();
  expired uuid:=gen_random_uuid(); gone uuid:=gen_random_uuid(); pending uuid:=gen_random_uuid();
  result jsonb; first_page jsonb; second_page jsonb; cursor_row jsonb; entry jsonb; ids uuid[]; n integer;
begin
  insert into auth.users(id,email,is_anonymous,raw_user_meta_data) values
    (actor,'moment-gallery-'||actor||'@example.invalid',true,'{"display_name":"Gallery QA"}'),
    (friend,'moment-gallery-'||friend||'@example.invalid',true,'{"display_name":"Gallery friend"}'),
    (outsider,'moment-gallery-'||outsider||'@example.invalid',true,'{"display_name":"Gallery outsider"}');
  insert into private.moment_posts(id,author_id,kind,media_path,thumbnail_path,mime,bytes,published_at,expires_at,audience) values
    (mine,actor,'photo',actor||'/'||mine||'/media.jpg',actor||'/'||mine||'/thumbnail.jpg','image/jpeg',100,now()-interval '1 minute',now()+interval '47 hours','friends'),
    (old,actor,'photo',actor||'/'||old||'/media.jpg',actor||'/'||old||'/thumbnail.jpg','image/jpeg',100,now()-interval '72 hours',now()-interval '24 hours','friends'),
    (shared,friend,'photo',friend||'/'||shared||'/media.jpg',friend||'/'||shared||'/thumbnail.jpg','image/jpeg',100,now()-interval '2 minutes',now()+interval '47 hours','friends'),
    (pub,outsider,'photo',outsider||'/'||pub||'/media.jpg',outsider||'/'||pub||'/thumbnail.jpg','image/jpeg',100,now()-interval '3 minutes',now()+interval '47 hours','everyone'),
    (secret,outsider,'photo',outsider||'/'||secret||'/media.jpg',outsider||'/'||secret||'/thumbnail.jpg','image/jpeg',100,now()-interval '3 minutes',now()+interval '47 hours','friends'),
    (expired,friend,'photo',friend||'/'||expired||'/media.jpg',friend||'/'||expired||'/thumbnail.jpg','image/jpeg',100,now()-interval '72 hours',now()-interval '24 hours','everyone'),
    (gone,actor,'photo',actor||'/'||gone||'/media.jpg',actor||'/'||gone||'/thumbnail.jpg','image/jpeg',100,now()-interval '1 minute',now()+interval '47 hours','friends');
  update private.moment_posts set deleted_at=now() where id=gone;
  insert into private.moment_posts(id,author_id,kind,media_path,thumbnail_path,mime,bytes) values(pending,actor,'photo',actor||'/'||pending||'/media.jpg',actor||'/'||pending||'/thumbnail.jpg','image/jpeg',100);
  insert into private.moment_recipients(post_id,user_id) values(shared,actor),(expired,actor),(mine,friend);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated')::text,true);
  -- Targeted assertions remain deterministic even if the production public feed has posts.
  for entry in select jsonb_build_object('id',id,'expected',expected) from (values(mine,1),(shared,1),(pub,1),(secret,0),(old,0),(expired,0),(gone,0),(pending,0)) x(id,expected) loop
    result:=public.moments_api('feed',jsonb_build_object('mode','feed','post_id',entry->>'id'));
    if jsonb_array_length(result->'posts')<>(entry->>'expected')::int then raise exception 'FAIL feed access %',entry; end if;
  end loop;
  result:=public.moments_api('feed',jsonb_build_object('mode','feed','post_id',mine));
  if result->'posts'->0->>'is_mine'<>'true' or result->'posts'->0->>'can_react'<>'false' or (result->'posts'->0->>'view_count')::int<>0 then raise exception 'FAIL own post projection'; end if;
  result:=public.moments_api('feed',jsonb_build_object('mode','feed','post_id',shared));
  if result->'posts'->0->'view_count'<>'null'::jsonb or result->'posts'->0->'reaction_count'<>'null'::jsonb or result->'posts'->0 ? 'recipients' then raise exception 'FAIL private receipt projection'; end if;
  result:=public.moments_api('feed','{"mode":"library"}');
  if jsonb_array_length(result->'posts')<>2 or not exists(select 1 from jsonb_array_elements(result->'posts') p where p->>'id'=old::text) then raise exception 'FAIL full author library'; end if;
  if jsonb_array_length(public.moments_api('feed',jsonb_build_object('mode','library','post_id',shared))->'posts')<>0 then raise exception 'FAIL another author in library'; end if;
  if private.moment_storage_readable(friend||'/'||expired||'/media.jpg') or not private.moment_storage_readable(actor||'/'||old||'/media.jpg') then raise exception 'FAIL expired media access'; end if;
  if exists(select 1 from private.moment_recipients where post_id=pub and user_id=actor) then raise exception 'FAIL reading feed created public delivery'; end if;
  if (public.moments_api('summary','{}')->>'unseen')::int<>1 then raise exception 'FAIL badge isolation'; end if;
  -- Equal timestamps must paginate without duplicate or skipped author posts.
  for n in 1..23 loop
    mine:=gen_random_uuid();
    insert into private.moment_posts(id,author_id,kind,media_path,thumbnail_path,mime,bytes,published_at,expires_at)
      values(mine,actor,'photo',actor||'/'||mine||'/media.jpg',actor||'/'||mine||'/thumbnail.jpg','image/jpeg',100,now(),now()+interval '48 hours');
  end loop;
  first_page:=public.moments_api('feed','{"mode":"library"}')->'posts';
  if jsonb_array_length(first_page)<>21 then raise exception 'FAIL pagination sentinel'; end if;
  cursor_row:=first_page->19;
  second_page:=public.moments_api('feed',jsonb_build_object('mode','library','cursor_time',cursor_row->>'published_at','cursor_id',cursor_row->>'id'))->'posts';
  select array_agg((p->>'id')::uuid) into ids from (select value p from jsonb_array_elements(first_page) with ordinality e(value,i) where i<=20 union all select value from jsonb_array_elements(second_page)) x;
  if cardinality(ids)<>25 or (select count(distinct id) from unnest(ids) id)<>25 then raise exception 'FAIL pagination duplicates or omissions'; end if;
  perform public.moments_api('relation',jsonb_build_object('target',outsider,'hidden',true));
  if exists(select 1 from jsonb_array_elements(public.moments_api('feed','{"mode":"feed"}')->'posts') p where p->>'id'=pub::text) then raise exception 'FAIL hidden author in feed'; end if;
  if has_function_privilege('anon','public.moments_api(text,jsonb)','execute') then raise exception 'FAIL anonymous RPC access'; end if;
end $$;
select 'MOMENTS_FEED_GALLERY_OK own, shared, public, expiry, private library, Storage, pagination, hidden authors, unread isolation' as result;
