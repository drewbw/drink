-- Executed as a single transaction against the disposable live-smoke identities.
-- The caller supplies moments.qa_author/friend/other/outsider with SET LOCAL.
-- All manufactured rows and time changes are rolled back.
do $$
declare
  a uuid:=current_setting('moments.qa_author')::uuid;
  b uuid:=current_setting('moments.qa_friend')::uuid;
  c uuid:=current_setting('moments.qa_other')::uuid;
  d uuid:=current_setting('moments.qa_outsider')::uuid;
  p uuid:=gen_random_uuid(); result jsonb; page jsonb; last_row jsonb; ids uuid[]; local_day date; i integer; blocked boolean;
begin
  perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'role','authenticated')::text,true);
  if exists(select 1 from private.moment_settings where user_id=a and timezone_set) then
    result:=public.moments_api('preferences',jsonb_build_object('timezone','UTC'));
    if result->>'timezone'='UTC' then raise exception 'FAIL timezone changed after being fixed'; end if;
  else
    perform public.moments_api('preferences',jsonb_build_object('timezone','Pacific/Auckland'));
    perform public.moments_api('preferences',jsonb_build_object('timezone','UTC'));
    if (public.moments_api('settings','{}')->>'timezone')<>'Pacific/Auckland' then raise exception 'FAIL timezone changed after first selection'; end if;
  end if;
  local_day:=(now() at time zone (select timezone from private.moment_settings where user_id=a))::date;
  delete from private.moment_days where user_id=a;
  insert into private.moment_days(user_id,day) values(a,local_day),(a,local_day-1),(a,local_day-2),(a,local_day-4);
  result:=public.moments_api('summary','{}');
  if (result->>'streak')::integer<>3 then raise exception 'FAIL streak crossed a missing day'; end if;
  delete from private.moment_days where user_id=a and day>=local_day-1;
  if (public.moments_api('summary','{}')->>'streak')::integer<>0 then raise exception 'FAIL stale streak survived'; end if;
  if private.moment_emoji('hello') or private.moment_emoji('<script>') or not private.moment_emoji('👩🏽‍💻') or not private.moment_emoji('🇳🇿') or not private.moment_emoji('1️⃣') then raise exception 'FAIL emoji validation'; end if;

  -- Same-timestamp posts exercise the UUID tiebreaker, not just time ordering.
  for i in 1..47 loop
    p:=gen_random_uuid();
    insert into private.moment_posts(id,author_id,kind,media_path,thumbnail_path,mime,bytes,published_at,expires_at)
      values(p,a,'photo',a||'/'||p||'/media.jpg',a||'/'||p||'/thumbnail.jpg','image/jpeg',100,now(),now()+interval '48 hours');
    insert into private.moment_recipients(post_id,user_id) values(p,b);
  end loop;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',b,'role','authenticated')::text,true);
  ids:='{}';
  page:=public.moments_api('feed','{}');
  while jsonb_array_length(page->'posts')>0 loop
    for result in select value from jsonb_array_elements(page->'posts') limit 20 loop
      if (result->>'id')::uuid=any(ids) then raise exception 'FAIL duplicate page result'; end if;
      ids:=array_append(ids,(result->>'id')::uuid);
      if result->'view_count'<>'null'::jsonb or result ? 'recipients' then raise exception 'FAIL audience leaked'; end if;
      last_row:=result;
    end loop;
    exit when jsonb_array_length(page->'posts')<21;
    page:=public.moments_api('feed',jsonb_build_object('cursor_time',last_row->>'published_at','cursor_id',last_row->>'id'));
  end loop;
  if cardinality(ids)<47 then raise exception 'FAIL pagination lost posts'; end if;

  -- Removing friendship must not revoke an existing audience snapshot.
  delete from public.friendships where (user_one=a and user_two=b) or (user_one=b and user_two=a);
  if not private.moment_readable(p,b) then raise exception 'FAIL unfriend revoked prior access'; end if;
  if private.moment_friend(a,b) then raise exception 'FAIL unfriend permits future delivery'; end if;
  perform public.moments_api('relation',jsonb_build_object('target',a,'blocked',true));
  if not private.moment_readable(p,b) then raise exception 'FAIL block revoked prior access'; end if;
  result:=public.moments_api('feed',jsonb_build_object('post_id',p));
  if jsonb_array_length(result->'posts')<>1 then raise exception 'FAIL direct access to prior blocked post'; end if;
  if (result->'posts'->0->>'can_react')::boolean then raise exception 'FAIL blocked reaction enabled'; end if;
  update private.moment_posts set expires_at=now()-interval '1 second' where id=p;
  if private.moment_readable(p,b) then raise exception 'FAIL expired recipient access'; end if;
  if not private.moment_readable(p,a) then raise exception 'FAIL expired author archive'; end if;
  if private.moment_readable(p,d) then raise exception 'FAIL outsider access'; end if;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'role','authenticated')::text,true);
  if not exists(select 1 from jsonb_array_elements(public.moments_api('feed','{"mode":"archive"}')->'posts') x where x->>'id'=p::text) then raise exception 'FAIL author archive omitted expired post'; end if;
end $$;
select 'MOMENTS_DATABASE_OK timezone, streak gaps, emoji, 47-post keyset pagination, snapshots, blocked direct access, expiry, private archive' as result;
