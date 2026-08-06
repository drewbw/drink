create or replace function private.complete_drink_request(target_request_id uuid)
returns table (request_id uuid, event_id uuid, completed boolean)
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := (select auth.uid());
  matched_request public.drink_requests%rowtype;
begin
  if current_user_id is null then raise exception 'Authentication required'; end if;
  select * into matched_request from public.drink_requests
  where id = target_request_id and status = 'assigned' for update;
  if matched_request.id is null then raise exception 'Drink request not found'; end if;

  if matched_request.assigned_bartender_id is null then
    if not exists (
      select 1 from public.event_people
      where event_id = matched_request.event_id
        and user_id = current_user_id
        and role in ('bartender', 'host')
    ) then
      raise exception 'Only the event bar team can complete this request';
    end if;
    update public.drink_requests
    set assigned_bartender_id = current_user_id, assigned_at = now()
    where id = matched_request.id;
  elsif matched_request.assigned_bartender_id <> current_user_id then
    raise exception 'Only the assigned bartender can complete this request';
  end if;

  update public.drink_requests set status = 'completed', completed_at = now()
  where id = matched_request.id;
  insert into public.event_drinks (event_id, served_by, request_id)
  values (matched_request.event_id, current_user_id, matched_request.id)
  on conflict do nothing;
  return query select matched_request.id, matched_request.event_id, true;
end;
$$;
