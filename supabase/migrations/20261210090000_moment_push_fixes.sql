-- Moments pushes were never sent: every one was marked "skipped" by the dispatcher.
--
-- 1. private.moment_push_valid took a parameter named `kind`, and private.moment_posts has a column named `kind`
--    (photo / video). Inside a SQL function a column name wins over a parameter name, so `kind = 'moment-post'`
--    compared the post's media type and was always false. Every new-moment and reaction push failed the check.
--    The parameters are now written with the function's name in front, so they can only mean the parameters.
create or replace function private.moment_push_valid(person uuid, kind text, payload jsonb) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists(
    select 1 from private.moment_posts p
    where p.id = (moment_push_valid.payload->>'postId')::uuid and p.deleted_at is null and p.expires_at > now()
      and not private.moment_blocked(moment_push_valid.person, (moment_push_valid.payload->>'actorId')::uuid)
      and not exists(
        select 1 from private.moment_relations rel
        where rel.owner_id = moment_push_valid.person and rel.target_id = (moment_push_valid.payload->>'actorId')::uuid and (rel.muted or rel.hidden))
      and (
        (moment_push_valid.kind = 'moment-post' and exists(
          select 1 from private.moment_recipients r where r.post_id = p.id and r.user_id = moment_push_valid.person))
        or (moment_push_valid.kind = 'moment-reaction' and p.author_id = moment_push_valid.person and exists(
          select 1 from private.moment_recipients r
          where r.post_id = p.id and r.user_id = (moment_push_valid.payload->>'actorId')::uuid and r.reaction is not null))));
$$;
revoke all on function private.moment_push_valid(uuid, text, jsonb) from public, anon, authenticated;

-- 2. Comment alerts ('moment-comment', added with moment comments) were queued but the dispatcher's permission check
--    did not know the kind, so it answered "not allowed" for everyone. Comments follow the "Moment reactions" switch,
--    as private.moment_comment_notify and the app already do.
create or replace function private.drink2_notification_allowed(person uuid, kind text) returns boolean
language sql stable security definer set search_path = '' as $$
  select case
    when kind = 'direct-message' then coalesce((select p.push_enabled from public.notification_preferences p where p.user_id = person), true)
    when kind = 'price-drop' then coalesce((select p.push_enabled and p.price_drops from public.notification_preferences p where p.user_id = person), true)
    when kind = 'app-update' then coalesce((select p.push_enabled from public.notification_preferences p where p.user_id = person), true)
    when kind = 'moment-comment' then coalesce((select p.push_enabled and p.moment_reactions from public.notification_preferences p where p.user_id = person), true)
    when kind in ('stay-room', 'stay-announcement', 'stay-amenity-request', 'stay-amenity-on-the-way', 'stay-amenity-delivered') then coalesce((select p.push_enabled and p.important_activity from public.notification_preferences p where p.user_id = person), true)
    else private.drink2_notification_allowed_before_market(person, kind)
  end;
$$;
