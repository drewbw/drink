-- AI bar scan (drink2 Platinum). Every scan is claimed here before the edge function calls the
-- vision model: signed in, Platinum, on the event's bar team, and under a daily cap (cost control).
create table if not exists public.ai_bar_scans (
  id bigint generated always as identity primary key,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  event_id uuid not null references public.events(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists ai_bar_scans_profile_recent on public.ai_bar_scans (profile_id, created_at desc);
create index if not exists ai_bar_scans_event on public.ai_bar_scans (event_id);
alter table public.ai_bar_scans enable row level security;

create or replace function public.claim_ai_bar_scan(target_event_id uuid)
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  me uuid := auth.uid();
  daily_limit constant int := 40;
  used int;
begin
  if me is null then
    raise exception 'Sign in to scan your bar.' using errcode = '28000';
  end if;
  if not private.is_platinum(me) then
    raise exception 'AI bar scan is a drink2 Platinum feature.' using errcode = 'P0001', hint = 'platinum_required';
  end if;
  if not private.can_manage_event(target_event_id) then
    raise exception 'Only the bar team can scan this bar.' using errcode = '42501';
  end if;
  select count(*) into used from public.ai_bar_scans
  where profile_id = me and created_at > now() - interval '24 hours';
  if used >= daily_limit then
    raise exception 'You have used today''s AI scans. Try again tomorrow.' using errcode = 'P0001', hint = 'rate_limited';
  end if;
  insert into public.ai_bar_scans (profile_id, event_id) values (me, target_event_id);
  return daily_limit - used - 1;
end $$;
grant execute on function public.claim_ai_bar_scan(uuid) to authenticated;
