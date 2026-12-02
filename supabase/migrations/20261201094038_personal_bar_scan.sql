-- AI bar scan for your own bar at home (Mix): the same Platinum check and daily cap as an event scan, but no event.
-- Personal scans are logged with no event id and share the member's 40-a-day allowance with event scans.

alter table public.ai_bar_scans alter column event_id drop not null;

create or replace function public.claim_personal_bar_scan()
returns integer language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  daily_limit constant int := 40;
  used int;
begin
  if me is null then raise exception 'Sign in to scan your bar.' using errcode = '28000'; end if;
  if exists (select 1 from auth.users where id = me and is_anonymous) then raise exception 'Create an account to scan your bar.' using errcode = '42501'; end if;
  if not private.is_platinum(me) then
    raise exception 'AI bar scan is a drink2 Platinum feature.' using errcode = 'P0001', hint = 'platinum_required';
  end if;
  -- One member's scans are counted together, so the allowance can't be doubled by scanning at home.
  perform pg_advisory_xact_lock(hashtextextended('ai-bar-scan:' || me::text, 0));
  select count(*) into used from public.ai_bar_scans where profile_id = me and created_at > now() - interval '24 hours';
  if used >= daily_limit then
    raise exception 'You have used today''s AI scans. Try again tomorrow.' using errcode = 'P0001', hint = 'rate_limited';
  end if;
  insert into public.ai_bar_scans (profile_id, event_id) values (me, null);
  return daily_limit - used - 1;
end $$;

revoke all on function public.claim_personal_bar_scan() from public, anon;
grant execute on function public.claim_personal_bar_scan() to authenticated;
