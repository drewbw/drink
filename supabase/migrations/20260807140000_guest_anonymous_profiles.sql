-- Guests join an event by name alone, which means an auth user with no email at all.
-- Every handle derivation below used to run straight into a null and fail the insert.

create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  requested_handle text;
  requested_name text;
begin
  requested_handle := left(coalesce(lower(regexp_replace(
    coalesce(new.raw_user_meta_data ->> 'handle', split_part(coalesce(new.email, ''), '@', 1)),
    '[^a-zA-Z0-9_]', '', 'g'
  )), ''), 20);

  -- Anonymous guests fall through to a handle derived from their id, so two people
  -- called Sam on the same night can never collide.
  if char_length(requested_handle) < 3 then
    requested_handle := 'member_' || left(replace(new.id::text, '-', ''), 8);
  end if;

  requested_name := trim(coalesce(
    nullif(new.raw_user_meta_data ->> 'display_name', ''),
    nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
    'Guest'
  ));

  insert into public.profiles (id, handle, display_name)
  values (new.id, requested_handle, left(requested_name, 50));

  return new;
end;
$$;
