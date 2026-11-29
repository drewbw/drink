-- drink2 Platinum (NZ$2.99/month via Google Play, managed by RevenueCat).
-- Membership lives in its own table that no client can read or write: only the RevenueCat webhook
-- (service role) and admins change it. The app reads it through security-definer functions.
-- status: active | cancelled (paid up until expires_at) | billing_issue | expired | granted (manual).
-- expires_at null = no expiry (manual grants only).
create table if not exists public.platinum_memberships (
  profile_id uuid primary key references public.profiles(id) on delete cascade,
  status text not null default 'active' check (status in ('active', 'cancelled', 'billing_issue', 'expired', 'granted')),
  store text not null default 'play_store' check (store in ('play_store', 'app_store', 'stripe', 'manual')),
  product_id text,
  expires_at timestamptz,
  last_event_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.platinum_memberships enable row level security;
-- The subscriber's choice to show the badge. Harmless to self-edit: it only renders for active members.
alter table public.profiles add column if not exists show_platinum_badge boolean not null default true;
