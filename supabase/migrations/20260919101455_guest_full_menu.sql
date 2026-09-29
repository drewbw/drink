alter table public.events
  add column if not exists guests_can_order_anything boolean not null default false;

create or replace function private.set_guest_full_menu(target_event_id uuid, enabled boolean)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := (select auth.uid());
begin
  if current_user_id is null then raise exception 'Authentication required'; end if;
  if not (select private.can_manage_event(target_event_id)) then
    raise exception 'Only the bar team can change guest ordering';
  end if;

  update public.events
  set guests_can_order_anything = enabled
  where id = target_event_id;

  if not found then raise exception 'Event not found'; end if;
  return enabled;
end;
$$;

revoke all on function private.set_guest_full_menu(uuid, boolean) from public, anon, authenticated;
grant execute on function private.set_guest_full_menu(uuid, boolean) to authenticated;

create or replace function public.set_guest_full_menu(target_event_id uuid, enabled boolean)
returns boolean
language sql
security invoker
set search_path = ''
as $$ select private.set_guest_full_menu(target_event_id, enabled) $$;

revoke all on function public.set_guest_full_menu(uuid, boolean) from public, anon, authenticated;
grant execute on function public.set_guest_full_menu(uuid, boolean) to authenticated;
