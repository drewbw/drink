-- Google profile photos are copied into the public avatars bucket by the mirror-google-avatar
-- edge function, so they load on every network (some filtered networks block
-- lh3.googleusercontent.com). The function only replaces a photo that is still the original
-- Google URL, so a photo the member sets themselves always wins.

create or replace function private.request_google_avatar_mirror()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  begin
    perform net.http_post(
      url := 'https://aanlrvuwtmunkbmejoeg.supabase.co/functions/v1/mirror-google-avatar',
      body := jsonb_build_object('profile_id', new.id),
      headers := '{"Content-Type":"application/json"}'::jsonb,
      timeout_milliseconds := 20000
    );
  exception when others then
    -- Never block sign-up or a profile save; the scheduled sweep retries.
    null;
  end;
  return new;
end;
$$;

revoke all on function private.request_google_avatar_mirror() from public, anon, authenticated;

drop trigger if exists mirror_google_avatar on public.profiles;
create trigger mirror_google_avatar
after insert or update of avatar_url on public.profiles
for each row
when (new.avatar_url ~* '^https://lh[0-9]+\.googleusercontent\.com/')
execute function private.request_google_avatar_mirror();

-- Safety net: sweep any Google photos still waiting (network hiccups, Google rate limits).
create or replace function private.sweep_google_avatar_mirrors()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.profiles where avatar_url ~* '^https://lh[0-9]+\.googleusercontent\.com/') then
    perform net.http_post(
      url := 'https://aanlrvuwtmunkbmejoeg.supabase.co/functions/v1/mirror-google-avatar',
      body := '{}'::jsonb,
      headers := '{"Content-Type":"application/json"}'::jsonb,
      timeout_milliseconds := 60000
    );
  end if;
end;
$$;

revoke all on function private.sweep_google_avatar_mirrors() from public, anon, authenticated;

select cron.unschedule(jobid) from cron.job where jobname = 'drink2-google-avatar-mirror';
select cron.schedule('drink2-google-avatar-mirror', '*/5 * * * *', $$select private.sweep_google_avatar_mirrors()$$);
