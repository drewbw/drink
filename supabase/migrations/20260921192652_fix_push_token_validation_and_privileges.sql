-- The old regex was over-escaped and rejected real Expo push tokens.
alter table public.device_push_tokens drop constraint device_push_tokens_expo_push_token_check;
alter table public.device_push_tokens add constraint device_push_tokens_expo_push_token_check
  check(expo_push_token ~ '^(ExponentPushToken|ExpoPushToken)[[][A-Za-z0-9_-]+[]]$');

-- Network dispatch is server-only; app roles use authenticated notification RPCs.
revoke usage on schema net from public,anon,authenticated;
revoke all on all functions in schema net from public,anon,authenticated;
