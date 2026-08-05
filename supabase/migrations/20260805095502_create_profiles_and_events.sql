create schema if not exists private;

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  handle text not null,
  display_name text not null,
  avatar_url text,
  bio text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint profiles_handle_format check (handle ~ '^[a-z0-9_]{3,20}$'),
  constraint profiles_display_name_length check (char_length(display_name) between 1 and 50),
  constraint profiles_bio_length check (bio is null or char_length(bio) <= 160)
);

-- The expression index makes handles case-insensitively unique at the database
-- layer, including when two people attempt to claim one at the same instant.
create unique index profiles_handle_unique on public.profiles (lower(handle));

create table public.events (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  title text not null,
  starts_at timestamptz not null,
  status text not null default 'upcoming'
    check (status in ('upcoming', 'live', 'completed', 'cancelled')),
  created_at timestamptz not null default now()
);

create index events_owner_id_idx on public.events (owner_id);
create index events_starts_at_idx on public.events (starts_at desc);

alter table public.profiles enable row level security;
alter table public.events enable row level security;

grant select on public.profiles to anon, authenticated;
grant insert, update on public.profiles to authenticated;
grant select, insert, update, delete on public.events to authenticated;

create policy "Profiles are publicly readable"
on public.profiles for select
to anon, authenticated
using (true);

create policy "Users can insert their own profile"
on public.profiles for insert
to authenticated
with check ((select auth.uid()) = id);

create policy "Users can update their own profile"
on public.profiles for update
to authenticated
using ((select auth.uid()) = id)
with check ((select auth.uid()) = id);

create policy "Owners can read their events"
on public.events for select
to authenticated
using ((select auth.uid()) = owner_id);

create policy "Owners can create events"
on public.events for insert
to authenticated
with check ((select auth.uid()) = owner_id);

create policy "Owners can update events"
on public.events for update
to authenticated
using ((select auth.uid()) = owner_id)
with check ((select auth.uid()) = owner_id);

create policy "Owners can delete events"
on public.events for delete
to authenticated
using ((select auth.uid()) = owner_id);

-- Give accounts created before this migration a safe starter profile. They can
-- replace the generated handle from the profile editor.
insert into public.profiles (id, handle, display_name)
select
  id,
  'member_' || left(replace(id::text, '-', ''), 13),
  left(trim(coalesce(raw_user_meta_data ->> 'display_name', split_part(email, '@', 1), 'Member')), 50)
from auth.users
on conflict (id) do nothing;

create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  requested_handle text;
  requested_name text;
begin
  requested_handle := lower(regexp_replace(
    coalesce(new.raw_user_meta_data ->> 'handle', split_part(new.email, '@', 1)),
    '[^a-zA-Z0-9_]', '', 'g'
  ));
  requested_handle := left(requested_handle, 20);

  if char_length(requested_handle) < 3 then
    requested_handle := 'member_' || left(replace(new.id::text, '-', ''), 8);
  end if;

  requested_name := trim(coalesce(
    new.raw_user_meta_data ->> 'display_name',
    split_part(new.email, '@', 1),
    'Member'
  ));

  insert into public.profiles (id, handle, display_name)
  values (new.id, requested_handle, left(requested_name, 50));

  return new;
end;
$$;

revoke all on function private.handle_new_user() from public, anon, authenticated;

create trigger on_auth_user_created
after insert on auth.users
for each row execute procedure private.handle_new_user();
