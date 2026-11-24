-- Event music: a host shares whatever is playing on their Android phone (Spotify, Samsung Music, ...) with the
-- event, and everyone in the event can see the track and send play / pause / skip / back to the host's phone.

create table if not exists public.event_now_playing (
  event_id uuid primary key references public.events(id) on delete cascade,
  host_id uuid not null references auth.users(id) on delete cascade,
  title text,
  artist text,
  album text,
  artwork text,                    -- small JPEG data URI, only re-sent when the track changes
  source_package text,
  source_name text,
  is_playing boolean not null default false,
  position_ms bigint,
  duration_ms bigint,
  position_at timestamptz,
  can_next boolean not null default true,
  can_previous boolean not null default true,
  updated_at timestamptz not null default now(),
  constraint event_now_playing_artwork_size check (artwork is null or length(artwork) <= 60000),
  constraint event_now_playing_text_size check (coalesce(length(title), 0) <= 300 and coalesce(length(artist), 0) <= 300 and coalesce(length(album), 0) <= 300)
);

alter table public.event_now_playing enable row level security;

drop policy if exists "Event people see the music" on public.event_now_playing;
create policy "Event people see the music" on public.event_now_playing for select to authenticated
  using (private.is_event_member(event_id) or exists (select from public.events e where e.id = event_id and e.owner_id = (select auth.uid())));

drop policy if exists "Hosts share their music" on public.event_now_playing;
create policy "Hosts share their music" on public.event_now_playing for insert to authenticated
  with check (host_id = (select auth.uid()) and private.can_manage_event(event_id));

-- Any host can take over the music (the row is one per event); a host can always stop their own share.
drop policy if exists "Hosts update the music" on public.event_now_playing;
create policy "Hosts update the music" on public.event_now_playing for update to authenticated
  using (private.can_manage_event(event_id))
  with check (host_id = (select auth.uid()) and private.can_manage_event(event_id));

drop policy if exists "Hosts stop the music share" on public.event_now_playing;
create policy "Hosts stop the music share" on public.event_now_playing for delete to authenticated
  using (host_id = (select auth.uid()) or private.can_manage_event(event_id));

create table if not exists public.event_music_commands (
  id bigint generated always as identity primary key,
  event_id uuid not null references public.events(id) on delete cascade,
  sender_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  action text not null check (action in ('play', 'pause', 'next', 'previous')),
  created_at timestamptz not null default now()
);
create index if not exists event_music_commands_event on public.event_music_commands (event_id, created_at desc);

alter table public.event_music_commands enable row level security;

-- Anyone in the event can press a button, but only while someone is sharing music there.
drop policy if exists "Event people control the music" on public.event_music_commands;
create policy "Event people control the music" on public.event_music_commands for insert to authenticated
  with check (
    sender_id = (select auth.uid())
    and (private.is_event_member(event_id) or exists (select from public.events e where e.id = event_id and e.owner_id = (select auth.uid())))
    and exists (select from public.event_now_playing n where n.event_id = event_music_commands.event_id)
  );

-- Only the phone that is sharing receives the button presses.
drop policy if exists "The sharing host receives controls" on public.event_music_commands;
create policy "The sharing host receives controls" on public.event_music_commands for select to authenticated
  using (exists (select from public.event_now_playing n where n.event_id = event_music_commands.event_id and n.host_id = (select auth.uid())));

-- Button presses are only useful for a moment: keep the table tiny, and stop anyone flooding it.
create or replace function private.event_music_command_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.event_music_commands where event_id = new.event_id and created_at < now() - interval '5 minutes';
  if (select count(*) from public.event_music_commands c where c.sender_id = new.sender_id and c.created_at > now() - interval '10 seconds') >= 8 then
    raise exception 'Slow down a little' using errcode = 'P0001';
  end if;
  return new;
end $$;

drop trigger if exists event_music_command_guard on public.event_music_commands;
create trigger event_music_command_guard before insert on public.event_music_commands
  for each row execute function private.event_music_command_guard();

grant select, insert, update, delete on public.event_now_playing to authenticated;
grant select, insert on public.event_music_commands to authenticated;

do $$ begin
  if not exists (select from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'event_now_playing') then
    alter publication supabase_realtime add table public.event_now_playing;
  end if;
  if not exists (select from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'event_music_commands') then
    alter publication supabase_realtime add table public.event_music_commands;
  end if;
end $$;
