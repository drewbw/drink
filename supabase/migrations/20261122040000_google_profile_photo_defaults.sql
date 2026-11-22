-- Google profile photo as the default DRINK2 avatar.
--
-- * New Google accounts: handle_new_user copies the Google photo at creation (sharp size).
-- * Google linked later (identity added after the profile exists): an auth.identities trigger
--   applies the Google defaults once, server-side, without depending on the app.
-- * The app's sync_google_profile_defaults() RPC stays as a safety net and now also reads the
--   Google identity_data, not only the merged user metadata.
-- * Defaults are applied once per account (profiles.google_profile_imported). A custom avatar is
--   never overwritten, and a photo the member removes later is never re-applied.
-- * lh3.googleusercontent.com photos default to =s96-c; ask Google for =s400-c instead.

-- Upgrades a Google-hosted photo URL to a 400px square. Other URLs pass through unchanged.
create or replace function private.google_avatar_url(url text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  clean text := nullif(btrim(url), '');
  size_match text[];
begin
  if clean is null or clean !~* '^https://lh[0-9]+\.googleusercontent\.com/' then
    return clean;
  end if;
  size_match := regexp_match(clean, '=s([0-9]+)(-c)?$');
  if size_match is not null then
    if size_match[1]::integer < 400 then
      return regexp_replace(clean, '=s[0-9]+(-c)?$', '=s400-c');
    end if;
    return clean;
  end if;
  -- No size options on the last path segment: Google serves a small default, so request 400px.
  if split_part(clean, '?', 1) !~ '=[^/]*$' and position('?' in clean) = 0 then
    return clean || '=s400-c';
  end if;
  return clean;
end;
$$;

revoke all on function private.google_avatar_url(text) from public, anon, authenticated;

-- Applies the Google name/photo defaults to one profile, once. Returns true when it ran.
create or replace function private.apply_google_profile_defaults(target_user uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  meta jsonb;
  account_provider text;
  identity jsonb;
  fallback_name text;
  fallback_avatar text;
begin
  if target_user is null then return false; end if;

  select u.raw_user_meta_data, u.raw_app_meta_data ->> 'provider'
    into meta, account_provider
  from auth.users u
  where u.id = target_user;
  if not found then return false; end if;

  select i.identity_data into identity
  from auth.identities i
  where i.user_id = target_user and i.provider = 'google'
  order by i.created_at desc
  limit 1;

  if account_provider is distinct from 'google' and identity is null then return false; end if;

  meta := coalesce(meta, '{}'::jsonb);
  identity := coalesce(identity, '{}'::jsonb);

  fallback_name := left(coalesce(
    nullif(btrim(meta ->> 'full_name'), ''),
    nullif(btrim(meta ->> 'name'), ''),
    nullif(btrim(identity ->> 'full_name'), ''),
    nullif(btrim(identity ->> 'name'), '')
  ), 50);

  fallback_avatar := private.google_avatar_url(coalesce(
    nullif(btrim(meta ->> 'avatar_url'), ''),
    nullif(btrim(meta ->> 'picture'), ''),
    nullif(btrim(identity ->> 'avatar_url'), ''),
    nullif(btrim(identity ->> 'picture'), '')
  ));

  update public.profiles p set
    display_name = case
      when nullif(btrim(p.display_name), '') is null or p.display_name = 'Guest'
        then coalesce(fallback_name, p.display_name)
      else p.display_name
    end,
    avatar_url = case
      when nullif(btrim(p.avatar_url), '') is null then fallback_avatar
      else p.avatar_url
    end,
    google_profile_imported = true
  where p.id = target_user and not p.google_profile_imported;

  return found;
end;
$$;

revoke all on function private.apply_google_profile_defaults(uuid) from public, anon, authenticated;

-- App safety net (called once per session start). Same signature/grants as before.
create or replace function private.sync_google_profile_defaults()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  perform private.apply_google_profile_defaults(auth.uid());
end;
$$;

revoke all on function private.sync_google_profile_defaults() from public, anon;
grant execute on function private.sync_google_profile_defaults() to authenticated;

-- Profile creation: same as before, plus a sharp Google photo and the one-time import flag.
create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  requested_handle text;
  requested_name text;
  requested_avatar text;
  is_google boolean;
begin
  requested_handle := left(coalesce(lower(regexp_replace(
    coalesce(new.raw_user_meta_data ->> 'handle', split_part(coalesce(new.email, ''), '@', 1)),
    '[^a-zA-Z0-9_]', '', 'g'
  )), ''), 20);

  if char_length(requested_handle) < 3 then
    requested_handle := 'member_' || left(replace(new.id::text, '-', ''), 8);
  end if;

  if exists (
    select 1
    from public.profiles
    where lower(handle) = lower(requested_handle)
  ) then
    requested_handle := left(requested_handle, 11) || '_' || left(replace(new.id::text, '-', ''), 8);
  end if;

  requested_name := trim(coalesce(
    nullif(new.raw_user_meta_data ->> 'display_name', ''),
    nullif(new.raw_user_meta_data ->> 'full_name', ''),
    nullif(new.raw_user_meta_data ->> 'name', ''),
    nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
    'Guest'
  ));

  requested_avatar := private.google_avatar_url(coalesce(
    nullif(new.raw_user_meta_data ->> 'avatar_url', ''),
    nullif(new.raw_user_meta_data ->> 'picture', '')
  ));

  is_google := coalesce(new.raw_app_meta_data ->> 'provider', '') = 'google';

  -- Mark the Google import done only when a photo was actually applied, so the identity trigger
  -- (or the app RPC) can still fill it from identity_data if the metadata had none.
  insert into public.profiles (id, handle, display_name, avatar_url, google_profile_imported)
  values (new.id, requested_handle, left(requested_name, 50), requested_avatar,
          is_google and requested_avatar is not null);

  return new;
end;
$$;

revoke all on function private.handle_new_user() from public, anon, authenticated;

-- Google identity added (new Google sign-up, or Google linked to an existing account).
create or replace function private.handle_google_identity_added()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  begin
    perform private.apply_google_profile_defaults(new.user_id);
  exception when others then
    -- A profile default must never block sign-in; the app RPC retries on next launch.
    raise warning 'Google profile defaults skipped for %: %', new.user_id, sqlerrm;
  end;
  return new;
end;
$$;

revoke all on function private.handle_google_identity_added() from public, anon, authenticated;

drop trigger if exists drink2_google_identity_profile_defaults on auth.identities;
create trigger drink2_google_identity_profile_defaults
after insert on auth.identities
for each row
when (new.provider = 'google')
execute function private.handle_google_identity_added();

-- Backfill 1: Google accounts that never had the defaults applied (fills a null avatar only).
select private.apply_google_profile_defaults(u.id)
from auth.users u
join public.profiles p on p.id = u.id
where not p.google_profile_imported
  and (u.raw_app_meta_data ->> 'provider' = 'google'
       or exists (select 1 from auth.identities i where i.user_id = u.id and i.provider = 'google'));

-- Backfill 2: sharpen existing small Google photos (same image, larger size; custom photos untouched).
update public.profiles
set avatar_url = private.google_avatar_url(avatar_url)
where avatar_url ~* '^https://lh[0-9]+\.googleusercontent\.com/'
  and avatar_url is distinct from private.google_avatar_url(avatar_url);
