-- Referral program: every 5 friends who join with your code earns 7 days of drink2 Platinum.

create table public.referral_codes (
  profile_id uuid primary key references public.profiles(id) on delete cascade,
  code text not null unique check (code ~ '^[A-Z2-9]{6}$'),
  created_at timestamptz not null default now()
);

create table public.referrals (
  referred_id uuid primary key references public.profiles(id) on delete cascade,
  referrer_id uuid not null references public.profiles(id) on delete cascade,
  code text not null,
  created_at timestamptz not null default now(),
  constraint referrals_not_self check (referred_id <> referrer_id)
);
create index referrals_referrer_idx on public.referrals(referrer_id, created_at desc);

create table public.referral_rewards (
  id bigint generated always as identity primary key,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  milestone integer not null check (milestone > 0 and milestone % 5 = 0),
  days integer not null default 7 check (days > 0),
  granted_at timestamptz not null default now(),
  unique (profile_id, milestone)
);

-- Platinum time earned from referrals, kept apart from the store-managed membership row
-- (the RevenueCat webhook owns platinum_memberships and would overwrite anything stored there).
create table private.referral_platinum (
  profile_id uuid primary key references public.profiles(id) on delete cascade,
  until timestamptz not null,
  updated_at timestamptz not null default now()
);

alter table public.referral_codes enable row level security;
alter table public.referrals enable row level security;
alter table public.referral_rewards enable row level security;
alter table private.referral_platinum enable row level security;
revoke all on public.referral_codes, public.referrals, public.referral_rewards from anon, authenticated;
revoke all on private.referral_platinum from anon, authenticated;

create or replace function private.referral_code_for(target uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare
  found_code text;
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  attempt integer := 0;
begin
  select code into found_code from public.referral_codes where profile_id = target;
  if found_code is not null then return found_code; end if;
  loop
    attempt := attempt + 1;
    found_code := '';
    for i in 1..6 loop
      found_code := found_code || substr(alphabet, 1 + floor(random() * length(alphabet))::integer, 1);
    end loop;
    begin
      insert into public.referral_codes(profile_id, code) values (target, found_code);
      return found_code;
    exception when unique_violation then
      select code into found_code from public.referral_codes where profile_id = target;
      if found_code is not null then return found_code; end if;
      if attempt > 20 then raise exception 'Could not create a referral code'; end if;
    end;
  end loop;
end $$;

-- Grants 7 days for every 5 referrals not yet rewarded. Milestones are unique, so a referral
-- that is deleted and replaced never pays out twice.
create or replace function private.settle_referral_rewards(target uuid)
returns integer language plpgsql security definer set search_path = '' as $$
declare total integer; granted integer := 0; m integer;
begin
  perform pg_advisory_xact_lock(hashtextextended(target::text, 76290301));
  select count(*) into total from public.referrals where referrer_id = target;
  for m in select generate_series(5, (total / 5) * 5, 5) loop
    insert into public.referral_rewards(profile_id, milestone, days) values (target, m, 7)
    on conflict (profile_id, milestone) do nothing;
    if found then
      insert into private.referral_platinum(profile_id, until) values (target, now() + interval '7 days')
      on conflict (profile_id) do update
        set until = greatest(referral_platinum.until, now()) + interval '7 days', updated_at = now();
      granted := granted + 1;
    end if;
  end loop;
  return granted;
end $$;

create or replace function private.referral_push(person uuid, title text, body text, dedupe text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not coalesce((select p.push_enabled from public.notification_preferences p where p.user_id = person), true) then return; end if;
  insert into private.drink2_push_jobs(recipient, token, kind, payload, dedupe_key)
  select person, t.expo_push_token, 'referral',
    jsonb_build_object('title', left(title, 100), 'body', left(body, 200), 'data', jsonb_build_object('notificationKind', 'referral', 'screen', 'Home')),
    dedupe
  from public.device_push_tokens t where t.user_id = person
  on conflict (dedupe_key, token) do nothing;
end $$;

create or replace function public.get_my_referrals()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  account auth.users%rowtype;
  total integer;
  earned integer;
  until_at timestamptz;
begin
  if me is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  select * into account from auth.users where id = me;
  if account.is_anonymous then raise exception 'Create an account to invite friends' using errcode = '42501', hint = 'account_required'; end if;
  select count(*) into total from public.referrals where referrer_id = me;
  select coalesce(sum(days), 0) into earned from public.referral_rewards where profile_id = me;
  select until into until_at from private.referral_platinum where profile_id = me;
  return jsonb_build_object(
    'code', private.referral_code_for(me),
    'count', total,
    'goal', 5,
    'progress', total % 5,
    'days_earned', earned,
    'platinum_until', case when until_at > now() then until_at else null end,
    'can_redeem', not exists (select 1 from public.referrals where referred_id = me) and account.created_at > now() - interval '14 days'
  );
end $$;

-- Called by a new account (within 14 days of signing up) with a friend's code.
create or replace function public.redeem_referral(referral_code text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  account auth.users%rowtype;
  clean text := upper(regexp_replace(coalesce(referral_code, ''), '[^A-Za-z0-9]', '', 'g'));
  owner uuid;
  owner_name text;
  total integer;
  granted integer;
  my_name text;
begin
  if me is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  select * into account from auth.users where id = me;
  if account.is_anonymous then raise exception 'Create an account first.' using errcode = '42501', hint = 'account_required'; end if;
  if clean !~ '^[A-Z2-9]{6}$' then raise exception 'That code doesn''t look right.' using hint = 'invalid_code'; end if;
  select profile_id into owner from public.referral_codes where code = clean;
  if owner is null then raise exception 'We couldn''t find that code.' using hint = 'invalid_code'; end if;
  if owner = me then raise exception 'That''s your own code.' using hint = 'own_code'; end if;
  if exists (select 1 from public.referrals where referred_id = me) then raise exception 'You''ve already used a referral code.' using hint = 'already_referred'; end if;
  if account.created_at < now() - interval '14 days' then raise exception 'Referral codes are for new accounts.' using hint = 'too_late'; end if;
  -- A pair can't refer each other back and forth.
  if exists (select 1 from public.referrals where referred_id = owner and referrer_id = me) then raise exception 'You invited this person.' using hint = 'circular'; end if;
  insert into public.referrals(referred_id, referrer_id, code) values (me, owner, clean);
  granted := private.settle_referral_rewards(owner);
  select count(*) into total from public.referrals where referrer_id = owner;
  select coalesce(nullif(display_name, ''), handle, 'A friend') into my_name from public.profiles where id = me;
  select coalesce(nullif(display_name, ''), handle) into owner_name from public.profiles where id = owner;
  if granted > 0 then
    perform private.referral_push(owner, 'You earned 7 days of Platinum', split_part(my_name, ' ', 1) || ' joined with your code. Enjoy Platinum on us.', 'referral-reward:' || owner || ':' || total);
  else
    perform private.referral_push(owner, split_part(my_name, ' ', 1) || ' joined with your code', (5 - total % 5) || ' more for 7 days of Platinum.', 'referral-join:' || owner || ':' || me);
  end if;
  return jsonb_build_object('ok', true, 'referrer', split_part(coalesce(owner_name, 'your friend'), ' ', 1));
end $$;

-- Platinum is active from the store membership OR from referral time.
create or replace function private.is_platinum(target uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.platinum_memberships m
    where m.profile_id = target and m.status <> 'expired' and (m.expires_at is null or m.expires_at > now())
  ) or exists (
    select 1 from private.referral_platinum r where r.profile_id = target and r.until > now()
  );
$$;

create or replace function public.get_my_platinum()
returns table(active boolean, status text, store text, expires_at timestamptz, show_badge boolean)
language sql stable security definer set search_path = '' as $$
  with me as (
    select p.id, p.show_platinum_badge, m.status as m_status, m.store as m_store, m.expires_at as m_expires,
      (m.profile_id is not null and m.status <> 'expired' and (m.expires_at is null or m.expires_at > now())) as paid,
      case when r.until > now() then r.until end as referral_until
    from public.profiles p
    left join public.platinum_memberships m on m.profile_id = p.id
    left join private.referral_platinum r on r.profile_id = p.id
    where p.id = (select auth.uid())
  )
  select private.is_platinum(id),
    case when paid or referral_until is null then m_status else 'active' end,
    case when paid or referral_until is null then m_store else 'referral' end,
    case when paid or referral_until is null then m_expires else referral_until end,
    show_platinum_badge
  from me;
$$;

revoke all on function private.referral_code_for(uuid), private.settle_referral_rewards(uuid), private.referral_push(uuid, text, text, text) from public, anon, authenticated;
revoke all on function public.get_my_referrals(), public.redeem_referral(text) from public, anon;
grant execute on function public.get_my_referrals(), public.redeem_referral(text) to authenticated;
