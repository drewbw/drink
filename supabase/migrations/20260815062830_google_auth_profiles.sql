-- Google accounts use full_name/name/picture metadata instead of DRINK2's
-- display_name field. Keep profile creation reliable and collision-safe.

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

  requested_avatar := coalesce(
    nullif(new.raw_user_meta_data ->> 'avatar_url', ''),
    nullif(new.raw_user_meta_data ->> 'picture', '')
  );

  insert into public.profiles (id, handle, display_name, avatar_url)
  values (new.id, requested_handle, left(requested_name, 50), requested_avatar);

  return new;
end;
$$;

revoke all on function private.handle_new_user() from public, anon, authenticated;
