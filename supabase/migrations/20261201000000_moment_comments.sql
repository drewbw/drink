-- Moment comments: public comments on a moment, seen by exactly that moment's audience (its author and everyone
-- the moment is shared with, per private.moment_readable). One level of replies (Instagram-style: replying to a
-- reply stays in the same thread and names the person), one emoji reaction per person per comment, reports,
-- live updates over a private broadcast topic per moment, and notifications to the author / the person replied to.

create table private.moment_comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references private.moment_posts(id) on delete cascade,
  author_id uuid not null references public.profiles(id) on delete cascade,
  -- The top-level comment this reply sits under (null for a top-level comment).
  parent_id uuid references private.moment_comments(id) on delete cascade,
  -- The exact comment being answered (a reply to a reply names that person).
  reply_to_id uuid references private.moment_comments(id) on delete set null,
  body text not null,
  created_at timestamptz not null default now(),
  -- A deleted comment that still has replies stays as an empty placeholder so the thread holds together.
  deleted_at timestamptz,
  constraint moment_comments_body check ((deleted_at is null and char_length(body) between 1 and 500) or (deleted_at is not null and body = ''))
);
create index moment_comments_post_idx on private.moment_comments (post_id, created_at);
create index moment_comments_parent_idx on private.moment_comments (parent_id) where parent_id is not null;
create index moment_comments_reply_to_idx on private.moment_comments (reply_to_id) where reply_to_id is not null;
create index moment_comments_author_idx on private.moment_comments (author_id, created_at desc);

create table private.moment_comment_reactions (
  comment_id uuid not null references private.moment_comments(id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  post_id uuid not null references private.moment_posts(id) on delete cascade,
  emoji text not null check (private.moment_emoji(emoji)),
  created_at timestamptz not null default now(),
  primary key (comment_id, profile_id)
);
create index moment_comment_reactions_profile_idx on private.moment_comment_reactions (profile_id);
create index moment_comment_reactions_post_idx on private.moment_comment_reactions (post_id);

create table private.moment_comment_reports (
  comment_id uuid not null references private.moment_comments(id) on delete cascade,
  reporter_id uuid not null references public.profiles(id) on delete cascade,
  reason text not null check (char_length(reason) between 1 and 80),
  created_at timestamptz not null default now(),
  primary key (comment_id, reporter_id)
);

alter table private.moment_comments enable row level security;
alter table private.moment_comment_reactions enable row level security;
alter table private.moment_comment_reports enable row level security;
revoke all on private.moment_comments, private.moment_comment_reactions, private.moment_comment_reports from public, anon, authenticated;

-- One comment as the app shows it.
create or replace function private.moment_comment_json(c private.moment_comments, actor uuid, post_author uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', c.id, 'post_id', c.post_id, 'parent_id', c.parent_id,
    'reply_to_name', (select coalesce(nullif(p.display_name, ''), p.handle) from private.moment_comments r join public.profiles p on p.id = r.author_id
                      where r.id = c.reply_to_id and r.parent_id is not null and r.author_id <> c.author_id),
    'author_id', c.author_id,
    'author_name', coalesce(nullif(a.display_name, ''), a.handle, 'drink2 member'),
    'avatar_url', a.avatar_url,
    'body', c.body, 'created_at', c.created_at, 'deleted', c.deleted_at is not null,
    'mine', c.author_id = actor, 'by_author', c.author_id = post_author,
    'can_delete', c.deleted_at is null and (c.author_id = actor or post_author = actor),
    'reactions', coalesce((select jsonb_object_agg(t.emoji, t.n) from (
      select x.emoji, count(*) as n from private.moment_comment_reactions x where x.comment_id = c.id group by x.emoji) t), '{}'::jsonb),
    'reaction_count', (select count(*) from private.moment_comment_reactions x where x.comment_id = c.id),
    'my_reaction', (select x.emoji from private.moment_comment_reactions x where x.comment_id = c.id and x.profile_id = actor))
  from public.profiles a where a.id = c.author_id;
$$;

-- Notifications for comments, replies and reactions on comments. Follows the Moments rules: nothing to or from
-- someone blocked, muted or hidden, and the "Moment reactions" switch covers comments too.
create or replace function private.moment_comment_notify(person uuid, post uuid, actor uuid, comment uuid, heading text, detail text, dedupe text)
returns void language plpgsql security definer set search_path = '' as $$
declare enabled boolean; payload jsonb;
begin
  if person is null or person = actor then return; end if;
  if private.moment_blocked(person, actor) or exists (select 1 from private.moment_relations where owner_id = person and target_id = actor and (muted or hidden)) then return; end if;
  -- They must still be able to see the moment (it hasn't expired or been taken back).
  if not private.moment_readable(post, person) then return; end if;
  enabled := coalesce((select push_enabled and moment_reactions from public.notification_preferences where user_id = person), true);
  payload := jsonb_build_object('screen', 'Moments', 'postId', post, 'actorId', actor, 'notificationKind', 'moment-comment', 'comments', true, 'commentId', comment,
    'ownPost', exists (select 1 from private.moment_posts where id = post and author_id = person));
  insert into public.activity_notifications (recipient, kind, title, body, data, dedupe_key)
  values (person, 'moment-comment', left(heading, 100), left(detail, 200), payload, dedupe)
  on conflict (recipient, dedupe_key) do nothing;
  if not enabled then return; end if;
  insert into private.drink2_push_jobs (recipient, token, kind, payload, dedupe_key)
  select person, t.expo_push_token, 'moment-comment', jsonb_build_object('title', left(heading, 100), 'body', left(detail, 200), 'data', payload), dedupe
  from public.device_push_tokens t where t.user_id = person
  on conflict (dedupe_key, token) do nothing;
end $$;

create or replace function public.moment_comment_api(operation text, payload jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  post uuid;
  saved private.moment_posts;
  target private.moment_comments;
  parent private.moment_comments;
  created private.moment_comments;
  ids uuid[];
  clean text;
  reaction text;
  actor_name text;
begin
  if actor is null then raise exception 'Please sign in again.' using errcode = '42501'; end if;
  if jsonb_typeof(payload) <> 'object' or octet_length(payload::text) > 16384 then raise exception 'Invalid request.'; end if;

  -- How many comments each of these moments has (for the counts on the feed).
  if operation = 'counts' then
    if jsonb_typeof(payload->'ids') <> 'array' or jsonb_array_length(payload->'ids') > 60 then raise exception 'Invalid request.'; end if;
    select coalesce(array_agg(x::uuid), '{}') into ids from jsonb_array_elements_text(payload->'ids') x;
    return coalesce((
      select jsonb_object_agg(p.id, (select count(*) from private.moment_comments c
        where c.post_id = p.id and c.deleted_at is null and (c.author_id = actor or not private.moment_blocked(actor, c.author_id))))
      from private.moment_posts p where p.id = any(ids) and private.moment_readable(p.id, actor)
    ), '{}'::jsonb);
  end if;

  post := nullif(payload->>'id', '')::uuid;

  if operation = 'list' then
    if post is null or not private.moment_readable(post, actor) then raise exception 'This moment has expired or is unavailable.' using errcode = '42501'; end if;
    select * into saved from private.moment_posts where id = post;
    return jsonb_build_object(
      'comments', coalesce((
        select jsonb_agg(private.moment_comment_json(c, actor, saved.author_id) order by c.created_at)
        from private.moment_comments c
        where c.id in (select v.id from private.moment_comments v
          where v.post_id = post
            and (v.author_id = actor or not private.moment_blocked(actor, v.author_id))
            -- A deleted comment only stays while replies still hang off it.
            and (v.deleted_at is null or exists (select 1 from private.moment_comments r where r.parent_id = v.id and r.deleted_at is null))
          order by v.created_at desc limit 500)
      ), '[]'::jsonb),
      'post_author', saved.author_id,
      'can_comment', saved.deleted_at is null and saved.published_at is not null and saved.expires_at > now() and not private.moment_blocked(actor, saved.author_id));

  elsif operation = 'add' then
    if post is null or not private.moment_readable(post, actor) then raise exception 'This moment has expired or is unavailable.' using errcode = '42501'; end if;
    select * into saved from private.moment_posts where id = post;
    if saved.published_at is null or saved.expires_at <= now() then raise exception 'This moment has expired.'; end if;
    if private.moment_blocked(actor, saved.author_id) then raise exception 'Commenting is unavailable.' using errcode = '42501'; end if;
    clean := btrim(regexp_replace(coalesce(payload->>'body', ''), '\s+\n', E'\n', 'g'));
    clean := regexp_replace(clean, '\n{3,}', E'\n\n', 'g');
    if char_length(clean) = 0 then raise exception 'Write a comment first.'; end if;
    if char_length(clean) > 500 then raise exception 'Comments can be up to 500 characters.'; end if;
    -- Pace: a burst of comments, or a flood on one moment, is turned away.
    if (select count(*) from private.moment_comments where author_id = actor and created_at > now() - interval '1 minute') >= 10 then
      raise exception 'You’re commenting fast. Try again in a moment.';
    end if;
    if (select count(*) from private.moment_comments where author_id = actor and post_id = post) >= 200 then
      raise exception 'That’s a lot of comments on one moment.';
    end if;
    if nullif(payload->>'parent', '') is not null then
      select * into parent from private.moment_comments where id = (payload->>'parent')::uuid and post_id = post;
      if not found or parent.deleted_at is not null then raise exception 'That comment was deleted.'; end if;
      if private.moment_blocked(actor, parent.author_id) then raise exception 'Replying is unavailable.' using errcode = '42501'; end if;
    end if;
    insert into private.moment_comments (post_id, author_id, parent_id, reply_to_id, body)
    values (post, actor, case when parent.id is null then null else coalesce(parent.parent_id, parent.id) end, parent.id, clean)
    returning * into created;

    select coalesce(nullif(display_name, ''), handle, 'Someone') into actor_name from public.profiles where id = actor;
    -- The author hears about every comment; whoever was replied to hears about the reply (once, not twice).
    perform private.moment_comment_notify(saved.author_id, post, actor, created.id,
      case when parent.id is null then actor_name || ' commented on your moment' else actor_name || ' replied in your moment' end,
      clean, 'moment-comment:' || created.id || ':author');
    if parent.id is not null and parent.author_id <> saved.author_id then
      perform private.moment_comment_notify(parent.author_id, post, actor, created.id, actor_name || ' replied to your comment', clean,
        'moment-comment:' || created.id || ':reply');
    end if;
    return private.moment_comment_json(created, actor, saved.author_id);

  elsif operation = 'delete' then
    select * into target from private.moment_comments where id = nullif(payload->>'comment', '')::uuid;
    if not found then return jsonb_build_object('ok', true); end if;
    select * into saved from private.moment_posts where id = target.post_id;
    if target.author_id <> actor and saved.author_id <> actor then raise exception 'You can only delete your own comments.' using errcode = '42501'; end if;
    if target.parent_id is null and exists (select 1 from private.moment_comments r where r.parent_id = target.id and r.deleted_at is null) then
      -- Keep the thread: the comment becomes an empty placeholder and its reactions go.
      update private.moment_comments set deleted_at = now(), body = '' where id = target.id;
      delete from private.moment_comment_reactions where comment_id = target.id;
    else
      delete from private.moment_comments where id = target.id;
      -- The last reply under a deleted comment takes the placeholder with it.
      if target.parent_id is not null then
        delete from private.moment_comments p where p.id = target.parent_id and p.deleted_at is not null
          and not exists (select 1 from private.moment_comments r where r.parent_id = p.id and r.deleted_at is null);
      end if;
    end if;
    return jsonb_build_object('ok', true);

  elsif operation = 'react' then
    select * into target from private.moment_comments where id = nullif(payload->>'comment', '')::uuid;
    if not found or target.deleted_at is not null then raise exception 'That comment was deleted.'; end if;
    if not private.moment_readable(target.post_id, actor) then raise exception 'This moment has expired or is unavailable.' using errcode = '42501'; end if;
    if private.moment_blocked(actor, target.author_id) then raise exception 'Reacting is unavailable.' using errcode = '42501'; end if;
    select * into saved from private.moment_posts where id = target.post_id;
    reaction := nullif(btrim(coalesce(payload->>'emoji', '')), '');
    if reaction is null then
      delete from private.moment_comment_reactions where comment_id = target.id and profile_id = actor;
    else
      if not private.moment_emoji(reaction) then raise exception 'Choose an emoji.'; end if;
      insert into private.moment_comment_reactions (comment_id, profile_id, post_id, emoji) values (target.id, actor, target.post_id, reaction)
      on conflict (comment_id, profile_id) do update set emoji = excluded.emoji, created_at = now();
      select coalesce(nullif(display_name, ''), handle, 'Someone') into actor_name from public.profiles where id = actor;
      perform private.moment_comment_notify(target.author_id, target.post_id, actor, target.id,
        actor_name || ' reacted ' || reaction || ' to your comment', target.body, 'moment-comment-reaction:' || target.id || ':' || actor);
    end if;
    return private.moment_comment_json(target, actor, saved.author_id);

  elsif operation = 'report' then
    select * into target from private.moment_comments where id = nullif(payload->>'comment', '')::uuid;
    if not found or not private.moment_readable(target.post_id, actor) then raise exception 'That comment is unavailable.'; end if;
    clean := left(btrim(coalesce(payload->>'reason', '')), 80);
    if clean = '' then raise exception 'Choose a reason.'; end if;
    insert into private.moment_comment_reports (comment_id, reporter_id, reason) values (target.id, actor, clean) on conflict do nothing;
    return jsonb_build_object('ok', true);
  end if;
  raise exception 'Unknown comment action.';
end $$;

-- Live updates: everyone looking at a moment's comments listens on moment-comments:<post id>; only people who can
-- see that moment may subscribe. The author's own moments topic also hears, so their counts refresh.
create or replace function private.moment_comment_topic_readable(topic text)
returns boolean language sql stable security definer set search_path = '' as $$
  -- The name is checked before it is read as a moment id (a CASE guarantees the order).
  select case when topic ~ '^moment-comments:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    then private.moment_readable(substr(topic, 17)::uuid, (select auth.uid())) else false end;
$$;

create or replace function private.moment_comment_broadcast()
returns trigger language plpgsql security definer set search_path = '' as $$
declare post uuid := coalesce(new.post_id, old.post_id); author uuid;
begin
  perform realtime.send(jsonb_build_object('postId', post, 'kind', 'comments'), 'change', 'moment-comments:' || post, true);
  if tg_table_name = 'moment_comments' then
    select author_id into author from private.moment_posts where id = post;
    if author is not null then perform realtime.send(jsonb_build_object('postId', post, 'kind', 'comments'), 'change', 'moments:' || author, true); end if;
  end if;
  return null;
end $$;

create trigger moment_comment_broadcast after insert or update or delete on private.moment_comments
  for each row execute function private.moment_comment_broadcast();
create trigger moment_comment_reaction_broadcast after insert or update or delete on private.moment_comment_reactions
  for each row execute function private.moment_comment_broadcast();

create policy moment_comments_broadcast on realtime.messages for select to authenticated
  using (private.moment_comment_topic_readable((select realtime.topic())));

revoke all on function private.moment_comment_json(private.moment_comments, uuid, uuid), private.moment_comment_notify(uuid, uuid, uuid, uuid, text, text, text),
  private.moment_comment_broadcast() from public, anon, authenticated;
revoke all on function private.moment_comment_topic_readable(text) from public, anon;
grant execute on function private.moment_comment_topic_readable(text) to authenticated;
revoke all on function public.moment_comment_api(text, jsonb) from public, anon;
grant execute on function public.moment_comment_api(text, jsonb) to authenticated;
