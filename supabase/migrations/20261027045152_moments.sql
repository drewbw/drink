-- Moments is deliberately independent of event membership. Audiences are immutable
-- snapshots; unfriend/block prevents future grants, not reading already-granted posts.
create table private.moment_posts (
  id uuid primary key,
  author_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null check (kind in ('photo','video')),
  media_path text not null unique,
  thumbnail_path text not null unique,
  mime text not null check (mime in ('image/jpeg','video/mp4','video/quicktime','video/webm')),
  bytes bigint not null check (bytes between 1 and 26214400),
  duration double precision not null default 0 check (duration between 0 and 30),
  caption text not null default '' check (char_length(caption)<=120),
  preset text not null default 'custom' check (preset in ('morning','night','here','out','little','mood','custom')),
  created_at timestamptz not null default now(),
  published_at timestamptz,
  expires_at timestamptz,
  deleted_at timestamptz
);
create index moment_posts_feed_idx on private.moment_posts(published_at desc,id desc) where published_at is not null and deleted_at is null;
create index moment_posts_author_idx on private.moment_posts(author_id,published_at desc,id desc);
create table private.moment_recipients (
  post_id uuid not null references private.moment_posts(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  seen_at timestamptz,
  reaction text,
  reacted_at timestamptz,
  last_notified_at timestamptz,
  primary key(post_id,user_id)
);
create index moment_recipients_user_idx on private.moment_recipients(user_id,post_id);
create table private.moment_settings (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  audience uuid[] not null default '{}',
  circles jsonb not null default '[]',
  timezone text not null default 'Pacific/Auckland',
  timezone_set boolean not null default false,
  recent_emoji text[] not null default '{}'
);
create table private.moment_relations (
  owner_id uuid not null references public.profiles(id) on delete cascade,
  target_id uuid not null references public.profiles(id) on delete cascade,
  blocked boolean not null default false,
  hidden boolean not null default false,
  muted boolean not null default false,
  primary key(owner_id,target_id), check(owner_id<>target_id)
);
create index moment_relations_target_idx on private.moment_relations(target_id,owner_id) where blocked;
create table private.moment_days (
  user_id uuid not null references public.profiles(id) on delete cascade,
  day date not null,
  primary key(user_id,day)
);
create table private.moment_widget_tokens (
  token_hash text primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  device_id uuid not null,
  expires_at timestamptz not null default now()+interval '90 days',
  unique(user_id,device_id)
);
create index moment_widget_tokens_user_idx on private.moment_widget_tokens(user_id);
create table private.moment_reports (
  post_id uuid not null references private.moment_posts(id) on delete cascade,
  reporter_id uuid not null references public.profiles(id) on delete cascade,
  reason text not null check (char_length(reason) between 3 and 500),
  created_at timestamptz not null default now(),
  primary key(post_id,reporter_id)
);
do $$ declare t text; begin
  foreach t in array array['moment_posts','moment_recipients','moment_settings','moment_relations','moment_days','moment_widget_tokens','moment_reports'] loop
    execute format('alter table private.%I enable row level security',t);
    execute format('revoke all on private.%I from public,anon,authenticated',t);
  end loop;
end $$;
alter table public.notification_preferences add column if not exists moment_posts boolean not null default true;
alter table public.notification_preferences add column if not exists moment_reactions boolean not null default true;

create function private.moment_blocked(a uuid,b uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from private.moment_relations r where r.blocked and ((r.owner_id=a and r.target_id=b) or (r.owner_id=b and r.target_id=a)));
$$;
create function private.moment_friend(a uuid,b uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select a<>b and not private.moment_blocked(a,b) and exists(select 1 from public.friendships f where f.status='accepted' and ((f.user_one=a and f.user_two=b) or (f.user_one=b and f.user_two=a)));
$$;
create function private.moment_readable(target uuid,person uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select person is not null and exists(select 1 from private.moment_posts p where p.id=target and p.deleted_at is null and (p.author_id=person or (p.published_at is not null and p.expires_at>now() and exists(select 1 from private.moment_recipients r where r.post_id=p.id and r.user_id=person))));
$$;
create function private.moment_storage_readable(object_path text) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from private.moment_posts p where (p.media_path=object_path or p.thumbnail_path=object_path) and (p.author_id=(select auth.uid()) or private.moment_readable(p.id,(select auth.uid()))));
$$;
create function private.moment_storage_writable(object_path text) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from private.moment_posts p where p.author_id=(select auth.uid()) and p.published_at is null and p.deleted_at is null and p.created_at>now()-interval '1 day' and (p.media_path=object_path or p.thumbnail_path=object_path));
$$;
create function private.moment_storage_deletable(object_path text) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from private.moment_posts p where p.author_id=(select auth.uid()) and (p.media_path=object_path or p.thumbnail_path=object_path));
$$;
revoke all on function private.moment_blocked(uuid,uuid),private.moment_friend(uuid,uuid),private.moment_readable(uuid,uuid),private.moment_storage_readable(text),private.moment_storage_writable(text) from public,anon,authenticated;
grant execute on function private.moment_storage_readable(text),private.moment_storage_writable(text) to authenticated;
revoke all on function private.moment_storage_deletable(text) from public,anon;
grant execute on function private.moment_storage_deletable(text) to authenticated;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('moments','moments',false,26214400,array['image/jpeg','video/mp4','video/quicktime','video/webm']);
create policy moments_read on storage.objects for select to authenticated using(bucket_id='moments' and private.moment_storage_readable(name));
create policy moments_upload on storage.objects for insert to authenticated with check(bucket_id='moments' and private.moment_storage_writable(name));
-- Published bytes cannot be overwritten; retries reuse the staged object's name.
create policy moments_retry on storage.objects for update to authenticated using(bucket_id='moments' and private.moment_storage_writable(name)) with check(bucket_id='moments' and private.moment_storage_writable(name));
create policy moments_remove on storage.objects for delete to authenticated using(bucket_id='moments' and private.moment_storage_deletable(name));

create function private.moment_notify(person uuid,kind text,post uuid,actor uuid,body text,dedupe text) returns void
language plpgsql security definer set search_path='' as $$
declare enabled boolean; payload jsonb;
begin
  if private.moment_blocked(person,actor) or exists(select 1 from private.moment_relations where owner_id=person and target_id=actor and (muted or hidden)) then return; end if;
  enabled:=coalesce((select push_enabled and case when kind='moment-post' then moment_posts else moment_reactions end from public.notification_preferences where user_id=person),true);
  payload:=jsonb_build_object('screen','Moments','postId',post,'actorId',actor,'notificationKind',kind);
  insert into public.activity_notifications(recipient,kind,title,body,data,dedupe_key) values(person,kind,'Moments',left(body,200),payload,dedupe) on conflict(recipient,dedupe_key) do nothing;
  if not enabled then return; end if;
  insert into private.drink2_push_jobs(recipient,token,kind,payload,dedupe_key)
  select person,t.expo_push_token,kind,jsonb_build_object('title','Moments','body',left(body,200),'data',payload),dedupe from public.device_push_tokens t where t.user_id=person
  on conflict(dedupe_key,token) do nothing;
end $$;
create function private.moment_push_valid(person uuid,kind text,payload jsonb) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from private.moment_posts p where p.id=(payload->>'postId')::uuid and p.deleted_at is null and p.expires_at>now()
    and not private.moment_blocked(person,(payload->>'actorId')::uuid)
    and not exists(select 1 from private.moment_relations where owner_id=person and target_id=(payload->>'actorId')::uuid and (muted or hidden))
    and ((kind='moment-post' and exists(select 1 from private.moment_recipients r where r.post_id=p.id and r.user_id=person))
      or (kind='moment-reaction' and p.author_id=person and exists(select 1 from private.moment_recipients r where r.post_id=p.id and r.user_id=(payload->>'actorId')::uuid and r.reaction is not null))));
$$;
revoke all on function private.moment_notify(uuid,text,uuid,uuid,text,text),private.moment_push_valid(uuid,text,jsonb) from public,anon,authenticated;
-- Preserve all existing notification behavior, adding only the two Moments kinds.
do $$ declare src text; begin
  select pg_get_functiondef('private.drink2_notification_allowed(uuid,text)'::regprocedure) into src;
  if position('when ''moment-post''' in src)=0 then
    if position('else false end' in src)=0 then raise exception 'Notification preference integration marker changed'; end if;
    src:=replace(src,'else false end','when ''moment-post'' then p.moment_posts when ''moment-reaction'' then p.moment_reactions else false end');
    src:=replace(src,'''safe-ride''))','''safe-ride'',''moment-post'',''moment-reaction''))');
    execute src;
  end if;
  select pg_get_functiondef('private.dispatch_drink2_push()'::regprocedure) into src;
  if position('private.moment_push_valid' in src)=0 then
    if position('if j.created_at<' in src)=0 then raise exception 'Push dispatcher integration marker changed'; end if;
    execute replace(src,'if j.created_at<','if (j.kind in (''moment-post'',''moment-reaction'') and not private.moment_push_valid(j.recipient,j.kind,j.payload->''data'')) or j.created_at<');
  end if;
end $$;

create function private.moment_emoji(value text) returns boolean
language sql immutable set search_path='' as $$
  select char_length(value) between 1 and 16 and exists(select 1 from regexp_split_to_table(value,'') c where ascii(c) between 9728 and 10175 or ascii(c) between 126976 and 129791 or ascii(c)=8419)
    and not exists(select 1 from regexp_split_to_table(value,'') c where not (ascii(c) between 9728 and 10175 or ascii(c) between 126976 and 129791 or ascii(c) in (169,174,8205,8419,8482,8505,65038,65039) or ascii(c) between 8592 and 9215 or ascii(c) between 12336 and 12349 or ascii(c) between 127995 and 127999 or ascii(c) between 917536 and 917631 or c in ('0','1','2','3','4','5','6','7','8','9','#','*')));
$$;
revoke all on function private.moment_emoji(text) from public,anon,authenticated;

create function private.moments_api(operation text,payload jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=(select auth.uid()); target uuid; saved private.moment_posts; prefs private.moment_settings;
  people uuid[]; person uuid; post uuid; rows jsonb; result jsonb; mode text; chosen text; local_day date; streak integer; latest date;
  media record; thumb record; token text; audience_name text; changes integer;
begin
  if actor is null then raise exception 'Please sign in again.' using errcode='42501'; end if;
  if jsonb_typeof(payload)<>'object' or octet_length(payload::text)>65536 then raise exception 'Invalid request.'; end if;
  insert into private.moment_settings(user_id) values(actor) on conflict do nothing;
  -- Serialize mutations per account: atomic daily credit, settings and idempotent sends.
  if operation not in ('feed','settings','details','summary') then perform pg_advisory_xact_lock(hashtextextended(actor::text,2701)); end if;
  select * into prefs from private.moment_settings where user_id=actor;
  if operation='settings' then
    return to_jsonb(prefs)-'user_id'||jsonb_build_object('relations',coalesce((select jsonb_agg(to_jsonb(r)-'owner_id') from private.moment_relations r where owner_id=actor),'[]'::jsonb),
      'notify_posts',coalesce((select moment_posts from public.notification_preferences where user_id=actor),true),'notify_reactions',coalesce((select moment_reactions from public.notification_preferences where user_id=actor),true));
  elsif operation='preferences' then
    if payload ? 'timezone' and not prefs.timezone_set then
      if not exists(select 1 from pg_timezone_names where name=payload->>'timezone') then raise exception 'Choose a valid timezone.'; end if;
      update private.moment_settings set timezone=payload->>'timezone',timezone_set=true where user_id=actor;
    end if;
    if payload ? 'notify_posts' then insert into public.notification_preferences(user_id,moment_posts) values(actor,(payload->>'notify_posts')::boolean) on conflict(user_id) do update set moment_posts=excluded.moment_posts; end if;
    if payload ? 'notify_reactions' then insert into public.notification_preferences(user_id,moment_reactions) values(actor,(payload->>'notify_reactions')::boolean) on conflict(user_id) do update set moment_reactions=excluded.moment_reactions; end if;
    return private.moments_api('settings','{}');
  elsif operation='circle' then
    if jsonb_typeof(payload->'members')<>'array' or jsonb_array_length(payload->'members')>500 then raise exception 'Choose a valid circle.'; end if;
    select coalesce(array_agg(distinct x::uuid),'{}') into people from jsonb_array_elements_text(payload->'members') x;
    if exists(select 1 from unnest(people) u where not private.moment_friend(actor,u)) then raise exception 'Circles can contain accepted friends only.'; end if;
    audience_name:=left(btrim(payload->>'name'),30);
    if coalesce(audience_name,'')='' then raise exception 'Name your circle.'; end if;
    rows:=coalesce((select jsonb_agg(c) from jsonb_array_elements(prefs.circles) c where c->>'name'<>audience_name),'[]');
    if jsonb_array_length(rows)>=20 then raise exception 'You can save up to 20 circles.'; end if;
    update private.moment_settings set circles=rows||jsonb_build_array(jsonb_build_object('name',audience_name,'members',people)) where user_id=actor;
    return private.moments_api('settings','{}');
  elsif operation='circle-delete' then
    update private.moment_settings set circles=coalesce((select jsonb_agg(c) from jsonb_array_elements(circles) c where c->>'name'<>payload->>'name'),'[]') where user_id=actor;
    return private.moments_api('settings','{}');
  elsif operation='relation' then
    target:=(payload->>'target')::uuid;
    if target=actor or not exists(select 1 from public.profiles where id=target) then raise exception 'Choose another person.'; end if;
    insert into private.moment_relations(owner_id,target_id) values(actor,target) on conflict do nothing;
    update private.moment_relations set blocked=coalesce((payload->>'blocked')::boolean,blocked),hidden=coalesce((payload->>'hidden')::boolean,hidden),muted=coalesce((payload->>'muted')::boolean,muted) where owner_id=actor and target_id=target;
    return private.moments_api('settings','{}');
  elsif operation='prepare' then
    post:=(payload->>'id')::uuid;
    select * into saved from private.moment_posts where id=post;
    if found then
      if saved.author_id<>actor or saved.deleted_at is not null then raise exception 'Post unavailable.'; end if;
      return to_jsonb(saved);
    end if;
    if (select count(*) from private.moment_posts where author_id=actor and published_at is null and deleted_at is null and created_at>now()-interval '1 day')>=20 then raise exception 'Finish or discard your pending uploads first.'; end if;
    if (select count(*) from private.moment_posts where author_id=actor and created_at>now()-interval '1 minute')>=15 then raise exception 'Give your uploads a moment to finish.'; end if;
    chosen:=case payload->>'mime' when 'image/jpeg' then 'jpg' when 'video/mp4' then 'mp4' when 'video/quicktime' then 'mov' when 'video/webm' then 'webm' else null end;
    if chosen is null or (payload->>'kind'='photo' and chosen<>'jpg') or (payload->>'kind'='video' and chosen='jpg') then raise exception 'Unsupported media type.'; end if;
    insert into private.moment_posts(id,author_id,kind,media_path,thumbnail_path,mime,bytes,duration)
    values(post,actor,payload->>'kind',actor||'/'||post||'/media.'||chosen,actor||'/'||post||'/thumbnail.jpg',payload->>'mime',(payload->>'bytes')::bigint,coalesce((payload->>'duration')::float,0)) returning * into saved;
    return to_jsonb(saved);
  elsif operation='publish' then
    post:=(payload->>'id')::uuid;
    select * into saved from private.moment_posts where id=post for update;
    if not found or saved.author_id<>actor or saved.deleted_at is not null then raise exception 'Post unavailable.'; end if;
    if saved.published_at is not null then return jsonb_build_object('id',saved.id,'published_at',saved.published_at,'expires_at',saved.expires_at); end if;
    if saved.created_at<now()-interval '1 day' then raise exception 'This draft expired. Take another photo.'; end if;
    if jsonb_typeof(payload->'recipients')<>'array' or jsonb_array_length(payload->'recipients') not between 1 and 500 then raise exception 'Choose between 1 and 500 friends.'; end if;
    select array_agg(distinct x::uuid) into people from jsonb_array_elements_text(payload->'recipients') x;
    if exists(select 1 from unnest(people) u where not private.moment_friend(actor,u)) then raise exception 'Someone in your audience is no longer available. Review your friends.'; end if;
    -- Metadata belongs to the Storage service. Verify objects exist before exposing a post.
    select metadata into media from storage.objects where bucket_id='moments' and name=saved.media_path;
    select metadata into thumb from storage.objects where bucket_id='moments' and name=saved.thumbnail_path;
    if media is null or thumb is null then raise exception 'Upload is incomplete. Please retry.'; end if;
    if coalesce((media.metadata->>'size')::bigint,0)<>saved.bytes or coalesce(media.metadata->>'mimetype','')<>saved.mime or coalesce(thumb.metadata->>'mimetype','')<>'image/jpeg' then raise exception 'Uploaded media does not match this draft.'; end if;
    if coalesce((thumb.metadata->>'size')::bigint,0) not between 1 and 2097152 then raise exception 'Thumbnail is too large.'; end if;
    if char_length(coalesce(payload->>'caption',''))>120 then raise exception 'Keep your caption under 120 characters.'; end if;
    update private.moment_posts set caption=btrim(coalesce(payload->>'caption','')),preset=coalesce(payload->>'preset','custom'),published_at=now(),expires_at=now()+interval '48 hours' where id=post returning * into saved;
    insert into private.moment_recipients(post_id,user_id) select post,u from unnest(people) u;
    update private.moment_settings set audience=people where user_id=actor;
    local_day:=(now() at time zone prefs.timezone)::date;
    insert into private.moment_days(user_id,day) values(actor,local_day) on conflict do nothing;
    for person in select unnest(people) loop
      perform private.moment_notify(person,'moment-post',post,actor,coalesce((select display_name from public.profiles where id=actor),'A friend')||' shared a moment.','moment-post:'||post||':'||person);
    end loop;
    return jsonb_build_object('id',saved.id,'published_at',saved.published_at,'expires_at',saved.expires_at);
  elsif operation='delete' then
    post:=(payload->>'id')::uuid;
    update private.moment_posts set deleted_at=coalesce(deleted_at,now()) where id=post and author_id=actor returning * into saved;
    if not found then raise exception 'Post unavailable.'; end if;
    delete from public.activity_notifications where data->>'postId'=post::text and kind in ('moment-post','moment-reaction');
    update private.drink2_push_jobs set status='skipped',updated_at=now() where payload->'data'->>'postId'=post::text and kind in ('moment-post','moment-reaction') and status in ('pending','retry');
    return jsonb_build_object('paths',jsonb_build_array(saved.media_path,saved.thumbnail_path));
  elsif operation in ('seen','react','details','report') then
    post:=(payload->>'id')::uuid;
    if not private.moment_readable(post,actor) then raise exception 'This moment has expired or is unavailable.' using errcode='42501'; end if;
    select * into saved from private.moment_posts where id=post;
    if operation='details' then
      if saved.author_id<>actor then raise exception 'Only the author can see activity.' using errcode='42501'; end if;
      return jsonb_build_object('people',coalesce((select jsonb_agg(jsonb_build_object('id',r.user_id,'name',p.display_name,'avatar_url',p.avatar_url,'seen_at',r.seen_at,'reaction',r.reaction,'reacted_at',r.reacted_at) order by r.seen_at desc nulls last) from private.moment_recipients r join public.profiles p on p.id=r.user_id where r.post_id=post),'[]'));
    elsif operation='report' then
      if saved.author_id=actor then raise exception 'You cannot report your own post.'; end if;
      insert into private.moment_reports(post_id,reporter_id,reason) values(post,actor,btrim(payload->>'reason')) on conflict(post_id,reporter_id) do update set reason=excluded.reason;
    elsif saved.author_id<>actor then
      if operation='seen' then
        update private.moment_recipients set seen_at=coalesce(seen_at,now()) where post_id=post and user_id=actor;
      else
        if private.moment_blocked(actor,saved.author_id) then raise exception 'Reactions are unavailable between blocked people.' using errcode='42501'; end if;
        chosen:=nullif(payload->>'emoji','');
        if chosen is not null and not private.moment_emoji(chosen) then raise exception 'Choose an emoji.'; end if;
        update private.moment_recipients set reaction=chosen,reacted_at=case when chosen is not null then now() else null end,
          last_notified_at=case when chosen is not null and (last_notified_at is null or last_notified_at<now()-interval '5 minutes') then now() else last_notified_at end
        where post_id=post and user_id=actor and reaction is distinct from chosen returning (last_notified_at=now())::integer into changes;
        if chosen is not null then
          update private.moment_settings set recent_emoji=array_prepend(chosen,(select coalesce(array_agg(e),'{}') from (select e from unnest(recent_emoji) with ordinality t(e,n) where e<>chosen order by n limit 2) x)) where user_id=actor;
          if changes=1 then perform private.moment_notify(saved.author_id,'moment-reaction',post,actor,coalesce((select display_name from public.profiles where id=actor),'A friend')||' reacted '||chosen||' to your moment.','moment-reaction:'||post||':'||actor||':'||floor(extract(epoch from now())/300)); end if;
        end if;
      end if;
    end if;
    return jsonb_build_object('ok',true);
  elsif operation='summary' then
    local_day:=(now() at time zone prefs.timezone)::date;
    select max(day) into latest from private.moment_days where user_id=actor and day<=local_day;
    streak:=0;
    if latest>=local_day-1 then
      select count(*)::integer into streak from (select day,row_number() over(order by day desc)::integer as n from private.moment_days where user_id=actor and day<=latest) d where day=latest-(n-1);
    end if;
    return jsonb_build_object('streak',streak,'posted_today',latest=local_day,'timezone',prefs.timezone,'unseen',
      (select count(*) from private.moment_recipients r join private.moment_posts p on p.id=r.post_id where r.user_id=actor and r.seen_at is null and p.published_at is not null and p.deleted_at is null and p.expires_at>now() and not exists(select 1 from private.moment_relations x where x.owner_id=actor and x.target_id=p.author_id and (hidden or blocked))));
  elsif operation='feed' then
    mode:=coalesce(payload->>'mode','friends');
    select coalesce(jsonb_agg(q.item order by q.published_at desc,q.id desc),'[]') into rows from (
      select p.id,p.published_at,jsonb_build_object('id',p.id,'author_id',p.author_id,'author_name',a.display_name,'avatar_url',a.avatar_url,
        'kind',p.kind,'media_path',p.media_path,'thumbnail_path',p.thumbnail_path,'caption',p.caption,'preset',p.preset,'published_at',p.published_at,'expires_at',p.expires_at,'duration',p.duration,
        'my_reaction',r.reaction,'seen_at',r.seen_at,'is_mine',p.author_id=actor,'can_react',p.author_id<>actor and not private.moment_blocked(actor,p.author_id),
        'view_count',case when p.author_id=actor then (select count(*) from private.moment_recipients where post_id=p.id and seen_at is not null) else null end,
        'reaction_count',case when p.author_id=actor then (select count(*) from private.moment_recipients where post_id=p.id and reaction is not null) else null end) item
      from private.moment_posts p join public.profiles a on a.id=p.author_id left join private.moment_recipients r on r.post_id=p.id and r.user_id=actor
      where p.deleted_at is null and p.published_at is not null and
        (case when mode='archive' then p.author_id=actor and p.expires_at<=now() when mode='mine' then p.author_id=actor and p.expires_at>now() else r.user_id=actor and p.expires_at>now() and not exists(select 1 from private.moment_relations x where x.owner_id=actor and x.target_id=p.author_id and (hidden or blocked)) end)
        and (not (payload ? 'cursor_time') or (p.published_at,p.id)<((payload->>'cursor_time')::timestamptz,(payload->>'cursor_id')::uuid))
        and (not (payload ? 'post_id') or p.id=(payload->>'post_id')::uuid)
      order by p.published_at desc,p.id desc limit 21
    ) q;
    return jsonb_build_object('posts',rows,'user_id',actor);
  elsif operation='widget-token' then
    target:=(payload->>'device_id')::uuid;
    token:=encode(extensions.gen_random_bytes(32),'hex');
    insert into private.moment_widget_tokens(token_hash,user_id,device_id) values(encode(extensions.digest(token,'sha256'),'hex'),actor,target)
    on conflict(user_id,device_id) do update set token_hash=excluded.token_hash,expires_at=now()+interval '90 days';
    return jsonb_build_object('token',token);
  elsif operation='widget-revoke' then
    delete from private.moment_widget_tokens where user_id=actor and device_id=(payload->>'device_id')::uuid;
    return jsonb_build_object('ok',true);
  end if;
  raise exception 'Unknown Moments operation.';
end $$;
revoke all on function private.moments_api(text,jsonb) from public,anon,authenticated;
grant execute on function private.moments_api(text,jsonb) to authenticated;
create function public.moments_api(operation text,payload jsonb default '{}') returns jsonb
language sql security invoker set search_path='' as $$ select private.moments_api(operation,payload); $$;
revoke all on function public.moments_api(text,jsonb) from public,anon;
grant execute on function public.moments_api(text,jsonb) to authenticated;

-- Only the edge service can exchange a hashed, read-only, device-scoped widget
-- capability for a thumbnail path. The device never receives a service-role key.
create function public.moments_widget_state(widget_token text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare person uuid; result jsonb;
begin
  if length(widget_token)<>64 then return null; end if;
  select user_id into person from private.moment_widget_tokens where token_hash=encode(extensions.digest(widget_token,'sha256'),'hex') and expires_at>now();
  if person is null then return null; end if;
  select jsonb_build_object('id',p.id,'author',a.display_name,'kind',p.kind,'thumbnail_path',p.thumbnail_path,'expires_at',p.expires_at)
  into result from private.moment_posts p join private.moment_recipients r on r.post_id=p.id and r.user_id=person join private.moment_settings s on s.user_id=person join public.profiles a on a.id=p.author_id
  where p.published_at is not null and p.deleted_at is null and p.expires_at>now() and p.author_id=any(s.audience)
    and not private.moment_blocked(person,p.author_id) and not exists(select 1 from private.moment_relations x where x.owner_id=person and x.target_id=p.author_id and (hidden or muted))
  order by p.published_at desc,p.id desc limit 1;
  return jsonb_build_object('post',result);
end $$;
revoke all on function public.moments_widget_state(text) from public,anon,authenticated;
grant execute on function public.moments_widget_state(text) to service_role;

-- Private broadcasts carry IDs only. The channel policy prevents subscribing to
-- another account, and each subsequent read still passes the normal authorization.
create policy moments_own_broadcast on realtime.messages for select to authenticated
using (realtime.topic()='moments:'||(select auth.uid())::text);
create function private.moment_broadcast() returns trigger
language plpgsql security definer set search_path='' as $$
declare author uuid; person uuid;
begin
  if tg_table_name='moment_recipients' then
    select author_id into author from private.moment_posts where id=new.post_id;
    perform realtime.send(jsonb_build_object('postId',new.post_id,'kind','activity'),'change','moments:'||author,true);
    if tg_op='INSERT' then perform realtime.send(jsonb_build_object('postId',new.post_id,'kind','new'),'change','moments:'||new.user_id,true); end if;
  elsif tg_table_name='moment_relations' then
    perform realtime.send(jsonb_build_object('kind','preferences'),'change','moments:'||new.owner_id,true);
    perform realtime.send(jsonb_build_object('kind','preferences'),'change','moments:'||new.target_id,true);
  elsif new.deleted_at is distinct from old.deleted_at then
    for person in select user_id from private.moment_recipients where post_id=new.id union select new.author_id loop
      perform realtime.send(jsonb_build_object('postId',new.id,'kind','deleted'),'change','moments:'||person,true);
    end loop;
  end if;
  return new;
end $$;
revoke all on function private.moment_broadcast() from public,anon,authenticated;
create trigger moment_recipient_broadcast after insert or update on private.moment_recipients for each row execute function private.moment_broadcast();
create trigger moment_deleted_broadcast after update of deleted_at on private.moment_posts for each row execute function private.moment_broadcast();
create trigger moment_relation_broadcast after insert or update on private.moment_relations for each row execute function private.moment_broadcast();

-- Keep abandoned and deleted media cleanup retryable through the Storage API.
alter table private.moment_posts add column cleaned_at timestamptz;
create table private.moment_maintenance (id boolean primary key default true check(id), token text not null);
alter table private.moment_maintenance enable row level security;
revoke all on private.moment_maintenance from public,anon,authenticated;
insert into private.moment_maintenance(token) values(encode(extensions.gen_random_bytes(32),'hex'));
create function public.moments_cleanup(cleanup_token text,completed uuid[] default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
begin
  if not exists(select 1 from private.moment_maintenance where token=cleanup_token) then return null; end if;
  update private.moment_posts set cleaned_at=now() where id=any(completed) and (deleted_at is not null or (published_at is null and created_at<now()-interval '1 day'));
  return coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'paths',jsonb_build_array(p.media_path,p.thumbnail_path))) from
    (select * from private.moment_posts where cleaned_at is null and (deleted_at is not null or (published_at is null and created_at<now()-interval '1 day')) order by created_at limit 50) p),'[]'::jsonb);
end $$;
revoke all on function public.moments_cleanup(text,uuid[]) from public,anon,authenticated;
grant execute on function public.moments_cleanup(text,uuid[]) to service_role;
select cron.schedule('drink2-moments-media-cleanup','*/30 * * * *',
  $job$select net.http_post(url:='https://aanlrvuwtmunkbmejoeg.supabase.co/functions/v1/moments-widget',headers:=jsonb_build_object('Content-Type','application/json','x-moments-cleanup',(select token from private.moment_maintenance)),body:='{}'::jsonb,timeout_milliseconds:=30000);$job$);
