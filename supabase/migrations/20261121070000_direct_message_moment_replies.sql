-- A direct message can quote the moment it replies to (like a WhatsApp status reply).
-- Only a small reference is stored: id, author, kind, caption and the thumbnail path.
alter table public.direct_messages add column if not exists reply_moment jsonb;
alter table public.direct_messages drop constraint if exists direct_messages_reply_moment_check;
alter table public.direct_messages add constraint direct_messages_reply_moment_check
  check (reply_moment is null or (jsonb_typeof(reply_moment) = 'object' and octet_length(reply_moment::text) <= 2000 and (reply_moment->>'id') is not null));
grant insert (reply_moment), select (reply_moment) on public.direct_messages to authenticated;
