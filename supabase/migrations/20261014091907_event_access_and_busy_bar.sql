-- Member moderation is durable and enforced for every join path, including old installed apps.
create table public.event_member_restrictions (
  event_id uuid not null references public.events(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  restriction text not null check (restriction in ('kicked','banned')),
  removed_by uuid references public.profiles(id) on delete set null,
  removed_at timestamptz not null default now(),
  primary key(event_id,user_id)
);
create table public.event_access_requests (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  request_kind text not null check (request_kind in ('join','role')),
  requested_role text not null check (requested_role in ('guest','host','bartender')),
  status text not null default 'pending' check (status in ('pending','approved','declined','banned')),
  created_at timestamptz not null default now(),
  responded_at timestamptz,
  reviewed_by uuid references public.profiles(id) on delete set null,
  unique(event_id,user_id,request_kind)
);
create table public.event_access_notices (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  event_title text not null,
  message text not null,
  kind text not null,
  created_at timestamptz not null default now(),
  acknowledged_at timestamptz
);
alter table public.event_member_restrictions enable row level security;
alter table public.event_access_requests enable row level security;
alter table public.event_access_notices enable row level security;
revoke all on public.event_member_restrictions,public.event_access_requests,public.event_access_notices from anon,authenticated;
grant select on public.event_member_restrictions,public.event_access_requests,public.event_access_notices to authenticated;
create policy "Members read their own restriction" on public.event_member_restrictions for select to authenticated using (user_id=(select auth.uid()) or (select private.can_manage_event(event_id)));
create policy "Members and bar team read access requests" on public.event_access_requests for select to authenticated using (user_id=(select auth.uid()) or (select private.can_manage_event(event_id)));
create policy "Recipients read access notices" on public.event_access_notices for select to authenticated using (user_id=(select auth.uid()));
create index event_access_requests_pending on public.event_access_requests(event_id,created_at) where status='pending';
create index event_access_notices_unread on public.event_access_notices(user_id,created_at) where acknowledged_at is null;

create function private.guard_event_membership() returns trigger language plpgsql security definer set search_path='' as $$
declare state text;
begin
  -- Shared lock ordering: event, then membership/request, then tickets.
  perform 1 from public.events where id=new.event_id for update;
  if new.user_id is not null then
    select restriction into state from public.event_member_restrictions where event_id=new.event_id and user_id=new.user_id;
    if state='banned' then raise exception 'You are banned from this event'; end if;
    if state='kicked' then raise exception 'You were kicked from this event. Request to join again'; end if;
  end if;
  return new;
end $$;
revoke all on function private.guard_event_membership() from public,anon,authenticated;
create trigger guard_event_membership before insert or update on public.event_people for each row execute function private.guard_event_membership();

create function private.get_my_event_access(target_event_id uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare actor uuid:=auth.uid(); membership text; state text; request_status text;
begin
  if actor is null then raise exception 'Authentication required'; end if;
  select role into membership from public.event_people where event_id=target_event_id and user_id=actor;
  select restriction into state from public.event_member_restrictions where event_id=target_event_id and user_id=actor;
  select status into request_status from public.event_access_requests where event_id=target_event_id and user_id=actor and request_kind='join';
  return jsonb_build_object('role',membership,'restriction',state,'join_status',request_status,'removed',state is not null);
end $$;

create function private.kick_event_person(target_person_id uuid) returns void language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); person public.event_people%rowtype; room public.events%rowtype;
begin
  if actor is null then raise exception 'Authentication required'; end if;
  select * into person from public.event_people where id=target_person_id;
  if not found then raise exception 'This person has already left'; end if;
  select * into room from public.events where id=person.event_id for update;
  if room.status in ('completed','cancelled') then raise exception 'This event has ended'; end if;
  if not private.can_manage_event(room.id) then raise exception 'Only hosts and bartenders can kick someone'; end if;
  select * into person from public.event_people where id=target_person_id for update;
  if person.id is null then return; end if;
  if person.user_id=actor then raise exception 'Use Leave event to leave yourself'; end if;
  if person.user_id=room.owner_id then raise exception 'The event owner cannot be kicked'; end if;
  if person.user_id is not null then
    insert into public.event_member_restrictions(event_id,user_id,restriction,removed_by) values(room.id,person.user_id,'kicked',actor)
    on conflict(event_id,user_id) do update set restriction='kicked',removed_by=actor,removed_at=now();
    update public.drink_requests set status='cancelled' where event_id=room.id and requester_id=person.user_id and status='assigned';
    update public.drink_requests set assigned_bartender_id=null where event_id=room.id and assigned_bartender_id=person.user_id and status='assigned';
    update public.event_access_requests set status='declined',responded_at=now(),reviewed_by=actor where event_id=room.id and user_id=person.user_id and status='pending';
    insert into public.event_access_notices(event_id,user_id,event_title,message,kind) values(room.id,person.user_id,room.title,'The host kicked you from this event. You can request to join again.','kicked');
  end if;
  delete from public.event_people where id=person.id;
end $$;

create function private.request_event_reentry(target_event_id uuid) returns void language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); state text; room public.events%rowtype; prior public.event_access_requests%rowtype;
begin
  if actor is null then raise exception 'Authentication required'; end if;
  select * into room from public.events where id=target_event_id for update;
  if room.id is null or room.status in ('completed','cancelled') then raise exception 'This event has ended'; end if;
  select restriction into state from public.event_member_restrictions where event_id=room.id and user_id=actor;
  if state='banned' then raise exception 'You are banned from this event'; end if;
  if state is distinct from 'kicked' then raise exception 'Use the invitation to join this event'; end if;
  select * into prior from public.event_access_requests where event_id=room.id and user_id=actor and request_kind='join';
  if prior.status='pending' then return; end if;
  if prior.responded_at>now()-interval '5 minutes' then raise exception 'Please wait five minutes before requesting again'; end if;
  insert into public.event_access_requests(event_id,user_id,request_kind,requested_role) values(room.id,actor,'join','guest')
  on conflict(event_id,user_id,request_kind) do update set status='pending',requested_role='guest',created_at=now(),responded_at=null,reviewed_by=null;
end $$;

create function private.request_event_role_change(target_event_id uuid,requested_role text) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); room public.events%rowtype; current_role text; prior public.event_access_requests%rowtype;
begin
  if actor is null then raise exception 'Authentication required'; end if;
  if requested_role not in ('guest','host','bartender') then raise exception 'Choose a valid role'; end if;
  select * into room from public.events where id=target_event_id for update;
  if room.id is null or room.status in ('completed','cancelled') then raise exception 'This event has ended'; end if;
  select role into current_role from public.event_people where event_id=room.id and user_id=actor for update;
  if current_role is null then raise exception 'Join this event first'; end if;
  if current_role=requested_role then return jsonb_build_object('pending',false); end if;
  if requested_role in ('host','bartender') and exists(select 1 from auth.users where id=actor and is_anonymous) then raise exception 'Create an account before joining the bar team'; end if;
  if current_role='guest' and requested_role in ('host','bartender') then
    select * into prior from public.event_access_requests where event_id=room.id and user_id=actor and request_kind='role';
    if prior.status='pending' and prior.requested_role=requested_role then return jsonb_build_object('pending',true); end if;
    if prior.responded_at>now()-interval '5 minutes' then raise exception 'Please wait five minutes before requesting again'; end if;
    insert into public.event_access_requests(event_id,user_id,request_kind,requested_role) values(room.id,actor,'role',requested_role)
    on conflict(event_id,user_id,request_kind) do update set requested_role=excluded.requested_role,status='pending',created_at=now(),responded_at=null,reviewed_by=null;
    return jsonb_build_object('pending',true);
  end if;
  if actor=room.owner_id and requested_role='guest' then raise exception 'Hand over event ownership before becoming a guest'; end if;
  if requested_role='guest' and not exists(select 1 from public.event_people where event_id=room.id and user_id<>actor and role in ('host','bartender')) then raise exception 'Keep at least one host or bartender in the event'; end if;
  update public.event_people set role=requested_role where event_id=room.id and user_id=actor;
  if requested_role='guest' then update public.drink_requests set assigned_bartender_id=null where event_id=room.id and assigned_bartender_id=actor and status='assigned'; end if;
  update public.event_access_requests set status='declined',responded_at=now() where event_id=room.id and user_id=actor and request_kind='role' and status='pending';
  return jsonb_build_object('pending',false);
end $$;

create function private.respond_event_access_request(target_request_id uuid,request_kind text,decision text) returns void language plpgsql security definer set search_path='' as $$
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
      on conflict(event_id,user_id) do nothing;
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
end $$;

create function private.get_event_access_prompts() returns table(id uuid,kind text,event_id uuid,event_title text,name text,message text,requested_role text,created_at timestamptz) language plpgsql stable security definer set search_path='' as $$
#variable_conflict use_column
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  return query select n.id,'notice'::text,n.event_id,n.event_title,''::text,n.message,null::text,n.created_at from public.event_access_notices n where n.user_id=auth.uid() and n.acknowledged_at is null
  union all select r.id,r.request_kind,r.event_id,e.title,p.display_name,''::text,r.requested_role,r.created_at
    from public.event_access_requests r join public.events e on e.id=r.event_id join public.profiles p on p.id=r.user_id
    where r.status='pending' and e.status not in ('completed','cancelled') and r.user_id<>auth.uid() and private.can_manage_event(r.event_id)
  order by created_at limit 50;
end $$;
create function private.acknowledge_event_notice(notice_id uuid) returns void language plpgsql security definer set search_path='' as $$
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  update public.event_access_notices set acknowledged_at=now() where id=notice_id and user_id=auth.uid();
end $$;

-- Small authenticated invoker wrappers expose only the checked operations.
create function public.get_my_event_access(target_event_id uuid) returns jsonb language sql security invoker set search_path='' as $$ select private.get_my_event_access(target_event_id) $$;
create function public.kick_event_person(target_person_id uuid) returns void language sql security invoker set search_path='' as $$ select private.kick_event_person(target_person_id) $$;
create function public.request_event_reentry(target_event_id uuid) returns void language sql security invoker set search_path='' as $$ select private.request_event_reentry(target_event_id) $$;
create function public.request_event_role_change(target_event_id uuid,requested_role text) returns jsonb language sql security invoker set search_path='' as $$ select private.request_event_role_change(target_event_id,requested_role) $$;
create function public.respond_event_access_request(target_request_id uuid,request_kind text,decision text) returns void language sql security invoker set search_path='' as $$ select private.respond_event_access_request(target_request_id,request_kind,decision) $$;
create function public.get_event_access_prompts() returns table(id uuid,kind text,event_id uuid,event_title text,name text,message text,requested_role text,created_at timestamptz) language sql security invoker set search_path='' as $$ select * from private.get_event_access_prompts() $$;
create function public.acknowledge_event_notice(notice_id uuid) returns void language sql security invoker set search_path='' as $$ select private.acknowledge_event_notice(notice_id) $$;

-- Never trust the role query string. The database invitation is the authority.
create or replace function private.join_event_with_role(invite_token text,invite_code text,selected_role text)
returns table(event_id uuid,title text,event_type text,starts_at timestamptz,joined_role text) language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); room public.events%rowtype; allowed_role text:='guest'; member public.event_people%rowtype; member_name text;
begin
  if actor is null then raise exception 'Authentication required'; end if;
  if selected_role not in ('guest','host','bartender') then raise exception 'Choose a valid role'; end if;
  if nullif(btrim(invite_token),'') is not null then
    select e.* into room from public.event_invites i join public.events e on e.id=i.event_id where i.token=lower(btrim(invite_token)) and i.revoked_at is null;
    select role into allowed_role from public.event_invites where token=lower(btrim(invite_token)) and revoked_at is null;
  else select * into room from public.events where join_code=upper(btrim(invite_code)); end if;
  if room.id is null or room.status='cancelled' then raise exception 'Event not found'; end if;
  perform 1 from public.events where id=room.id for update;
  select * into member from public.event_people where event_people.event_id=room.id and user_id=actor;
  if member.id is not null then return query select room.id,room.title,room.event_type,room.starts_at,member.role; return; end if;
  if room.status='completed' then raise exception 'This event has ended'; end if;
  if selected_role<>allowed_role then raise exception 'This invitation does not grant that role'; end if;
  if selected_role<>'guest' and exists(select 1 from auth.users where id=actor and is_anonymous) then raise exception 'Create an account to join the bar team'; end if;
  select display_name into member_name from public.profiles where id=actor;
  insert into public.event_people(event_id,user_id,name,role,added_by) values(room.id,actor,coalesce(member_name,'Guest'),selected_role,actor) returning * into member;
  return query select room.id,room.title,room.event_type,room.starts_at,member.role;
end $$;

create function private.resolve_event_invite(invite_token text,invite_code text) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare room public.events%rowtype; allowed_role text:='guest';
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if nullif(btrim(invite_token),'') is not null then
    select e.* into room from public.event_invites i join public.events e on e.id=i.event_id where i.token=lower(btrim(invite_token)) and i.revoked_at is null;
    select role into allowed_role from public.event_invites where token=lower(btrim(invite_token)) and revoked_at is null;
  else select * into room from public.events where join_code=upper(btrim(invite_code)); end if;
  if room.id is null or room.status='cancelled' then raise exception 'Event not found'; end if;
  return jsonb_build_object('event_id',room.id,'title',room.title,'event_type',room.event_type,'starts_at',room.starts_at,'event_status',room.status,'invited_role',allowed_role,'access',private.get_my_event_access(room.id));
end $$;
create function public.resolve_event_invite(invite_token text default null,invite_code text default null) returns jsonb language sql security invoker set search_path='' as $$ select private.resolve_event_invite(invite_token,invite_code) $$;

create function private.get_event_server_counts(target_event_id uuid) returns table(served_by uuid,serves bigint) language plpgsql stable security definer set search_path='' as $$
begin
  if auth.uid() is null or not private.is_event_member(target_event_id) then raise exception 'Event access required'; end if;
  return query select d.served_by,count(*) from public.event_drinks d where d.event_id=target_event_id and d.served_by is not null group by d.served_by;
end $$;
create function public.get_event_server_counts(target_event_id uuid) returns table(served_by uuid,serves bigint) language sql security invoker set search_path='' as $$ select * from private.get_event_server_counts(target_event_id) $$;
create index if not exists event_drinks_server_counts on public.event_drinks(event_id,served_by);
create index if not exists drink_requests_live_cursor on public.drink_requests(event_id,id) where status='assigned';

create function private.get_recent_drink_orders(target_event_id uuid,result_limit integer) returns table(drink_name text,alcohol text,mixer text,strength text) language plpgsql stable security definer set search_path='' as $$
begin
  if auth.uid() is null or not private.is_event_member(target_event_id) then raise exception 'Event access required'; end if;
  return query with recent as (
    select r.drink_name,r.alcohol,r.mixer,r.strength,r.created_at from public.drink_requests r
    where r.status<>'cancelled' and ((private.can_manage_event(target_event_id) and r.event_id=target_event_id) or r.requester_id=auth.uid() or r.logged_by=auth.uid())
    order by r.created_at desc limit 100
  ), combos as (select distinct on (recent.drink_name,recent.alcohol,recent.mixer,recent.strength) * from recent order by recent.drink_name,recent.alcohol,recent.mixer,recent.strength,recent.created_at desc)
  select combos.drink_name,combos.alcohol,combos.mixer,combos.strength from combos order by combos.created_at desc limit least(12,greatest(1,result_limit));
end $$;
create function public.get_recent_drink_orders(target_event_id uuid,result_limit integer default 8) returns table(drink_name text,alcohol text,mixer text,strength text) language sql security invoker set search_path='' as $$ select * from private.get_recent_drink_orders(target_event_id,result_limit) $$;

-- Only the person who completed the ticket can undo it, during a short server-enforced window.
create or replace function private.reopen_drink_request(target_request_id uuid) returns table(request_id uuid,reopened boolean) language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); ticket public.drink_requests%rowtype;
begin
  if actor is null then raise exception 'Authentication required'; end if;
  select * into ticket from public.drink_requests where id=target_request_id;
  perform 1 from public.events where id=ticket.event_id and status not in ('completed','cancelled') for update;
  if not found then raise exception 'This event has ended'; end if;
  select * into ticket from public.drink_requests where id=target_request_id for update;
  if not private.can_manage_event(ticket.event_id) or ticket.assigned_bartender_id is distinct from actor then raise exception 'Only the person who delivered this drink can undo it'; end if;
  -- Allow the one-second UI window plus network travel; do not expose indefinite undo.
  if ticket.status<>'completed' or ticket.completed_at<clock_timestamp()-interval '8 seconds' then raise exception 'The undo window has closed'; end if;
  delete from public.event_drinks where event_drinks.request_id=ticket.id;
  update public.drink_requests set status='assigned',completed_at=null,assigned_bartender_id=null where id=ticket.id;
  return query select ticket.id,true;
end $$;

-- Store releases are announced only when an actual store release is available.
create table public.app_release_policy (
  platform text primary key check (platform in ('android','ios')),
  latest_build integer not null check (latest_build>0),
  minimum_build integer not null default 1 check (minimum_build>0 and minimum_build<=latest_build),
  version text not null,
  store_url text not null check (store_url like 'https://play.google.com/%' or store_url like 'https://apps.apple.com/%'),
  message text not null default 'A new version of drink2 is available.',
  published_at timestamptz not null default now()
);
alter table public.app_release_policy enable row level security;
revoke all on public.app_release_policy from anon,authenticated;
grant select on public.app_release_policy to anon,authenticated;
create policy "Read published release policy" on public.app_release_policy for select to anon,authenticated using (true);

-- A one-time link preserves a guest's event/history when they sign into an existing account.
create table private.guest_account_links(token_hash text primary key,guest_id uuid not null references public.profiles(id) on delete cascade,expires_at timestamptz not null);
alter table private.guest_account_links enable row level security;
revoke all on private.guest_account_links from public,anon,authenticated;
create function private.begin_guest_account_link() returns text language plpgsql security definer set search_path='' as $$
declare token text:=replace(gen_random_uuid()::text||gen_random_uuid()::text,'-','');
begin
  if auth.uid() is null or not exists(select 1 from auth.users where id=auth.uid() and is_anonymous) then raise exception 'Guest session required'; end if;
  delete from private.guest_account_links where guest_id=auth.uid() or expires_at<now();
  insert into private.guest_account_links values(encode(sha256(convert_to(token,'UTF8')),'hex'),auth.uid(),now()+interval '15 minutes');
  return token;
end $$;
create function private.finish_guest_account_link(token text) returns void language plpgsql security definer set search_path='' as $$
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
      insert into public.event_people(event_id,user_id,name,role,added_by) values(member.event_id,actor,coalesce(member_name,member.name),'guest',actor) on conflict(event_id,user_id) do nothing;
    end if;
    delete from public.event_people where id=member.id;
  end loop;
  update public.drink_requests set requester_id=actor where requester_id=guest;
  update public.drink_requests set order_actor_id=actor where order_actor_id=guest;
  update public.event_access_notices set user_id=actor where user_id=guest;
  update public.event_photos set uploader_id=actor where uploader_id=guest;
end $$;
create function public.begin_guest_account_link() returns text language sql security invoker set search_path='' as $$ select private.begin_guest_account_link() $$;
create function public.finish_guest_account_link(token text) returns void language sql security invoker set search_path='' as $$ select private.finish_guest_account_link(token) $$;

do $$ declare f record; begin
  for f in select n.nspname,p.oid::regprocedure as signature from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('private','public') and p.proname in ('get_my_event_access','kick_event_person','request_event_reentry','request_event_role_change','respond_event_access_request','get_event_access_prompts','acknowledge_event_notice','resolve_event_invite','get_event_server_counts','get_recent_drink_orders','begin_guest_account_link','finish_guest_account_link') loop
    execute format('revoke all on function %s from public,anon',f.signature);
    execute format('grant execute on function %s to authenticated',f.signature);
  end loop;
end $$;

alter publication supabase_realtime add table public.event_access_requests,public.event_access_notices;

alter table public.drink_requests add column client_order_key text check(length(client_order_key)<=80);
alter table public.drink_requests add column order_actor_id uuid references public.profiles(id) on delete set null;
create unique index drink_requests_idempotency on public.drink_requests(order_actor_id,client_order_key) where client_order_key is not null;
create function private.create_drink_request_idempotent(target_event_id uuid,target_preset_id uuid,requested_name text,requested_alcohol text,requested_mixer text,requested_strength text,requested_notes text,requested_for text,requested_unassigned boolean,client_order_key text)
returns table(request_id uuid,assigned_bartender_id uuid,assigned_bartender_name text) language plpgsql security definer set search_path='' as $$
#variable_conflict use_column
declare actor uuid:=auth.uid(); prior public.drink_requests%rowtype; created record;
begin
  if actor is null then raise exception 'Authentication required'; end if;
  perform 1 from public.events where id=target_event_id for update;
  if not private.is_event_member(target_event_id) then raise exception 'Join this event to order a drink'; end if;
  if client_order_key is not null then
    if length(client_order_key)>80 or length(client_order_key)<10 then raise exception 'Invalid order key'; end if;
    select * into prior from public.drink_requests where order_actor_id=actor and drink_requests.client_order_key=create_drink_request_idempotent.client_order_key;
    if prior.id is not null then
      if prior.event_id<>target_event_id then raise exception 'This order key belongs to another event'; end if;
      return query select prior.id,prior.assigned_bartender_id,coalesce((select display_name from public.profiles where id=prior.assigned_bartender_id),'Event bar'); return;
    end if;
  end if;
  select * into created from private.create_drink_request(target_event_id,target_preset_id,requested_name,requested_alcohol,requested_mixer,requested_strength,requested_notes,requested_for,requested_unassigned);
  update public.drink_requests set order_actor_id=actor,client_order_key=create_drink_request_idempotent.client_order_key where id=created.request_id;
  return query select created.request_id,created.assigned_bartender_id,created.assigned_bartender_name;
end $$;
revoke all on function private.create_drink_request_idempotent(uuid,uuid,text,text,text,text,text,text,boolean,text) from public,anon;
grant execute on function private.create_drink_request_idempotent(uuid,uuid,text,text,text,text,text,text,boolean,text) to authenticated;
drop function public.create_drink_request(uuid,uuid,text,text,text,text,text,text,boolean);
create function public.create_drink_request(target_event_id uuid,target_preset_id uuid,requested_name text,requested_alcohol text,requested_mixer text,requested_strength text,requested_notes text,requested_for text default '',requested_unassigned boolean default false,client_order_key text default null)
returns table(request_id uuid,assigned_bartender_id uuid,assigned_bartender_name text) language sql security invoker set search_path='' as $$ select * from private.create_drink_request_idempotent(target_event_id,target_preset_id,requested_name,requested_alcohol,requested_mixer,requested_strength,requested_notes,requested_for,requested_unassigned,client_order_key) $$;
revoke all on function public.create_drink_request(uuid,uuid,text,text,text,text,text,text,boolean,text) from public,anon;
grant execute on function public.create_drink_request(uuid,uuid,text,text,text,text,text,text,boolean,text) to authenticated;

-- Serialize ordering and completion against event closure and moderation.
create function private.lock_live_order_event() returns trigger language plpgsql security definer set search_path='' as $$
begin
  perform 1 from public.events where id=new.event_id and status not in ('completed','cancelled') for update;
  if not found then raise exception 'This event has ended'; end if;
  return new;
end $$;
revoke all on function private.lock_live_order_event() from public,anon,authenticated;
create trigger a_lock_live_order_event before insert on public.drink_requests for each row execute function private.lock_live_order_event();

create or replace function private.complete_drink_request(target_request_id uuid) returns table(request_id uuid,event_id uuid,completed boolean) language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); ticket public.drink_requests%rowtype; room_status text;
begin
  if actor is null then raise exception 'Authentication required'; end if;
  select * into ticket from public.drink_requests where id=target_request_id;
  if ticket.id is null then raise exception 'This order no longer exists'; end if;
  select status into room_status from public.events where id=ticket.event_id for update;
  select * into ticket from public.drink_requests where id=target_request_id for update;
  if not private.can_manage_event(ticket.event_id) then raise exception 'Only the bar team can complete an order'; end if;
  if ticket.status='completed' then return query select ticket.id,ticket.event_id,true; return; end if;
  if ticket.status<>'assigned' then raise exception 'This order was cancelled'; end if;
  if room_status in ('completed','cancelled') then raise exception 'This event has ended'; end if;
  update public.drink_requests set status='completed',completed_at=clock_timestamp(),assigned_bartender_id=actor,assigned_at=coalesce(ticket.assigned_at,now()) where id=ticket.id;
  insert into public.event_drinks(event_id,served_by,request_id) values(ticket.event_id,actor,ticket.id) on conflict(request_id) where request_id is not null do nothing;
  return query select ticket.id,ticket.event_id,true;
end $$;

CREATE OR REPLACE FUNCTION private.get_event_dashboard(target_event_id uuid)
 RETURNS TABLE(event_id uuid, viewer_role text, can_manage boolean, total_drinks bigint, guest_count bigint, host_count bigint, bartender_count bigint, photo_count bigint, top_bartender_name text, top_bartender_drinks bigint, duration_minutes integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  current_user_id uuid := (select auth.uid());
begin
  if current_user_id is null or not (
    (select private.owns_event(target_event_id))
    or (select private.is_event_member(target_event_id))
  ) then
    raise exception 'Event access required';
  end if;

  return query
  with current_membership as (
    select members.role
    from public.event_people as members
    where members.event_id = target_event_id
      and members.user_id = current_user_id
    limit 1
  ), top_server as (
    select profiles.display_name, count(*) as serves
    from public.event_drinks as drinks
    join public.profiles on profiles.id = drinks.served_by
    join public.event_people as members
      on members.event_id = drinks.event_id
      and members.user_id = drinks.served_by
      and members.role in ('host','bartender')
    where drinks.event_id = target_event_id
    group by profiles.id, profiles.display_name
    order by serves desc, profiles.display_name
    limit 1
  )
  select
    events.id,
    coalesce((select current_membership.role from current_membership), case when events.owner_id = current_user_id then 'host' else 'guest' end),
    (select private.can_manage_event(target_event_id)),
    (select count(*) from public.event_drinks as drinks where drinks.event_id = target_event_id),
    (select count(*) from public.event_people as members where members.event_id = target_event_id and members.role = 'guest'),
    (select count(*) from public.event_people as members where members.event_id = target_event_id and members.role = 'host'),
    (select count(*) from public.event_people as members where members.event_id = target_event_id and members.role = 'bartender'),
    (select count(*) from public.event_photos as photos where photos.event_id = target_event_id),
    coalesce((select top_server.display_name from top_server), 'No serves logged'),
    coalesce((select top_server.serves from top_server), 0),
    greatest(0, floor(extract(epoch from (coalesce(events.ended_at, now()) - events.starts_at)) / 60)::integer)
  from public.events as events
  where events.id = target_event_id;
end;
$function$
