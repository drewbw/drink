-- Everyone means signed-in app users. Existing posts remain friends-only.
-- Public delivery never fans notifications out to the whole app.
alter table private.moment_posts add column audience text not null default 'friends' check(audience in ('friends','everyone'));
create index moment_posts_everyone_idx on private.moment_posts(published_at desc,id desc) where audience='everyone' and published_at is not null and deleted_at is null;
-- Interaction rows do not imply a delivery, unread badge, notification or widget grant.
alter table private.moment_recipients add column delivered boolean not null default true;
alter table private.moment_relations add column blocked_at timestamptz;
update private.moment_relations set blocked_at=now() where blocked;
create function private.moment_block_time() returns trigger language plpgsql set search_path='' as $$
begin
  if not new.blocked then new.blocked_at:=null;
  elsif tg_op='INSERT' then new.blocked_at:=now();
  elsif not old.blocked then new.blocked_at:=now();
  else new.blocked_at:=coalesce(old.blocked_at,now()); end if;
  return new;
end $$;
revoke all on function private.moment_block_time() from public,anon,authenticated;
create trigger moment_block_time before insert or update on private.moment_relations for each row execute function private.moment_block_time();

create or replace function private.moment_readable(target uuid,person uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select person is not null and exists(
    select 1 from private.moment_posts p where p.id=target and p.deleted_at is null and
      (p.author_id=person or (p.published_at is not null and p.expires_at>now() and
        (exists(select 1 from private.moment_recipients r where r.post_id=p.id and r.user_id=person and r.delivered)
         or (p.audience='everyone' and exists(select 1 from public.profiles where id=person)
           and not exists(select 1 from private.moment_relations x where x.blocked and x.blocked_at<=p.published_at
             and ((x.owner_id=person and x.target_id=p.author_id) or (x.owner_id=p.author_id and x.target_id=person))))))));
$$;
revoke all on function private.moment_readable(uuid,uuid) from public,anon,authenticated;

CREATE OR REPLACE FUNCTION private.moments_api(operation text, payload jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    return to_jsonb(prefs)-'user_id'||jsonb_build_object('eligible_friends',coalesce((select jsonb_agg(case when f.user_one=actor then f.user_two else f.user_one end) from public.friendships f where f.status='accepted' and (f.user_one=actor or f.user_two=actor) and not private.moment_blocked(actor,case when f.user_one=actor then f.user_two else f.user_one end)),'[]'::jsonb),'relations',coalesce((select jsonb_agg(to_jsonb(r)-'owner_id') from private.moment_relations r where owner_id=actor),'[]'::jsonb),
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
    chosen:=coalesce(payload->>'audience','friends');
    if chosen not in ('friends','everyone') then raise exception 'Choose a valid audience.'; end if;
    if chosen='everyone' then
      select coalesce(array_agg(distinct case when f.user_one=actor then f.user_two else f.user_one end),'{}'::uuid[]) into people
      from public.friendships f where f.status='accepted' and (f.user_one=actor or f.user_two=actor)
        and not private.moment_blocked(actor,case when f.user_one=actor then f.user_two else f.user_one end);
    else
      if coalesce(jsonb_typeof(payload->'recipients'),'null')<>'array' then raise exception 'Choose between 1 and 500 friends.'; end if;
      if jsonb_array_length(payload->'recipients') not between 1 and 500 then raise exception 'Choose between 1 and 500 friends.'; end if;
      select array_agg(distinct x::uuid) into people from jsonb_array_elements_text(payload->'recipients') x;
      if exists(select 1 from unnest(people) u where not private.moment_friend(actor,u)) then raise exception 'Someone in your audience is no longer available. Review your friends.'; end if;
    end if;
    -- Metadata belongs to the Storage service. Verify objects exist before exposing a post.
    select metadata into media from storage.objects where bucket_id='moments' and name=saved.media_path;
    select metadata into thumb from storage.objects where bucket_id='moments' and name=saved.thumbnail_path;
    if media is null or thumb is null then raise exception 'Upload is incomplete. Please retry.'; end if;
    if coalesce((media.metadata->>'size')::bigint,0)<>saved.bytes or coalesce(media.metadata->>'mimetype','')<>saved.mime or coalesce(thumb.metadata->>'mimetype','')<>'image/jpeg' then raise exception 'Uploaded media does not match this draft.'; end if;
    if coalesce((thumb.metadata->>'size')::bigint,0) not between 1 and 2097152 then raise exception 'Thumbnail is too large.'; end if;
    if char_length(coalesce(payload->>'caption',''))>120 then raise exception 'Keep your caption under 120 characters.'; end if;
    update private.moment_posts set audience=chosen,caption=btrim(coalesce(payload->>'caption','')),preset=coalesce(payload->>'preset','custom'),published_at=now(),expires_at=now()+interval '48 hours' where id=post returning * into saved;
    insert into private.moment_recipients(post_id,user_id) select post,u from unnest(people) u;
    if saved.audience='friends' then update private.moment_settings set audience=people where user_id=actor; end if;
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
    update private.drink2_push_jobs as jobs set status='skipped',updated_at=now() where jobs.payload->'data'->>'postId'=post::text and kind in ('moment-post','moment-reaction') and status in ('pending','retry');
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
      if saved.audience='everyone' then insert into private.moment_recipients(post_id,user_id,delivered) values(post,actor,false) on conflict do nothing; end if;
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
    return jsonb_build_object('streak',streak,'posted_today',latest=local_day,'timezone',prefs.timezone,'public_latest',
      (select p.id from private.moment_posts p where p.audience='everyone' and p.author_id<>actor and p.published_at is not null and p.deleted_at is null and p.expires_at>now()
        and private.moment_readable(p.id,actor) and not exists(select 1 from private.moment_relations x where x.owner_id=actor and x.target_id=p.author_id and (hidden or blocked))
        order by p.published_at desc,p.id desc limit 1),'unseen',
      (select count(*) from private.moment_recipients r join private.moment_posts p on p.id=r.post_id where r.user_id=actor and r.delivered and r.seen_at is null and p.published_at is not null and p.deleted_at is null and p.expires_at>now() and not exists(select 1 from private.moment_relations x where x.owner_id=actor and x.target_id=p.author_id and (hidden or blocked))));
  elsif operation='feed' then
    mode:=coalesce(payload->>'mode','friends');
    if mode not in ('friends','everyone','mine','archive') then raise exception 'Unknown feed.'; end if;
    select coalesce(jsonb_agg(q.item order by q.published_at desc,q.id desc),'[]') into rows from (
      select p.id,p.published_at,jsonb_build_object('id',p.id,'author_id',p.author_id,'author_name',a.display_name,'avatar_url',a.avatar_url,
        'audience',p.audience,'kind',p.kind,'media_path',p.media_path,'thumbnail_path',p.thumbnail_path,'caption',p.caption,'preset',p.preset,'published_at',p.published_at,'expires_at',p.expires_at,'duration',p.duration,
        'my_reaction',r.reaction,'seen_at',r.seen_at,'is_mine',p.author_id=actor,'can_react',p.author_id<>actor and not private.moment_blocked(actor,p.author_id),
        'view_count',case when p.author_id=actor then (select count(*) from private.moment_recipients where post_id=p.id and seen_at is not null) else null end,
        'reaction_count',case when p.author_id=actor then (select count(*) from private.moment_recipients where post_id=p.id and reaction is not null) else null end) item
      from private.moment_posts p join public.profiles a on a.id=p.author_id left join private.moment_recipients r on r.post_id=p.id and r.user_id=actor
      where p.deleted_at is null and p.published_at is not null and
        (case when mode='archive' then p.author_id=actor and p.expires_at<=now() when mode='mine' then p.author_id=actor and p.expires_at>now() when mode='everyone' then p.audience='everyone' and p.expires_at>now() and private.moment_readable(p.id,actor) and not exists(select 1 from private.moment_relations x where x.owner_id=actor and x.target_id=p.author_id and (hidden or blocked)) else (r.user_id=actor and r.delivered or (payload ? 'post_id' and private.moment_readable(p.id,actor))) and p.expires_at>now() and (payload ? 'post_id' or not exists(select 1 from private.moment_relations x where x.owner_id=actor and x.target_id=p.author_id and (hidden or blocked))) end)
        and (not (payload ? 'cursor_time') or (p.published_at,p.id)<((payload->>'cursor_time')::timestamptz,(payload->>'cursor_id')::uuid))
        and (not (payload ? 'post_id') or p.id=(payload->>'post_id')::uuid)
      order by p.published_at desc,p.id desc limit 21
    ) q;
    return jsonb_build_object('posts',rows,'user_id',actor);
  elsif operation='widget-token' then
    target:=(payload->>'device_id')::uuid;
    token:=encode(extensions.gen_random_bytes(32),'hex');
    insert into private.moment_widget_tokens(token_hash,user_id,device_id,session_id) values(encode(extensions.digest(token,'sha256'),'hex'),actor,target,(auth.jwt()->>'session_id')::uuid)
    on conflict(user_id,device_id) do update set token_hash=excluded.token_hash,expires_at=now()+interval '90 days',session_id=excluded.session_id;
    return jsonb_build_object('token',token);
  elsif operation='widget-revoke' then
    delete from private.moment_widget_tokens where user_id=actor and device_id=(payload->>'device_id')::uuid;
    return jsonb_build_object('ok',true);
  end if;
  raise exception 'Unknown Moments operation.';
end $function$;

CREATE OR REPLACE FUNCTION private.moment_broadcast()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare author uuid; person uuid;
begin
  if tg_table_name='moment_recipients' then
    select author_id into author from private.moment_posts where id=new.post_id;
    perform realtime.send(jsonb_build_object('postId',new.post_id,'kind','activity'),'change','moments:'||author,true);
    if tg_op='INSERT' and new.delivered then perform realtime.send(jsonb_build_object('postId',new.post_id,'kind','new'),'change','moments:'||new.user_id,true); end if;
  elsif tg_table_name='moment_relations' then
    perform realtime.send(jsonb_build_object('kind','preferences'),'change','moments:'||new.owner_id,true);
    perform realtime.send(jsonb_build_object('kind','preferences'),'change','moments:'||new.target_id,true);
  elsif new.deleted_at is distinct from old.deleted_at then
    for person in select user_id from private.moment_recipients where post_id=new.id union select new.author_id loop
      perform realtime.send(jsonb_build_object('postId',new.id,'kind','deleted'),'change','moments:'||person,true);
    end loop;
  end if;
  return new;
end $function$;
