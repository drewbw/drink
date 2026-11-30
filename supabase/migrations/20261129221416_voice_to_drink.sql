-- Voice to drink (drink2 Platinum). Each spoken order is claimed here before the edge function asks the
-- language model to read it: signed in, Platinum, in the event, the event still running, and under a
-- daily cap (cost control). Only the claim is stored, never the words.
create table if not exists public.ai_voice_orders (
  id bigint generated always as identity primary key,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  event_id uuid not null references public.events(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists ai_voice_orders_profile_recent on public.ai_voice_orders (profile_id, created_at desc);
create index if not exists ai_voice_orders_event on public.ai_voice_orders (event_id);
alter table public.ai_voice_orders enable row level security;
revoke all on public.ai_voice_orders from anon, authenticated;

create or replace function public.claim_voice_order(target_event_id uuid)
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  me uuid := auth.uid();
  daily_limit constant int := 300;
  used int;
begin
  if me is null then
    raise exception 'Sign in to order by voice.' using errcode = '28000';
  end if;
  if not private.is_platinum(me) then
    raise exception 'Voice to drink is a drink2 Platinum feature.' using errcode = 'P0001', hint = 'platinum_required';
  end if;
  if not private.is_event_member(target_event_id) then
    raise exception 'Join this event to order.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.events e where e.id = target_event_id and e.status in ('upcoming', 'live')) then
    raise exception 'This event has finished.' using errcode = 'P0001', hint = 'event_closed';
  end if;
  select count(*) into used from public.ai_voice_orders
  where profile_id = me and created_at > now() - interval '24 hours';
  if used >= daily_limit then
    raise exception 'You have used today''s voice orders. Try again tomorrow.' using errcode = 'P0001', hint = 'rate_limited';
  end if;
  insert into public.ai_voice_orders (profile_id, event_id) values (me, target_event_id);
  return daily_limit - used - 1;
end $$;
revoke all on function public.claim_voice_order(uuid) from public, anon;
grant execute on function public.claim_voice_order(uuid) to authenticated;
