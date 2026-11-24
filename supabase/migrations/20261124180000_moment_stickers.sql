-- Moment stickers (besides the poll): emoji, time, text and drink2 labels placed over a moment. Each keeps its
-- position, size and angle so everyone sees the moment exactly as it was decorated.

create table if not exists private.moment_stickers (
  post_id uuid primary key references private.moment_posts(id) on delete cascade,
  items jsonb not null check (jsonb_typeof(items) = 'array' and jsonb_array_length(items) <= 20),
  created_at timestamptz not null default now()
);
alter table private.moment_stickers enable row level security;

create or replace function public.moment_sticker_api(operation text, payload jsonb default '{}'::jsonb)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  post uuid;
  saved private.moment_posts;
  item jsonb;
  clean jsonb := '[]'::jsonb;
  ids uuid[];
  turn real;
begin
  if actor is null then raise exception 'Please sign in again.' using errcode = '42501'; end if;
  if jsonb_typeof(payload) <> 'object' or octet_length(payload::text) > 32768 then raise exception 'Invalid request.'; end if;

  if operation = 'attach' then
    post := (payload->>'id')::uuid;
    select * into saved from private.moment_posts where id = post;
    if not found or saved.author_id <> actor or saved.deleted_at is not null then raise exception 'Post unavailable.'; end if;
    if saved.published_at is not null then return jsonb_build_object('ok', true); end if;
    if coalesce(jsonb_typeof(payload->'items'), 'null') <> 'array' or jsonb_array_length(payload->'items') = 0 then
      delete from private.moment_stickers where post_id = post;
      return jsonb_build_object('ok', true);
    end if;
    if jsonb_array_length(payload->'items') > 20 then raise exception 'Up to 20 stickers per moment.'; end if;
    for item in select value from jsonb_array_elements(payload->'items') loop
      if coalesce(item->>'kind', '') not in ('emoji', 'time', 'text', 'label') then raise exception 'Unknown sticker.'; end if;
      if char_length(btrim(coalesce(item->>'value', ''))) not between 1 and 80 then raise exception 'Sticker text is too long.'; end if;
      turn := coalesce((item->>'rotation')::real, 0);
      turn := turn - 2 * pi() * floor((turn + pi()) / (2 * pi()));
      clean := clean || jsonb_build_array(jsonb_build_object(
        'kind', item->>'kind',
        'value', btrim(item->>'value'),
        'style', left(coalesce(item->>'style', ''), 20),
        'x', least(1, greatest(0, coalesce((item->>'x')::real, .5))),
        'y', least(1, greatest(0, coalesce((item->>'y')::real, .5))),
        'scale', least(3, greatest(.3, coalesce((item->>'scale')::real, 1))),
        'rotation', least(3.1416, greatest(-3.1416, turn))));
    end loop;
    insert into private.moment_stickers (post_id, items) values (post, clean)
    on conflict (post_id) do update set items = excluded.items;
    return jsonb_build_object('ok', true);

  elsif operation = 'get' then
    if jsonb_typeof(payload->'ids') <> 'array' or jsonb_array_length(payload->'ids') > 40 then raise exception 'Invalid request.'; end if;
    select coalesce(array_agg(x::uuid), '{}') into ids from jsonb_array_elements_text(payload->'ids') x;
    return coalesce((
      select jsonb_object_agg(st.post_id, st.items)
      from private.moment_stickers st join private.moment_posts m on m.id = st.post_id
      where st.post_id = any(ids) and m.deleted_at is null and m.published_at is not null
        and (m.author_id = actor or private.moment_readable(st.post_id, actor))
    ), '{}'::jsonb);
  end if;
  raise exception 'Unknown sticker action.';
end $$;

revoke all on function public.moment_sticker_api(text, jsonb) from public, anon;
grant execute on function public.moment_sticker_api(text, jsonb) to authenticated;
