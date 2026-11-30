-- Platinum subscriptions: one atomic writer for memberships, safe against reordered, retried and concurrent
-- RevenueCat deliveries, and against the app's own post-purchase sync running at the same moment.

alter table public.platinum_memberships add column if not exists last_event_at timestamptz;

-- RevenueCat promotional grants (from its dashboard) are their own store.
alter table public.platinum_memberships drop constraint if exists platinum_memberships_store_check;
alter table public.platinum_memberships add constraint platinum_memberships_store_check
  check (store = any (array['play_store', 'app_store', 'stripe', 'manual', 'promotional']));

/**
 * Records a member's Platinum state.
 *  membership: { status, store, product_id, expires_at } (status 'expired' ends access).
 *  event_at:   the webhook event's own time, or null for a fresh read of RevenueCat (always current).
 * Manual grants are never changed. A webhook event older than the last one applied is ignored.
 */
create or replace function private.record_platinum_membership(target uuid, membership jsonb, event_id text, event_at timestamptz)
returns text language plpgsql security definer set search_path = '' as $$
declare
  existing public.platinum_memberships%rowtype;
  next_status text := coalesce(membership->>'status', 'expired');
  stamp timestamptz := coalesce(event_at, now());
begin
  if not exists (select 1 from public.profiles where id = target) then return 'no_profile'; end if;
  perform pg_advisory_xact_lock(hashtextextended('platinum:' || target::text, 0));
  select * into existing from public.platinum_memberships where profile_id = target;

  if found and existing.store = 'manual' then return 'manual'; end if;
  if found and event_at is not null and existing.last_event_at is not null and existing.last_event_at > event_at then return 'stale'; end if;

  if next_status = 'expired' then
    if not found then return 'none'; end if;
    update public.platinum_memberships
      set status = 'expired', expires_at = least(coalesce(expires_at, now()), now()), last_event_id = coalesce(event_id, last_event_id),
          last_event_at = greatest(coalesce(last_event_at, stamp), stamp), updated_at = now()
      where profile_id = target;
    return 'expired';
  end if;

  if next_status not in ('active', 'cancelled', 'billing_issue') then raise exception 'unknown status %', next_status; end if;
  insert into public.platinum_memberships(profile_id, status, store, product_id, expires_at, last_event_id, last_event_at, updated_at)
  values (target, next_status, coalesce(membership->>'store', 'play_store'), membership->>'product_id', (membership->>'expires_at')::timestamptz, event_id, stamp, now())
  on conflict (profile_id) do update set
    status = excluded.status, store = excluded.store, product_id = excluded.product_id, expires_at = excluded.expires_at,
    last_event_id = coalesce(excluded.last_event_id, platinum_memberships.last_event_id),
    last_event_at = greatest(coalesce(platinum_memberships.last_event_at, excluded.last_event_at), excluded.last_event_at),
    updated_at = now();
  return next_status;
end $$;

-- A thin public wrapper so the Edge Function (service role) can call it through the API; nobody else can.
create or replace function public.record_platinum_membership(target uuid, membership jsonb, event_id text, event_at timestamptz)
returns text language sql security definer set search_path = '' as $$
  select private.record_platinum_membership(target, membership, event_id, event_at);
$$;

revoke all on function private.record_platinum_membership(uuid, jsonb, text, timestamptz) from public, anon, authenticated;
revoke all on function public.record_platinum_membership(uuid, jsonb, text, timestamptz) from public, anon, authenticated;
grant execute on function public.record_platinum_membership(uuid, jsonb, text, timestamptz) to service_role;
