-- Being part of an event at any point counts towards a profile's events, for good.
-- Leaving, being removed or declining used to delete the event_people row, and the event fell out of the count.

create table if not exists private.event_attendance (
  event_id uuid not null references public.events(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  first_at timestamptz not null default now(),
  primary key (event_id, user_id)
);
create index if not exists event_attendance_user on private.event_attendance(user_id);
alter table private.event_attendance enable row level security;
revoke all on private.event_attendance from anon, authenticated;

create or replace function private.remember_event_attendance()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.user_id is not null then
    insert into private.event_attendance(event_id, user_id, first_at)
    select new.event_id, new.user_id, coalesce(new.created_at, now())
    where exists (select 1 from public.profiles p where p.id = new.user_id)
    on conflict do nothing;
  end if;
  return new;
end;
$$;

drop trigger if exists remember_event_attendance on public.event_people;
create trigger remember_event_attendance
after insert or update of user_id on public.event_people
for each row execute function private.remember_event_attendance();

-- Everyone on a guest list today, plus anyone whose orders or pours show they were there before they left.
insert into private.event_attendance(event_id, user_id, first_at)
select s.event_id, s.user_id, min(s.at)
from (
  select ep.event_id, ep.user_id, ep.created_at as at from public.event_people ep where ep.user_id is not null
  union all select r.event_id, r.requester_id, r.created_at from public.drink_requests r where r.requester_id is not null
  union all select d.event_id, d.served_by, d.created_at from public.event_drinks d where d.served_by is not null
) s
join public.events e on e.id = s.event_id
join public.profiles p on p.id = s.user_id
group by s.event_id, s.user_id
on conflict do nothing;

-- The profile count and the lists behind it read the lasting record instead of the current guest list.
do $$
declare
  fn text;
  def text;
  patched text;
begin
  foreach fn in array array[
    'private.get_public_profile_stats(uuid)',
    'private.get_public_profile_activity(uuid,text)',
    'private.profile_events(uuid)'
  ] loop
    if to_regprocedure(fn) is null then
      if fn like '%profile_events%' then continue; end if;
      raise exception '% not found', fn;
    end if;
    def := pg_get_functiondef(to_regprocedure(fn));
    patched := regexp_replace(def,
      'public\.event_people ep where ep\.event_id\s*=\s*e\.id and ep\.user_id\s*=',
      'private.event_attendance ep where ep.event_id=e.id and ep.user_id=', 'g');
    if patched = def then raise exception 'membership check not found in %', fn; end if;
    if patched ~ 'public\.event_people' then raise exception 'unexpected event_people use left in %', fn; end if;
    execute patched;
  end loop;
end;
$$;
