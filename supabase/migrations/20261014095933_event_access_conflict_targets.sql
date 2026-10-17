CREATE OR REPLACE FUNCTION private.finish_guest_account_link(token text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=auth.uid(); guest uuid; member record; restriction record; member_name text;
begin
  if actor is null or exists(select 1 from auth.users where id=actor and is_anonymous) then raise exception 'Sign in to a permanent account first'; end if;
  delete from private.guest_account_links where token_hash=encode(sha256(convert_to(token,'UTF8')),'hex') and expires_at>now() returning guest_id into guest;
  if guest is null then raise exception 'The guest link expired. Please rejoin with the invitation'; end if;
  if guest=actor then return; end if;
  if not exists(select 1 from auth.users where id=guest and is_anonymous) then raise exception 'Only guest accounts can be linked'; end if;
  select display_name into member_name from public.profiles where id=actor;
  -- Lock events in ID order before moving memberships and tickets.
  perform 1 from public.events e where e.id in (select event_id from public.event_people where user_id=guest union select event_id from public.event_member_restrictions where user_id=guest) order by e.id for update;
  for restriction in select * from public.event_member_restrictions where user_id=guest loop
    insert into public.event_member_restrictions(event_id,user_id,restriction,removed_by,removed_at) values(restriction.event_id,actor,restriction.restriction,restriction.removed_by,restriction.removed_at)
    on conflict(event_id,user_id) do update set restriction=case when event_member_restrictions.restriction='banned' or excluded.restriction='banned' then 'banned' else 'kicked' end;
    delete from public.event_people where event_id=restriction.event_id and user_id=actor;
  end loop;
  for member in select * from public.event_people where user_id=guest and role='guest' loop
    if not exists(select 1 from public.event_member_restrictions where event_id=member.event_id and user_id=actor) then
      insert into public.event_people(event_id,user_id,name,role,added_by) values(member.event_id,actor,coalesce(member_name,member.name),'guest',actor) on conflict(event_id,user_id) where user_id is not null do nothing;
    end if;
    delete from public.event_people where id=member.id;
  end loop;
  update public.drink_requests set requester_id=actor where requester_id=guest;
  update public.drink_requests set order_actor_id=actor where order_actor_id=guest;
  update public.event_access_notices set user_id=actor where user_id=guest;
  update public.event_photos set uploader_id=actor where uploader_id=guest;
end $function$;

CREATE OR REPLACE FUNCTION private.respond_event_access_request(target_request_id uuid, request_kind text, decision text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
declare actor uuid:=auth.uid(); req public.event_access_requests%rowtype; room public.events%rowtype; member_name text;
begin
  if actor is null then raise exception 'Authentication required'; end if;
  if decision not in ('approve','decline','ban') then raise exception 'Choose a valid response'; end if;
  select * into req from public.event_access_requests where id=target_request_id and event_access_requests.request_kind=respond_event_access_request.request_kind;
  if req.id is null then raise exception 'Request not found'; end if;
  select * into room from public.events where id=req.event_id for update;
  if not private.can_manage_event(room.id) then raise exception 'Only hosts and bartenders can review requests'; end if;
  if actor=req.user_id then raise exception 'You cannot approve your own request'; end if;
  if room.status in ('completed','cancelled') then raise exception 'This event has ended'; end if;
  select * into req from public.event_access_requests where id=target_request_id for update;
  if req.status<>'pending' then return; end if;
  if decision='ban' then
    if req.request_kind<>'join' then raise exception 'Ban is available on re-entry requests'; end if;
    insert into public.event_member_restrictions(event_id,user_id,restriction,removed_by) values(room.id,req.user_id,'banned',actor)
    on conflict(event_id,user_id) do update set restriction='banned',removed_by=actor,removed_at=now();
    update public.event_access_requests set status='banned',responded_at=now(),reviewed_by=actor where id=req.id;
    insert into public.event_access_notices(event_id,user_id,event_title,message,kind) values(room.id,req.user_id,room.title,'You have been banned from this event.','banned');
    return;
  end if;
  if decision='approve' then
    if exists(select 1 from public.event_member_restrictions where event_id=room.id and user_id=req.user_id and restriction='banned') then raise exception 'This person is banned from the event'; end if;
    if req.request_kind='join' then
      delete from public.event_member_restrictions where event_id=room.id and user_id=req.user_id and restriction='kicked';
      select display_name into member_name from public.profiles where id=req.user_id;
      insert into public.event_people(event_id,user_id,name,role,added_by) values(room.id,req.user_id,coalesce(member_name,'Guest'),'guest',actor)
      on conflict(event_id,user_id) where user_id is not null do nothing;
    else
      if exists(select 1 from auth.users where id=req.user_id and is_anonymous) then raise exception 'This guest needs to create an account first'; end if;
      update public.event_people set role=req.requested_role where event_id=room.id and user_id=req.user_id and role='guest';
      if not found then raise exception 'This person has left or already changed role'; end if;
    end if;
  end if;
  update public.event_access_requests set status=case when decision='approve' then 'approved' else 'declined' end,responded_at=now(),reviewed_by=actor where id=req.id;
  insert into public.event_access_notices(event_id,user_id,event_title,message,kind) values(room.id,req.user_id,room.title,
    case when decision='decline' then 'Your request was declined.' when req.request_kind='join' then 'Your request to join was approved.' else 'You are now a '||req.requested_role||'.' end,
    case when decision='approve' then 'approved' else 'declined' end);
end $function$;
