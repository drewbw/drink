CREATE OR REPLACE FUNCTION private.finish_guest_account_link(token text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=auth.uid(); guest uuid; member record; restriction record; member_name text; claimed_by uuid;
begin
  if actor is null or exists(select 1 from auth.users where id=actor and is_anonymous) then raise exception 'Sign in to a permanent account first'; end if;
  select guest_id,consumed_by into guest,claimed_by from private.guest_account_links where token_hash=encode(sha256(convert_to(token,'UTF8')),'hex') and expires_at>now() for update;
  if guest is null then raise exception 'The guest link expired. Please rejoin with the invitation'; end if;
  if claimed_by=actor or guest=actor then return; end if;
  if claimed_by is not null then raise exception 'This guest profile was already linked'; end if;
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
  insert into private.guest_account_merges(guest_id,account_id) values(guest,actor)
  on conflict(guest_id) do update set account_id=excluded.account_id where guest_account_merges.account_id=excluded.account_id returning account_id into claimed_by;
  if claimed_by is distinct from actor then raise exception 'This guest profile is already linked to another account'; end if;
  update private.guest_account_links set consumed_by=actor where guest_id=guest;
end $function$
