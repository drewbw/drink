-- Song requests: anyone at an event asks for a song; whoever's phone is playing the event's music (or a host)
-- ticks it off once it's queued in their music app, or passes on it.

create table if not exists public.event_song_requests (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  requester_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  song text not null check (length(btrim(song)) between 1 and 160),
  status text not null default 'pending' check (status in ('pending', 'queued', 'skipped')),
  handled_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  handled_at timestamptz
);
create index if not exists event_song_requests_event on public.event_song_requests (event_id, created_at desc);

alter table public.event_song_requests enable row level security;

drop policy if exists "Event people see song requests" on public.event_song_requests;
create policy "Event people see song requests" on public.event_song_requests for select to authenticated
  using (private.is_event_member(event_id) or exists (select from public.events e where e.id = event_id and e.owner_id = (select auth.uid())));

drop policy if exists "Event people request songs" on public.event_song_requests;
create policy "Event people request songs" on public.event_song_requests for insert to authenticated
  with check (
    requester_id = (select auth.uid()) and status = 'pending' and handled_by is null
    and (private.is_event_member(event_id) or exists (select from public.events e where e.id = event_id and e.owner_id = (select auth.uid())))
    and exists (select from public.events e where e.id = event_id and e.status not in ('completed', 'cancelled'))
  );

-- The phone playing the music (or a host) works through the list.
drop policy if exists "The DJ handles song requests" on public.event_song_requests;
create policy "The DJ handles song requests" on public.event_song_requests for update to authenticated
  using (
    exists (select from public.event_now_playing n where n.event_id = event_song_requests.event_id and n.host_id = (select auth.uid()))
    or private.can_manage_event(event_id)
  )
  with check (handled_by = (select auth.uid()));

drop policy if exists "Requesters take back their song" on public.event_song_requests;
create policy "Requesters take back their song" on public.event_song_requests for delete to authenticated
  using (requester_id = (select auth.uid()) and status = 'pending');

grant select, insert, delete on public.event_song_requests to authenticated;
grant update (status, handled_by, handled_at) on public.event_song_requests to authenticated;

-- No flooding: a few requests a minute per person, and a cap on what's waiting from any one person.
create or replace function private.event_song_request_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.song := btrim(regexp_replace(new.song, '\s+', ' ', 'g'));
  if (select count(*) from public.event_song_requests r where r.requester_id = new.requester_id and r.created_at > now() - interval '1 minute') >= 4 then
    raise exception 'Slow down a little' using errcode = 'P0001';
  end if;
  if (select count(*) from public.event_song_requests r where r.requester_id = new.requester_id and r.event_id = new.event_id and r.status = 'pending') >= 5 then
    raise exception 'You have 5 songs waiting already' using errcode = 'P0001';
  end if;
  return new;
end $$;

drop trigger if exists event_song_request_guard on public.event_song_requests;
create trigger event_song_request_guard before insert on public.event_song_requests
  for each row execute function private.event_song_request_guard();

do $$ begin
  if not exists (select from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'event_song_requests') then
    alter publication supabase_realtime add table public.event_song_requests;
  end if;
end $$;
