alter table public.profiles add column message_access text not null default 'on'
  check (message_access in ('on', 'friends', 'off'));

create function private.can_receive_direct_message(recipient uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select from public.profiles p
    where p.id = recipient and (
      p.message_access = 'on' or (p.message_access = 'friends' and exists (
        select from public.friendships f
        where f.user_one = least(recipient, (select auth.uid()))
          and f.user_two = greatest(recipient, (select auth.uid()))
          and f.status = 'accepted'
      ))
    )
  ) and (select auth.uid()) is not null;
$$;
revoke all on function private.can_receive_direct_message(uuid) from public, anon, authenticated;
grant execute on function private.can_receive_direct_message(uuid) to authenticated;

alter policy "Send direct messages as yourself" on public.direct_messages
with check (
  sender_id = (select auth.uid())
  and private.can_receive_direct_message(recipient_id)
  and (media_path is null or private.direct_message_upload_exists(media_path))
);

alter policy "Upload your direct message media" on storage.objects
with check (
  bucket_id = 'direct-message-media'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and case when name ~ '^[0-9a-f-]{36}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f-]{36}\.(jpg|png|webp|gif|heic|heif|avif|mp4|mov|webm|3gp)$'
    then private.can_receive_direct_message(((storage.foldername(name))[2])::uuid)
    else false end
);

create function private.queue_direct_message_notification() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into private.drink2_push_jobs(recipient, token, kind, payload, dedupe_key)
  select new.recipient_id, t.expo_push_token, 'direct-message',
    jsonb_build_object('title', 'DRINK2', 'body', 'New message',
      'data', jsonb_build_object('notificationKind', 'direct-message', 'screen', 'Chat',
        'peerId', new.sender_id, 'messageId', new.id)), 'direct-message:' || new.id
  from public.device_push_tokens t where t.user_id = new.recipient_id
  on conflict(dedupe_key, token) do nothing;
  return new;
end;
$$;
revoke all on function private.queue_direct_message_notification() from public, anon, authenticated;
create trigger queue_direct_message_notification after insert on public.direct_messages
for each row execute function private.queue_direct_message_notification();

create or replace function private.drink2_notification_allowed(person uuid, kind text) returns boolean
language sql stable security definer set search_path = '' as $$
  select case
    when kind = 'direct-message' then coalesce((select p.push_enabled from public.notification_preferences p where p.user_id = person), true)
    when kind = 'price-drop' then coalesce((select p.push_enabled and p.price_drops from public.notification_preferences p where p.user_id = person), true)
    else private.drink2_notification_allowed_before_market(person, kind)
  end;
$$;

do $$
declare
  definition text := pg_get_functiondef('private.dispatch_drink2_push()'::regprocedure);
  original text := $old$then 'bell.wav' else null end,'channelId',case when j.kind='price-drop'$old$;
  revised text := $new$then case when j.kind='direct-message' then 'bird.wav' else 'bell.wav' end else null end,'channelId',case when j.kind='direct-message' then case when j.audible then 'drink-chat-bird-v1' else 'drink-silent-v1' end when j.kind='price-drop'$new$;
begin
  if strpos(definition, original) = 0 then raise exception 'Push dispatcher sound expression changed'; end if;
  execute replace(definition, original, revised);
end;
$$;

