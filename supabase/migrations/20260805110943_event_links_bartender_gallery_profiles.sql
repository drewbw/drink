create table public.event_invites (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  token text not null default lower(replace(gen_random_uuid()::text, '-', '')),
  role text not null check (role in ('guest', 'friend')),
  created_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  constraint event_invites_token_format check (token ~ '^[a-f0-9]{32}$'),
  constraint event_invites_event_role_unique unique (event_id, role),
  constraint event_invites_token_unique unique (token)
);

create index event_invites_created_by_idx on public.event_invites (created_by);

create table public.bartender_requests (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  requester_id uuid not null references auth.users(id) on delete cascade,
  invitee_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined')),
  created_at timestamptz not null default now(),
  responded_at timestamptz,
  constraint bartender_requests_people_differ check (requester_id <> invitee_id),
  constraint bartender_requests_event_invitee_unique unique (event_id, invitee_id)
);

create index bartender_requests_requester_idx on public.bartender_requests (requester_id);
create index bartender_requests_invitee_status_idx on public.bartender_requests (invitee_id, status);

create table public.event_photos (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  uploader_id uuid not null references auth.users(id) on delete cascade,
  storage_path text not null unique,
  created_at timestamptz not null default now()
);

create index event_photos_event_created_idx on public.event_photos (event_id, created_at desc);
create index event_photos_uploader_idx on public.event_photos (uploader_id);

alter table public.event_invites enable row level security;
alter table public.bartender_requests enable row level security;
alter table public.event_photos enable row level security;

grant select on public.event_invites to authenticated;
grant select on public.bartender_requests to authenticated;
grant select, insert, delete on public.event_photos to authenticated;

create policy "Owners can read event invites"
on public.event_invites for select
to authenticated
using ((select private.owns_event(event_id)));

create policy "Request participants can read bartender requests"
on public.bartender_requests for select
to authenticated
using ((select auth.uid()) in (requester_id, invitee_id));

create or replace function private.is_event_member(target_event_id uuid)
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
  );
$$;

create or replace function private.can_upload_event_photo(target_event_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select private.owns_event(target_event_id)) or exists (
    select 1
    from public.event_people
    where event_id = target_event_id
      and user_id = (select auth.uid())
      and role = 'bartender'
  );
$$;

create or replace function private.event_id_from_storage_path(object_name text)
returns uuid
language plpgsql
immutable
security invoker
set search_path = ''
as $$
declare
  folder text := split_part(object_name, '/', 1);
begin
  if folder ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' then
    return folder::uuid;
  end if;
  return null;
end;
$$;

revoke all on function private.is_event_member(uuid) from public, anon, authenticated;
revoke all on function private.can_upload_event_photo(uuid) from public, anon, authenticated;
revoke all on function private.event_id_from_storage_path(text) from public, anon, authenticated;
grant execute on function private.is_event_member(uuid) to authenticated;
grant execute on function private.can_upload_event_photo(uuid) to authenticated;
grant execute on function private.event_id_from_storage_path(text) to authenticated;

create policy "Event members can read gallery rows"
on public.event_photos for select
to authenticated
using (
  (select private.owns_event(event_id))
  or (select private.is_event_member(event_id))
);

create policy "Hosts and bartenders can add gallery rows"
on public.event_photos for insert
to authenticated
with check (
  uploader_id = (select auth.uid())
  and (select private.can_upload_event_photo(event_id))
);

create policy "Uploaders and hosts can remove gallery rows"
on public.event_photos for delete
to authenticated
using (
  uploader_id = (select auth.uid())
  or (select private.owns_event(event_id))
);

create or replace function private.create_event_invites()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.event_invites (event_id, role, created_by)
  values (new.id, 'guest', new.owner_id), (new.id, 'friend', new.owner_id)
  on conflict (event_id, role) do nothing;
  return new;
end;
$$;

revoke all on function private.create_event_invites() from public, anon, authenticated;

create trigger create_event_invites_after_insert
after insert on public.events
for each row execute procedure private.create_event_invites();

insert into public.event_invites (event_id, role, created_by)
select events.id, invite_role.role, events.owner_id
from public.events
cross join (values ('guest'), ('friend')) as invite_role(role)
on conflict (event_id, role) do nothing;

create or replace function public.join_event_by_token(invite_token text)
returns table (
  event_id uuid,
  title text,
  event_type text,
  starts_at timestamptz,
  joined_role text
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := (select auth.uid());
  matched_invite public.event_invites%rowtype;
  matched_event public.events%rowtype;
  current_person public.event_people%rowtype;
  member_name text;
begin
  if current_user_id is null then
    raise exception 'Authentication required';
  end if;

  select * into matched_invite
  from public.event_invites
  where token = lower(trim(invite_token))
    and revoked_at is null
  limit 1;

  if matched_invite.id is null then
    raise exception 'Invitation not found';
  end if;

  select * into matched_event
  from public.events
  where id = matched_invite.event_id
    and status <> 'cancelled';

  if matched_event.id is null then
    raise exception 'Event not found';
  end if;

  if matched_event.owner_id <> current_user_id then
    select * into current_person
    from public.event_people
    where event_people.event_id = matched_event.id
      and event_people.user_id = current_user_id
    limit 1;

    if current_person.id is null then
      select display_name into member_name
      from public.profiles
      where id = current_user_id;

      insert into public.event_people (event_id, user_id, name, role, added_by)
      values (
        matched_event.id,
        current_user_id,
        coalesce(nullif(trim(member_name), ''), 'Guest'),
        matched_invite.role,
        current_user_id
      );
    elsif current_person.role = 'guest' and matched_invite.role = 'friend' then
      update public.event_people
      set role = 'friend'
      where id = current_person.id;
    end if;
  end if;

  return query select
    matched_event.id,
    matched_event.title,
    matched_event.event_type,
    matched_event.starts_at,
    matched_invite.role;
end;
$$;

revoke all on function public.join_event_by_token(text) from public, anon, authenticated;
grant execute on function public.join_event_by_token(text) to authenticated;

create or replace function public.request_bartender(target_event_id uuid, target_handle text)
returns table (request_id uuid, invitee_name text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := (select auth.uid());
  target_profile public.profiles%rowtype;
  saved_request public.bartender_requests%rowtype;
begin
  if current_user_id is null or not (select private.owns_event(target_event_id)) then
    raise exception 'Only the event host can invite bartenders';
  end if;

  select * into target_profile
  from public.profiles
  where lower(handle) = lower(trim(leading '@' from target_handle))
  limit 1;

  if target_profile.id is null then
    raise exception 'Profile not found';
  end if;
  if target_profile.id = current_user_id then
    raise exception 'The host cannot invite themselves';
  end if;

  insert into public.bartender_requests (event_id, requester_id, invitee_id)
  values (target_event_id, current_user_id, target_profile.id)
  on conflict (event_id, invitee_id) do update
  set status = 'pending', requester_id = excluded.requester_id, created_at = now(), responded_at = null
  returning * into saved_request;

  return query select saved_request.id, target_profile.display_name;
end;
$$;

revoke all on function public.request_bartender(uuid, text) from public, anon, authenticated;
grant execute on function public.request_bartender(uuid, text) to authenticated;

create or replace function public.pending_bartender_requests()
returns table (
  request_id uuid,
  event_id uuid,
  event_title text,
  host_name text,
  created_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    requests.id,
    requests.event_id,
    events.title,
    profiles.display_name,
    requests.created_at
  from public.bartender_requests as requests
  join public.events as events on events.id = requests.event_id
  join public.profiles as profiles on profiles.id = requests.requester_id
  where requests.invitee_id = (select auth.uid())
    and requests.status = 'pending'
    and events.status <> 'cancelled'
  order by requests.created_at;
$$;

revoke all on function public.pending_bartender_requests() from public, anon, authenticated;
grant execute on function public.pending_bartender_requests() to authenticated;

create or replace function public.respond_bartender_request(target_request_id uuid, accept_request boolean)
returns table (event_id uuid, accepted boolean)
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := (select auth.uid());
  matched_request public.bartender_requests%rowtype;
  member_name text;
  existing_person_id uuid;
begin
  if current_user_id is null then
    raise exception 'Authentication required';
  end if;

  select * into matched_request
  from public.bartender_requests
  where id = target_request_id
    and invitee_id = current_user_id
    and status = 'pending'
  for update;

  if matched_request.id is null then
    raise exception 'Bartender request not found';
  end if;

  update public.bartender_requests
  set status = case when accept_request then 'accepted' else 'declined' end,
      responded_at = now()
  where id = matched_request.id;

  if accept_request then
    select display_name into member_name from public.profiles where id = current_user_id;
    select id into existing_person_id
    from public.event_people
    where event_people.event_id = matched_request.event_id
      and event_people.user_id = current_user_id
    limit 1;

    if existing_person_id is null then
      insert into public.event_people (event_id, user_id, name, role, added_by)
      values (matched_request.event_id, current_user_id, coalesce(member_name, 'Bartender'), 'bartender', matched_request.requester_id);
    else
      update public.event_people
      set role = 'bartender', name = coalesce(member_name, name), added_by = matched_request.requester_id
      where id = existing_person_id;
    end if;
  end if;

  return query select matched_request.event_id, accept_request;
end;
$$;

revoke all on function public.respond_bartender_request(uuid, boolean) from public, anon, authenticated;
grant execute on function public.respond_bartender_request(uuid, boolean) to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('event-photos', 'event-photos', false, 15728640, array['image/jpeg', 'image/png', 'image/heic', 'image/heif']),
  ('avatars', 'avatars', true, 8388608, array['image/jpeg', 'image/png', 'image/heic', 'image/heif'])
on conflict (id) do nothing;

create policy "Event members can read event photo objects"
on storage.objects for select
to authenticated
using (
  bucket_id = 'event-photos'
  and (
    (select private.owns_event(private.event_id_from_storage_path(name)))
    or (select private.is_event_member(private.event_id_from_storage_path(name)))
  )
);

create policy "Hosts and bartenders can upload event photo objects"
on storage.objects for insert
to authenticated
with check (
  bucket_id = 'event-photos'
  and (select private.can_upload_event_photo(private.event_id_from_storage_path(name)))
);

create policy "Uploaders and hosts can remove event photo objects"
on storage.objects for delete
to authenticated
using (
  bucket_id = 'event-photos'
  and (
    owner_id = (select auth.uid()::text)
    or (select private.owns_event(private.event_id_from_storage_path(name)))
  )
);

create policy "Avatar images are publicly readable"
on storage.objects for select
to anon, authenticated
using (bucket_id = 'avatars');

create policy "Users can upload their own avatar"
on storage.objects for insert
to authenticated
with check (
  bucket_id = 'avatars'
  and split_part(name, '/', 1) = (select auth.uid()::text)
);

create policy "Users can update their own avatar"
on storage.objects for update
to authenticated
using (bucket_id = 'avatars' and owner_id = (select auth.uid()::text))
with check (
  bucket_id = 'avatars'
  and owner_id = (select auth.uid()::text)
  and split_part(name, '/', 1) = (select auth.uid()::text)
);

create policy "Users can remove their own avatar"
on storage.objects for delete
to authenticated
using (bucket_id = 'avatars' and owner_id = (select auth.uid()::text));

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'bartender_requests'
  ) then
    alter publication supabase_realtime add table public.bartender_requests;
  end if;
end;
$$;
