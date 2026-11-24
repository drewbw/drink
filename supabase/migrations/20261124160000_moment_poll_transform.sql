-- Poll stickers can be pinched to resize and twisted to rotate: keep their scale and angle so everyone sees the
-- sticker exactly as it was placed.

alter table private.moment_polls add column if not exists scale real not null default 1 check (scale between .5 and 2);
alter table private.moment_polls add column if not exists rotation real not null default 0 check (rotation between -3.1416 and 3.1416);
alter table private.moment_polls alter column style set default 'lime';

create or replace function public.moment_poll_api(operation text, payload jsonb default '{}'::jsonb)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  post uuid;
  saved private.moment_posts;
  poll private.moment_polls;
  choices text[];
  pick smallint;
  ids uuid[];
  turn real;
begin
  if actor is null then raise exception 'Please sign in again.' using errcode = '42501'; end if;
  if jsonb_typeof(payload) <> 'object' or octet_length(payload::text) > 16384 then raise exception 'Invalid request.'; end if;

  if operation = 'attach' then
    post := (payload->>'id')::uuid;
    select * into saved from private.moment_posts where id = post;
    if not found or saved.author_id <> actor or saved.deleted_at is not null then raise exception 'Post unavailable.'; end if;
    if saved.published_at is not null then return jsonb_build_object('ok', true); end if;
    if payload->'poll' is null or jsonb_typeof(payload->'poll') = 'null' then
      delete from private.moment_polls where post_id = post;
      return jsonb_build_object('ok', true);
    end if;
    if jsonb_typeof(payload->'poll'->'options') <> 'array' then raise exception 'Add 2 to 4 options.'; end if;
    select array_agg(left(btrim(o), 40) order by n) into choices
      from jsonb_array_elements_text(payload->'poll'->'options') with ordinality t(o, n) where btrim(o) <> '';
    if coalesce(cardinality(choices), 0) not between 2 and 4 then raise exception 'Add 2 to 4 options.'; end if;
    if char_length(btrim(coalesce(payload->'poll'->>'question', ''))) not between 1 and 80 then raise exception 'Ask a question (up to 80 characters).'; end if;
    -- Angles wrap into -pi..pi.
    turn := coalesce((payload->'poll'->>'rotation')::real, 0);
    turn := turn - 2 * pi() * floor((turn + pi()) / (2 * pi()));
    insert into private.moment_polls (post_id, question, options, x, y, style, scale, rotation)
    values (post, btrim(payload->'poll'->>'question'), choices,
      least(1, greatest(0, coalesce((payload->'poll'->>'x')::real, .5))), least(1, greatest(0, coalesce((payload->'poll'->>'y')::real, .4))),
      coalesce(nullif(payload->'poll'->>'style', ''), 'lime'),
      least(2, greatest(.5, coalesce((payload->'poll'->>'scale')::real, 1))), least(3.1416, greatest(-3.1416, turn)))
    on conflict (post_id) do update set question = excluded.question, options = excluded.options, x = excluded.x, y = excluded.y,
      style = excluded.style, scale = excluded.scale, rotation = excluded.rotation;
    return jsonb_build_object('ok', true);

  elsif operation = 'get' then
    if jsonb_typeof(payload->'ids') <> 'array' or jsonb_array_length(payload->'ids') > 40 then raise exception 'Invalid request.'; end if;
    select coalesce(array_agg(x::uuid), '{}') into ids from jsonb_array_elements_text(payload->'ids') x;
    return coalesce((
      select jsonb_object_agg(p.post_id, jsonb_build_object(
        'question', p.question, 'options', to_jsonb(p.options), 'x', p.x, 'y', p.y, 'style', p.style, 'scale', p.scale, 'rotation', p.rotation,
        'mine', m.author_id = actor,
        'my_vote', (select v.choice from private.moment_poll_votes v where v.post_id = p.post_id and v.voter_id = actor),
        'total', (select count(*) from private.moment_poll_votes v where v.post_id = p.post_id),
        'counts', case when m.author_id = actor or exists (select from private.moment_poll_votes v where v.post_id = p.post_id and v.voter_id = actor)
          then (select jsonb_agg((select count(*) from private.moment_poll_votes v where v.post_id = p.post_id and v.choice = i - 1) order by i) from generate_subscripts(p.options, 1) i)
          else null end,
        'voters', case when m.author_id = actor then coalesce((
          select jsonb_agg(jsonb_build_object('id', v.voter_id, 'name', pr.display_name, 'avatar_url', pr.avatar_url, 'choice', v.choice) order by v.created_at desc)
          from private.moment_poll_votes v join public.profiles pr on pr.id = v.voter_id where v.post_id = p.post_id), '[]'::jsonb) else null end))
      from private.moment_polls p join private.moment_posts m on m.id = p.post_id
      where p.post_id = any(ids) and m.deleted_at is null and m.published_at is not null
        and (m.author_id = actor or private.moment_readable(p.post_id, actor))
    ), '{}'::jsonb);

  elsif operation = 'vote' then
    post := (payload->>'id')::uuid;
    pick := (payload->>'choice')::smallint;
    if not private.moment_readable(post, actor) then raise exception 'This moment has expired or is unavailable.' using errcode = '42501'; end if;
    select * into poll from private.moment_polls where post_id = post;
    if not found then raise exception 'This poll is gone.'; end if;
    select * into saved from private.moment_posts where id = post;
    if saved.author_id = actor then raise exception 'You cannot vote on your own poll.'; end if;
    if private.moment_blocked(actor, saved.author_id) then raise exception 'Voting is unavailable.' using errcode = '42501'; end if;
    if pick is null or pick < 0 or pick >= cardinality(poll.options) then raise exception 'Choose an option.'; end if;
    insert into private.moment_poll_votes (post_id, voter_id, choice) values (post, actor, pick) on conflict do nothing;
    return public.moment_poll_api('get', jsonb_build_object('ids', jsonb_build_array(post))) -> (post::text);
  end if;
  raise exception 'Unknown poll action.';
end $$;

revoke all on function public.moment_poll_api(text, jsonb) from public, anon;
grant execute on function public.moment_poll_api(text, jsonb) to authenticated;
