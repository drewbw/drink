-- When a new DRINK2 build is published (app_release_policy.latest_build goes up), every device on
-- that platform gets a push with the notification bell. Respects each person's push setting.
create or replace function private.drink2_notification_allowed(person uuid, kind text)
 returns boolean language sql stable security definer set search_path to '' as $function$
  select case
    when kind = 'direct-message' then coalesce((select p.push_enabled from public.notification_preferences p where p.user_id = person), true)
    when kind = 'price-drop' then coalesce((select p.push_enabled and p.price_drops from public.notification_preferences p where p.user_id = person), true)
    when kind = 'app-update' then coalesce((select p.push_enabled from public.notification_preferences p where p.user_id = person), true)
    else private.drink2_notification_allowed_before_market(person, kind)
  end;
$function$;

create or replace function private.announce_app_release() returns trigger language plpgsql security definer set search_path to '' as $function$
begin
  if new.latest_build is null then return new; end if;
  if tg_op = 'UPDATE' and new.latest_build <= coalesce(old.latest_build, 0) then return new; end if;
  insert into private.drink2_push_jobs(recipient, token, kind, payload, dedupe_key)
  select t.user_id, t.expo_push_token, 'app-update',
    jsonb_build_object(
      'title', 'DRINK2 update available',
      'body', left(coalesce(nullif(btrim(new.message), ''), 'A new version of DRINK2 is ready. Update to get the latest features.'), 200),
      'data', jsonb_build_object('notificationKind', 'app-update', 'url', new.store_url, 'version', new.version)),
    'app-update:' || new.platform || ':' || new.latest_build
  from public.device_push_tokens t
  where t.platform = new.platform
  on conflict (dedupe_key, token) do nothing;
  return new;
end $function$;

drop trigger if exists announce_app_release on public.app_release_policy;
create trigger announce_app_release after insert or update of latest_build on public.app_release_policy
  for each row execute function private.announce_app_release();
