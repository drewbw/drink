-- Price monitors set to "Ringtone" now ring like a call (price_ring.wav, 10 s, on the Android channel
-- drink-price-ring-v2). Android fixes a channel's sound when it is first created and only builds that bundle
-- the ringtone can play it, so each phone reports whether it can ring; the others keep the v1 bell.
-- Additive: older app versions keep calling register_device_push_token(token, device_platform) unchanged.

alter table public.device_push_tokens add column if not exists price_ringtone boolean not null default false;

create or replace function private.register_device_push_token(token text, device_platform text, price_ringtone boolean)
returns void language plpgsql security definer set search_path to '' as $function$
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if token !~ '^(ExponentPushToken|ExpoPushToken)\[[A-Za-z0-9_-]+\]$' or device_platform not in ('ios','android') then raise exception 'Invalid device registration'; end if;
  insert into public.device_push_tokens(user_id,expo_push_token,platform,price_ringtone,updated_at)
  values(auth.uid(),token,device_platform,coalesce(price_ringtone,false),now())
  on conflict(expo_push_token) do update set user_id=auth.uid(),platform=excluded.platform,price_ringtone=excluded.price_ringtone,updated_at=now();
end;
$function$;

create or replace function public.register_device_push_token(token text, device_platform text, price_ringtone boolean)
returns void language sql set search_path to '' as $function$ select private.register_device_push_token(token,device_platform,price_ringtone); $function$;

revoke all on function private.register_device_push_token(text, text, boolean) from public, anon;
revoke all on function public.register_device_push_token(text, text, boolean) from public, anon;
grant execute on function private.register_device_push_token(text, text, boolean) to authenticated;
grant execute on function public.register_device_push_token(text, text, boolean) to authenticated, service_role;

-- Push sender: ringtone price alerts use the ring (and its channel) for phones that can play it. Only the three
-- marked fragments of private.dispatch_drink2_push change; each is checked so a mismatch aborts the migration.
do $migration$
declare
  def text := pg_get_functiondef('private.dispatch_drink2_push()'::regprocedure);
  before text;
begin
  if def not like '%j record;%' then raise exception 'dispatch_drink2_push: expected j to be a record'; end if;

  before := def;
  def := replace(def,
    $a$for j in select jobs.*, coalesce(p.notification_sound, true) as audible from private.drink2_push_jobs jobs left join public.notification_preferences p on p.user_id = jobs.recipient$a$,
    $a$for j in select jobs.*, coalesce(p.notification_sound, true) as audible, coalesce(dt.price_ringtone, false) as ring_ready from private.drink2_push_jobs jobs left join public.notification_preferences p on p.user_id = jobs.recipient left join public.device_push_tokens dt on dt.expo_push_token = jobs.token$a$);
  if def = before then raise exception 'dispatch_drink2_push: job query not found'; end if;

  before := def;
  def := replace(def,
    $a$when j.kind = 'moment-reaction' then 'clink.wav' else 'bell.wav' end$a$,
    $a$when j.kind = 'moment-reaction' then 'clink.wav' when j.kind = 'price-drop' and j.ring_ready then 'price_ring.wav' else 'bell.wav' end$a$);
  if def = before then raise exception 'dispatch_drink2_push: sound choice not found'; end if;

  before := def;
  def := replace(def,
    $a$then 'drink-price-ring-v1' else 'drink-price-notification-v1' end$a$,
    $a$then case when j.ring_ready then 'drink-price-ring-v2' else 'drink-price-ring-v1' end else 'drink-price-notification-v1' end$a$);
  if def = before then raise exception 'dispatch_drink2_push: price channel not found'; end if;

  execute def;
end
$migration$;
