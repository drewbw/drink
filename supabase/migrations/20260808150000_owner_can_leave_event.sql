-- The owner used to be trapped in their own event: the only way out was ending it for everybody.
-- Now leaving hands the event to whoever else is running the bar, and is only refused when there is
-- genuinely nobody left to hand it to.

drop function if exists public.leave_event(uuid);
drop function if exists private.leave_event(uuid);

create function private.leave_event(target_event_id uuid)
returns table (event_id uuid, left_role text, handed_to text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := (select auth.uid());
  membership public.event_people;
  successor_id uuid;
  successor_name text;
begin
  if current_user_id is null then raise exception 'Authentication required'; end if;

  select * into membership from public.event_people
  where event_people.event_id = target_event_id and event_people.user_id = current_user_id
  limit 1;
  if membership.id is null then raise exception 'You are not part of this event'; end if;

  if exists (select 1 from public.events where id = target_event_id and owner_id = current_user_id) then
    -- Hosts before bartenders, then whoever has been here longest. Guests are never handed a bar.
    select team.user_id, team.name
    into successor_id, successor_name
    from public.event_people as team
    where team.event_id = target_event_id
      and team.user_id is not null
      and team.user_id <> current_user_id
      and team.role in ('host', 'bartender')
    order by case when team.role = 'host' then 0 else 1 end, team.created_at
    limit 1;

    if successor_id is null then
      raise exception 'Nobody else can run this event — end it instead';
    end if;

    update public.events set owner_id = successor_id where id = target_event_id;
  end if;

  delete from public.event_people where id = membership.id;
  delete from public.bartender_requests
  where bartender_requests.event_id = target_event_id and invitee_id = current_user_id and status = 'pending';

  return query select target_event_id, membership.role::text, successor_name;
end;
$$;

revoke all on function private.leave_event(uuid) from public, anon, authenticated;
grant execute on function private.leave_event(uuid) to authenticated;

create function public.leave_event(target_event_id uuid)
returns table (event_id uuid, left_role text, handed_to text)
language sql
security invoker
set search_path = ''
as $$ select * from private.leave_event(target_event_id) $$;

revoke all on function public.leave_event(uuid) from public, anon, authenticated;
grant execute on function public.leave_event(uuid) to authenticated;
