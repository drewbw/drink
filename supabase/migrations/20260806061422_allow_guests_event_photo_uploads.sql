create or replace function private.can_upload_event_photo(target_event_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    (select private.owns_event(target_event_id))
    or (select private.is_event_member(target_event_id));
$$;
