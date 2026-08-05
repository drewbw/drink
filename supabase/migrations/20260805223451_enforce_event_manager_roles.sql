create or replace function private.can_manage_event(target_event_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.event_people
    where event_id = target_event_id
      and user_id = (select auth.uid())
      and role in ('host', 'bartender')
  );
$$;
