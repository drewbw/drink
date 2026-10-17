-- One-time cross-device guest claims remain retry-safe for the same signed-in account.
create table private.guest_account_merges(guest_id uuid primary key references auth.users(id) on delete cascade,account_id uuid not null references auth.users(id) on delete cascade,merged_at timestamptz not null default now());
alter table private.guest_account_merges enable row level security;
revoke all on private.guest_account_merges from public,anon,authenticated;
create index guest_account_merges_account_idx on private.guest_account_merges(account_id);
alter table private.guest_account_links add column if not exists consumed_by uuid references auth.users(id) on delete cascade;
alter table public.drink_requests add column if not exists picked_up_at timestamptz;
alter table public.profiles add column if not exists google_profile_imported boolean not null default false;
alter table public.notification_preferences add column if not exists important_activity boolean not null default true;
CREATE OR REPLACE FUNCTION private.begin_guest_account_link()
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare token text:=replace(gen_random_uuid()::text||gen_random_uuid()::text,'-','');
begin
  if auth.uid() is null or not exists(select 1 from auth.users where id=auth.uid() and is_anonymous) then raise exception 'Guest session required'; end if;
  if exists(select 1 from private.guest_account_merges where guest_id=auth.uid()) then raise exception 'This guest profile is linked. Sign in to your account'; end if;
  delete from private.guest_account_links where expires_at<now();
  insert into private.guest_account_links(token_hash,guest_id,expires_at) values(encode(sha256(convert_to(token,'UTF8')),'hex'),auth.uid(),now()+interval '15 minutes');
  return token;
end $function$;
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
  insert into private.guest_account_merges(guest_id,account_id) values(guest,actor) on conflict(guest_id) do nothing;
  update private.guest_account_links set consumed_by=actor where token_hash=encode(sha256(convert_to(token,'UTF8')),'hex');
end $function$;
CREATE OR REPLACE FUNCTION private.reopen_drink_request(target_request_id uuid)
 RETURNS TABLE(request_id uuid, reopened boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=auth.uid(); ticket public.drink_requests%rowtype;
begin
  if actor is null then raise exception 'Authentication required'; end if;
  select * into ticket from public.drink_requests where id=target_request_id;
  perform 1 from public.events where id=ticket.event_id and status not in ('completed','cancelled') for update;
  if not found then raise exception 'This event has ended'; end if;
  select * into ticket from public.drink_requests where id=target_request_id for update;
  if not private.can_manage_event(ticket.event_id) or ticket.assigned_bartender_id is distinct from actor then raise exception 'Only the person who delivered this drink can undo it'; end if;
  -- Allow the one-second UI window plus network travel; do not expose indefinite undo.
  if ticket.picked_up_at is not null then raise exception 'This drink has already been collected'; end if;
  if ticket.status<>'completed' or ticket.completed_at<clock_timestamp()-interval '8 seconds' then raise exception 'The undo window has closed'; end if;
  delete from public.event_drinks where event_drinks.request_id=ticket.id;
  update public.drink_requests set status='assigned',completed_at=null,assigned_bartender_id=null where id=ticket.id;
  return query select ticket.id,true;
end $function$;

create or replace function private.mark_drink_picked_up(target_request_id uuid)
returns void language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); ticket public.drink_requests%rowtype;
begin
  if actor is null then raise exception 'Authentication required'; end if;
  select * into ticket from public.drink_requests where id=target_request_id;
  if ticket.id is null or ticket.requester_id is distinct from actor then raise exception 'This is not your order'; end if;
  perform 1 from public.events where id=ticket.event_id for update;
  select * into ticket from public.drink_requests where id=target_request_id for update;
  if ticket.requester_id is distinct from actor or not private.is_event_member(ticket.event_id) then raise exception 'Event access required'; end if;
  if ticket.status<>'completed' or ticket.fulfilment_mode is distinct from 'pickup' then raise exception 'This order is not ready for collection'; end if;
  update public.drink_requests set picked_up_at=coalesce(picked_up_at,clock_timestamp()) where id=ticket.id;
end $$;
create or replace function public.mark_drink_picked_up(target_request_id uuid)
returns void language sql set search_path='' as $$ select private.mark_drink_picked_up(target_request_id) $$;
revoke all on function private.mark_drink_picked_up(uuid) from public,anon,authenticated;
grant execute on function private.mark_drink_picked_up(uuid) to authenticated;
revoke all on function public.mark_drink_picked_up(uuid) from public,anon;
grant execute on function public.mark_drink_picked_up(uuid) to authenticated;

create or replace function public.get_uncollected_pickups(target_event_id uuid)
returns table(request_id uuid,requester_id uuid,requester_name text,assigned_bartender_id uuid,assigned_bartender_name text,drink_name text,alcohol text,mixer text,strength text,notes text,request_status text,created_at timestamptz,completed_at timestamptz,walk_up boolean,logged_by uuid,logged_by_name text,fulfilment_mode text,serve_ratio text,serving_volume_ml integer)
language sql stable security invoker set search_path='' as $$
  select q.* from public.get_event_drink_requests(target_event_id) q
  join public.drink_requests d on d.id=q.request_id
  where d.requester_id=auth.uid() and d.status='completed' and d.fulfilment_mode='pickup' and d.picked_up_at is null
  order by d.completed_at,d.id
$$;
revoke all on function public.get_uncollected_pickups(uuid) from public,anon;
grant execute on function public.get_uncollected_pickups(uuid) to authenticated;

create or replace function private.sync_google_profile_defaults()
returns void language plpgsql security definer set search_path='' as $$
declare meta jsonb; provider text; fallback_name text; fallback_avatar text;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  select raw_user_meta_data,raw_app_meta_data->>'provider' into meta,provider from auth.users where id=auth.uid();
  if provider is distinct from 'google' and not exists(select 1 from auth.identities where user_id=auth.uid() and identities.provider='google') then return; end if;
  fallback_name:=left(coalesce(nullif(btrim(meta->>'full_name'),''),nullif(btrim(meta->>'name'),'')),50);
  fallback_avatar:=coalesce(nullif(meta->>'avatar_url',''),nullif(meta->>'picture',''));
  update public.profiles set
    display_name=case when nullif(btrim(display_name),'') is null or display_name='Guest' then coalesce(fallback_name,display_name) else display_name end,
    avatar_url=coalesce(nullif(avatar_url,''),fallback_avatar),google_profile_imported=true
  where id=auth.uid() and not google_profile_imported;
end $$;
create or replace function public.sync_google_profile_defaults() returns void language sql set search_path='' as $$ select private.sync_google_profile_defaults() $$;
revoke all on function private.sync_google_profile_defaults() from public,anon;
grant execute on function private.sync_google_profile_defaults() to authenticated;
revoke all on function public.sync_google_profile_defaults() from public,anon;
grant execute on function public.sync_google_profile_defaults() to authenticated;

CREATE OR REPLACE FUNCTION private.drink2_notification_allowed(person uuid, kind text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select case when kind in ('new-order','drink-ready','event-invite','bartender-invite','event-ended','event-access','event-update','order-cancelled') then
    coalesce((select p.push_enabled and case kind
      when 'new-order' then p.new_orders
      when 'drink-ready' then p.drink_ready
      when 'event-invite' then p.bartender_invites
      when 'bartender-invite' then p.bartender_invites
      when 'event-ended' then p.event_ended
      when 'event-access' then p.important_activity
      when 'event-update' then p.important_activity
      when 'order-cancelled' then p.important_activity
      else false end from public.notification_preferences p where p.user_id=person),true)
    else false end;
$function$
;
CREATE OR REPLACE FUNCTION private.dispatch_drink2_push()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare j record; r record; response jsonb; item jsonb; request_id bigint; batch jsonb; ids uuid[]; receipt_ids jsonb; pos integer;
begin
  if not pg_try_advisory_xact_lock(71240852) then return; end if;
  for j in select * from private.drink2_push_jobs where status in ('sending','checking') order by updated_at limit 500 for update skip locked loop
    select * into r from net._http_response where id=j.http_request_id;
    if r.id is null then
      if j.updated_at<now()-interval '2 minutes' then
        update private.drink2_push_jobs set status=case when j.status='checking' then 'accepted' when attempts<3 then 'pending' else 'failed' end,last_error='Transport response timed out',available_at=now()+interval '30 seconds',updated_at=now() where id=j.id;
      end if;
      continue;
    end if;
    begin response:=r.content::jsonb; exception when others then response:='{}'::jsonb; end;
    if coalesce(r.status_code,0)<>200 then
      update private.drink2_push_jobs set status=case when attempts>=3 or (r.status_code between 400 and 499 and r.status_code<>429) then 'failed' when j.status='checking' then 'accepted' else 'pending' end,last_error=coalesce(r.error_msg,'Push HTTP '||r.status_code),available_at=now()+interval '30 seconds',updated_at=now() where id=j.id;
      continue;
    end if;
    item:=case when j.status='checking' then response->'data'->j.receipt_id when jsonb_typeof(response->'data')='array' then response->'data'->j.ticket_index else response->'data' end;
    if item->>'status'='ok' and (j.status='checking' or item->>'id' is not null) then
      update private.drink2_push_jobs set status=case when j.status='checking' then 'delivered' else 'accepted' end,receipt_id=coalesce(item->>'id',j.receipt_id),available_at=now()+interval '1 minute',updated_at=now(),last_error=null where id=j.id;
    elsif item->>'status'='error' then
      if item->'details'->>'error'='DeviceNotRegistered' then delete from public.device_push_tokens where expo_push_token=j.token and user_id=j.recipient; end if;
      update private.drink2_push_jobs set status=case when item->'details'->>'error'='MessageRateExceeded' and attempts<3 then 'pending' else 'failed' end,last_error=left(item::text,1000),available_at=now()+interval '30 seconds',updated_at=now() where id=j.id;
    else
      update private.drink2_push_jobs set status=case when j.status='checking' and j.created_at>now()-interval '1 day' then 'accepted' else 'failed' end,last_error='Push receipt not yet available',available_at=now()+interval '5 minutes',updated_at=now() where id=j.id;
    end if;
  end loop;

  -- Batch receipt checks too. Every job retains its own receipt identity.
  receipt_ids:='[]'::jsonb; ids:='{}'::uuid[];
  for j in select * from private.drink2_push_jobs where status='accepted' and available_at<=now() order by created_at limit 100 for update skip locked loop
    if j.created_at<now()-interval '1 day' then update private.drink2_push_jobs set status='failed',last_error='Receipt expired' where id=j.id; continue; end if;
    receipt_ids:=receipt_ids||jsonb_build_array(j.receipt_id); ids:=array_append(ids,j.id);
  end loop;
  if cardinality(ids)>0 then
    request_id:=net.http_post(url:='https://exp.host/--/api/v2/push/getReceipts',headers:='{"Content-Type":"application/json","Accept":"application/json"}'::jsonb,body:=jsonb_build_object('ids',receipt_ids),timeout_milliseconds:=10000);
    update private.drink2_push_jobs set status='checking',http_request_id=request_id,updated_at=now() where id=any(ids);
  end if;

  batch:='[]'::jsonb; ids:='{}'::uuid[]; pos:=0;
  for j in select jobs.*,coalesce(p.notification_sound,true) as audible from private.drink2_push_jobs jobs left join public.notification_preferences p on p.user_id=jobs.recipient
    where jobs.status='pending' and jobs.available_at<=now() order by jobs.created_at limit 100 for update of jobs skip locked loop
    if j.created_at<now()-interval '1 hour' or not private.drink2_notification_allowed(j.recipient,j.kind)
      or not exists(select 1 from public.device_push_tokens where expo_push_token=j.token and user_id=j.recipient) then
      update private.drink2_push_jobs set status='skipped',updated_at=now() where id=j.id; continue;
    end if;
    -- Cancel a queued ready alert if the delivery was undone before transport.
    if j.kind='drink-ready' and not exists(select 1 from public.drink_requests where id=(j.payload->'data'->>'requestId')::uuid and status='completed' and picked_up_at is null) then
      update private.drink2_push_jobs set status='skipped',updated_at=now() where id=j.id; continue;
    end if;
    -- Re-check access after enqueueing: roles and membership can change while offline.
    if j.kind in ('new-order','drink-ready','event-ended','event-update','order-cancelled') and j.payload->'data'->>'eventId' is not null and (
      not exists(select 1 from public.events e where e.id=(j.payload->'data'->>'eventId')::uuid and (
        e.owner_id=j.recipient or exists(select 1 from public.event_people p where p.event_id=e.id and p.user_id=j.recipient)))
      or (j.kind='new-order' and not exists(select 1 from public.event_people p
        join public.events e on e.id=p.event_id where p.event_id=(j.payload->'data'->>'eventId')::uuid
        and p.user_id=j.recipient and p.role in ('host','bartender') and e.status in ('upcoming','live')))
      or (j.kind='new-order' and j.payload->'data'->>'requestId' is not null and not exists(
        select 1 from public.drink_requests where id=(j.payload->'data'->>'requestId')::uuid and status='assigned'))) then
      update private.drink2_push_jobs set status='skipped',updated_at=now() where id=j.id; continue;
    end if;
    -- Do not deliver stale invitations after an event ends or the request is answered.
    if j.kind in ('event-invite','bartender-invite') and (
      not exists(select 1 from public.events where id=(j.payload->'data'->>'eventId')::uuid and status in ('upcoming','live'))
      or (j.payload->'data'->>'inviteRequestId' is not null and not exists(
        select 1 from public.bartender_requests where id=(j.payload->'data'->>'inviteRequestId')::uuid and invitee_id=j.recipient and status='pending'))
      or (j.payload->'data'->>'screen'='EventDetails' and not exists(
        select 1 from public.event_people where event_id=(j.payload->'data'->>'eventId')::uuid and user_id=j.recipient))) then
      update private.drink2_push_jobs set status='skipped',updated_at=now() where id=j.id; continue;
    end if;
    batch:=batch||jsonb_build_array(j.payload||jsonb_build_object('to',j.token,'sound',case when j.audible then 'bell.wav' else null end,'channelId',case when j.audible then 'drink-bell-v1' else 'drink-silent-v1' end,'priority','high','ttl',3600,'data',j.payload->'data'||jsonb_build_object('notificationId',j.id)));
    ids:=array_append(ids,j.id);
    update private.drink2_push_jobs set ticket_index=pos where id=j.id;
    pos:=pos+1;
  end loop;
  if cardinality(ids)>0 then
    request_id:=net.http_post(url:='https://exp.host/--/api/v2/push/send',headers:='{"Content-Type":"application/json","Accept":"application/json"}'::jsonb,body:=batch,timeout_milliseconds:=10000);
    update private.drink2_push_jobs set status='sending',attempts=attempts+1,http_request_id=request_id,updated_at=now() where id=any(ids);
  end if;
  delete from private.drink2_push_jobs where created_at<now()-interval '7 days';
end $function$
;

-- Uploaders and current bar staff may remove photos. Guests cannot delete other guests' uploads.
alter policy "Uploaders and hosts can remove gallery rows" on public.event_photos using
  (uploader_id=(select auth.uid()) or (select private.can_manage_event(event_id)));
alter policy "Uploaders and hosts can remove event photo objects" on storage.objects using
  (bucket_id='event-photos' and (owner_id=(select auth.uid())::text or (select private.can_manage_event(private.event_id_from_storage_path(name)))));

create or replace function private.queue_important_event_activity()
returns trigger language plpgsql security definer set search_path='' as $$
declare person uuid; event_title text; payload jsonb; message text; room uuid;
begin
  if tg_table_name='events' then
    if new.status in ('completed','cancelled') then return new; end if;
    room:=new.id; event_title:=new.title;
    message:=case when new.starts_at is distinct from old.starts_at or new.time_zone is distinct from old.time_zone then 'The event time has changed. Open the event for the latest details.' else 'Event details have changed. Open the event for the latest details.' end;
    for person in select distinct user_id from public.event_people where event_id=room and user_id is not null union select new.owner_id loop
      if person is distinct from auth.uid() then
        perform private.enqueue_drink2_push(person,'event-update','Event updated',event_title||': '||message,jsonb_build_object('screen','EventDetails','eventId',room),'event-update:'||room||':'||clock_timestamp());
      end if;
    end loop;
  elsif tg_table_name='drink_requests' then
    if new.status<>'cancelled' or old.status='cancelled' then return new; end if;
    room:=new.event_id;
    select title into event_title from public.events where id=room and status in ('upcoming','live');
    if event_title is null then return new; end if;
    payload:=jsonb_build_object('screen','EventDetails','eventId',room,'requestId',new.id);
    for person in select distinct user_id from public.event_people where event_id=room and role in ('host','bartender') and user_id is not null union select new.requester_id loop
      if person is not null and person is distinct from auth.uid() then
        perform private.enqueue_drink2_push(person,'order-cancelled','Order cancelled',new.drink_name||' was cancelled at '||event_title||'.',payload,'order-cancelled:'||new.id);
      end if;
    end loop;
  end if;
  return new;
end $$;
revoke all on function private.queue_important_event_activity() from public,anon,authenticated;
create trigger important_event_updates after update of title,starts_at,time_zone on public.events for each row
when (old.title is distinct from new.title or old.starts_at is distinct from new.starts_at or old.time_zone is distinct from new.time_zone)
execute function private.queue_important_event_activity();
create trigger important_order_cancellations after update of status on public.drink_requests for each row
when (new.status='cancelled' and old.status is distinct from new.status)
execute function private.queue_important_event_activity();

create index if not exists drink_requests_uncollected_idx on public.drink_requests(event_id,requester_id,completed_at,id)
where status='completed' and fulfilment_mode='pickup' and picked_up_at is null;

CREATE OR REPLACE FUNCTION private.guard_event_membership()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare state text;
begin
  if exists(select 1 from private.guest_account_merges where guest_id=new.user_id) then raise exception 'This guest profile is linked. Sign in to your account'; end if;
  -- Shared lock ordering: event, then membership/request, then tickets.
  perform 1 from public.events where id=new.event_id for update;
  if new.user_id is not null then
    select restriction into state from public.event_member_restrictions where event_id=new.event_id and user_id=new.user_id;
    if state='banned' then raise exception 'You are banned from this event'; end if;
    if state='kicked' then raise exception 'You were kicked from this event. Request to join again'; end if;
  end if;
  return new;
end $function$
;

CREATE OR REPLACE FUNCTION private.create_drink_request(target_event_id uuid, target_preset_id uuid, requested_name text, requested_alcohol text, requested_mixer text, requested_strength text, requested_notes text, requested_for text DEFAULT ''::text, requested_unassigned boolean DEFAULT false)
 RETURNS TABLE(request_id uuid, assigned_bartender_id uuid, assigned_bartender_name text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  current_user_id uuid := (select auth.uid());
  matched_profile_id uuid;
  separate_person_id uuid;
  saved_request_id uuid;
  typed_name text := nullif(btrim(requested_for), '');
  typed_handle text := regexp_replace(lower(coalesce(nullif(btrim(requested_for), ''), '')), '^@', '');
begin
  if current_user_id is null then raise exception 'Authentication required'; end if;
  if requested_strength not in ('none', 'light', 'standard', 'strong') then raise exception 'Choose a valid strength'; end if;
  if not exists (
    select 1 from public.events
    where id = target_event_id and status not in ('completed', 'cancelled')
  ) then raise exception 'This event is not accepting requests'; end if;
  if not exists (
    select 1 from public.event_people
    where event_id = target_event_id and user_id = current_user_id
  ) then raise exception 'Join this event to order a drink'; end if;
  if requested_unassigned and typed_name is null then
    raise exception 'Add the person''s name or handle';
  end if;

  if requested_unassigned then
    select profiles.id into matched_profile_id
    from public.event_people as people
    join public.profiles as profiles on profiles.id = people.user_id
    where people.event_id = target_event_id
      and (lower(profiles.handle) = typed_handle or (lower(btrim(profiles.display_name))=lower(typed_name)
        and (select count(*) from public.event_people ep join public.profiles pp on pp.id=ep.user_id where ep.event_id=target_event_id and lower(btrim(pp.display_name))=lower(typed_name))=1))
    limit 1;

    if matched_profile_id is null then
      insert into public.event_walk_up_people (event_id, name, created_by)
      values (target_event_id, typed_name, current_user_id)
      on conflict (event_id, lower(btrim(name)))
      do update set name = excluded.name
      returning id into separate_person_id;
    end if;
  end if;

  insert into public.drink_requests (
    event_id, requester_id, assigned_bartender_id, preset_id,
    drink_name, alcohol, mixer, strength, notes,
    walk_up, logged_by, for_name, walk_up_person_id
  ) values (
    target_event_id,
    case
      when not requested_unassigned then current_user_id
      when matched_profile_id is not null then matched_profile_id
      else null
    end,
    null,
    target_preset_id,
    trim(requested_name), nullif(trim(requested_alcohol), ''), nullif(trim(requested_mixer), ''),
    requested_strength, nullif(trim(requested_notes), ''),
    requested_unassigned,
    case when requested_unassigned then current_user_id end,
    case when requested_unassigned and matched_profile_id is null then typed_name end,
    separate_person_id
  ) returning id into saved_request_id;

  update public.events set status = 'live' where id = target_event_id and status = 'upcoming';
  return query select saved_request_id, null::uuid, 'Event bar'::text;
end;
$function$
;

create or replace function private.search_event_order_people(target_event_id uuid,search_term text)
returns table(user_id uuid,display_name text,handle text) language sql stable security definer set search_path='' as $$
 select p.id,p.display_name,p.handle from public.event_people e join public.profiles p on p.id=e.user_id
 where e.event_id=target_event_id and (select private.can_manage_event(target_event_id)) and length(btrim(search_term)) between 1 and 60
 and (strpos(lower(p.display_name),lower(btrim(search_term)))>0 or strpos(lower(p.handle),lower(btrim(search_term)))>0)
 order by case when lower(p.handle)=lower(btrim(search_term)) then 0 else 1 end,p.display_name,p.id limit 8
$$;
create or replace function public.search_event_order_people(target_event_id uuid,search_term text)
returns table(user_id uuid,display_name text,handle text) language sql stable set search_path='' as $$ select * from private.search_event_order_people(target_event_id,search_term) $$;
revoke all on function private.search_event_order_people(uuid,text) from public,anon;
revoke all on function public.search_event_order_people(uuid,text) from public,anon;
grant execute on function private.search_event_order_people(uuid,text),public.search_event_order_people(uuid,text) to authenticated;
