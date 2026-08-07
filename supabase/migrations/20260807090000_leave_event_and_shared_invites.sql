-- Everyone in an event can share the way in, and everyone except the owner can walk out of it.

drop policy if exists "Event managers can read the invitation" on public.event_invites;

create policy "People in the event can read the invitation"
on public.event_invites for select
to authenticated
using ((select private.is_event_member(event_id)));

create or replace function private.leave_event(target_event_id uuid)
returns table (event_id uuid, left_role text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := (select auth.uid());
  membership public.event_people;
begin
  if current_user_id is null then raise exception 'Authentication required'; end if;

  if exists (select 1 from public.events where id = target_event_id and owner_id = current_user_id) then
    raise exception 'The event owner cannot leave their own event';
  end if;

  select * into membership from public.event_people
  where event_people.event_id = target_event_id and event_people.user_id = current_user_id
  limit 1;
  if membership.id is null then raise exception 'You are not part of this event'; end if;

  delete from public.event_people where id = membership.id;
  delete from public.bartender_requests
  where bartender_requests.event_id = target_event_id and invitee_id = current_user_id and status = 'pending';

  return query select target_event_id, membership.role::text;
end;
$$;

revoke all on function private.leave_event(uuid) from public, anon, authenticated;
grant execute on function private.leave_event(uuid) to authenticated;

create or replace function public.leave_event(target_event_id uuid)
returns table (event_id uuid, left_role text)
language sql
security invoker
set search_path = ''
as $$ select * from private.leave_event(target_event_id) $$;
