-- A never-sent alert skipped during undo may be queued again when the drink is made ready again.
-- Accepted/sent messages retain their dedupe key and are never reset by a repeated completion.
create or replace function private.enqueue_drink2_push(person uuid,kind text,title text,body text,data jsonb,dedupe text)
returns void language plpgsql security definer set search_path='' as $$
begin
  if person is null or not private.drink2_notification_allowed(person,kind) then return; end if;
  insert into private.drink2_push_jobs as jobs(recipient,token,kind,payload,dedupe_key)
  select person,t.expo_push_token,kind,jsonb_build_object('title',left(title,100),'body',left(body,200),'data',data||jsonb_build_object('notificationKind',kind)),dedupe
  from public.device_push_tokens t where t.user_id=person
  on conflict(dedupe_key,token) do update set status='pending',payload=excluded.payload,available_at=now(),updated_at=now()
  where jobs.kind='drink-ready' and jobs.status='skipped' and jobs.attempts=0;
end $$;
