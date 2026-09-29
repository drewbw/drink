-- Keep event and initial roster creation in one PostgREST transaction. Any invalid
-- guest or RLS failure aborts both inserts instead of leaving an orphan event.
create or replace function public.create_event_atomic(
  input_title text,
  input_event_type text,
  input_starts_at timestamptz,
  input_visibility text,
  input_own_role text,
  input_people jsonb default '[]'::jsonb
)
returns public.events
language plpgsql
security invoker
set search_path = ''
as $$
declare
  creator_id uuid := (select auth.uid());
  created_event public.events;
  host_name text;
  person jsonb;
begin
  if creator_id is null then
    raise exception 'Authentication required';
  end if;
  if input_people is null or jsonb_typeof(input_people) <> 'array' then
    raise exception 'People must be an array';
  end if;
  if jsonb_array_length(input_people) > 200 then
    raise exception 'An event can start with at most 200 people';
  end if;

  insert into public.events (owner_id, title, event_type, starts_at, status, visibility)
  values (
    creator_id,
    coalesce(nullif(btrim(input_title), ''), 'Untitled event'),
    coalesce(input_event_type, 'other'),
    coalesce(input_starts_at, now()),
    'upcoming',
    coalesce(input_visibility, 'private')
  ) returning * into created_event;

  select coalesce(nullif(btrim(display_name), ''), 'Host')
  into host_name
  from public.profiles
  where id = creator_id;

  insert into public.event_people (event_id, user_id, name, role, added_by)
  values (created_event.id, creator_id, coalesce(host_name, 'Host'),
    coalesce(input_own_role, 'host'), creator_id);

  for person in select value from jsonb_array_elements(input_people) loop
    if jsonb_typeof(person) <> 'object' then
      raise exception 'Each person must be an object';
    end if;
    insert into public.event_people (event_id, user_id, name, role, added_by)
    values (
      created_event.id,
      nullif(person->>'user_id', '')::uuid,
      btrim(person->>'name'),
      person->>'role',
      creator_id
    );
  end loop;

  return created_event;
end;
$$;

revoke all on function public.create_event_atomic(text,text,timestamptz,text,text,jsonb) from public, anon, authenticated;
grant execute on function public.create_event_atomic(text,text,timestamptz,text,text,jsonb) to authenticated;
