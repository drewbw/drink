-- The brand is always written "drink2" in lowercase. Recreates the functions whose user-facing copy (push titles/bodies, error messages, test signup name) still said "DRINK2".

CREATE OR REPLACE FUNCTION private.announce_app_release()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if new.latest_build is null then return new; end if;
  if tg_op = 'UPDATE' and new.latest_build <= coalesce(old.latest_build, 0) then return new; end if;
  insert into private.drink2_push_jobs(recipient, token, kind, payload, dedupe_key)
  select t.user_id, t.expo_push_token, 'app-update',
    jsonb_build_object(
      'title', 'drink2 update available',
      'body', left(coalesce(nullif(btrim(new.message), ''), 'A new version of drink2 is ready. Update to get the latest features.'), 200),
      'data', jsonb_build_object('notificationKind', 'app-update', 'url', new.store_url, 'version', new.version)),
    'app-update:' || new.platform || ':' || new.latest_build
  from public.device_push_tokens t
  where t.platform = new.platform
  on conflict (dedupe_key, token) do nothing;
  return new;
end $function$
;

CREATE OR REPLACE FUNCTION private.guard_elite_status()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if (select auth.uid()) is not null then
    if tg_op = 'INSERT' and new.is_elite then
      raise exception 'Elite status is managed by drink2';
    end if;
    if tg_op = 'UPDATE' and new.is_elite is distinct from old.is_elite then
      raise exception 'Elite status is managed by drink2';
    end if;
  end if;
  return new;
end;
$function$
;

CREATE OR REPLACE FUNCTION private.queue_direct_message_notification()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  insert into private.drink2_push_jobs(recipient, token, kind, payload, dedupe_key)
  select new.recipient_id, t.expo_push_token, 'direct-message',
    jsonb_build_object('title', 'drink2', 'body', 'New message',
      'data', jsonb_build_object('notificationKind', 'direct-message', 'screen', 'Chat',
        'peerId', new.sender_id, 'messageId', new.id)), 'direct-message:' || new.id
  from public.device_push_tokens t where t.user_id = new.recipient_id
  on conflict(dedupe_key, token) do nothing;
  return new;
end;
$function$
;

CREATE OR REPLACE FUNCTION private.queue_signup_test_email()
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare job uuid;
begin
  insert into private.drink2_signup_email_jobs(kind,display_name,email,handle,total_users)
  select 'test','drink2 Test User','test@example.invalid','test_signup',registered_count from private.drink2_signup_email_state
  returning id into job;
  return job;
end $function$
;

notify pgrst, 'reload schema';
