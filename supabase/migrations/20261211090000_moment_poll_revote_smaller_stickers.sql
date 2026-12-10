-- Polls: voters can change their vote (a new pick replaces the old one; tapping the same option again keeps it).
-- Stickers can be pinched down to 0.15x (was 0.3x) and the poll card to 0.3x (was 0.5x).
-- The live functions are patched in place, so nothing else in them changes; each patch must hit exactly once.

alter table private.moment_polls drop constraint if exists moment_polls_scale_check;
alter table private.moment_polls add constraint moment_polls_scale_check check (scale between .3 and 2);

do $$
declare
  def text;
  patched text;
begin
  def := pg_get_functiondef('public.moment_poll_api(text, jsonb)'::regprocedure);
  patched := replace(def,
    'insert into private.moment_poll_votes (post_id, voter_id, choice) values (post, actor, pick) on conflict do nothing;',
    'insert into private.moment_poll_votes (post_id, voter_id, choice) values (post, actor, pick) on conflict (post_id, voter_id) do update set choice = excluded.choice, created_at = now();');
  patched := replace(patched,
    'least(2, greatest(.5, coalesce((payload->''poll''->>''scale'')::real, 1)))',
    'least(2, greatest(.3, coalesce((payload->''poll''->>''scale'')::real, 1)))');
  if patched = def or patched like '%on conflict do nothing%' or patched like '%greatest(.5,%' then
    raise exception 'moment_poll_api did not match the expected definition';
  end if;
  execute patched;

  def := pg_get_functiondef('public.moment_sticker_api(text, jsonb)'::regprocedure);
  patched := replace(def,
    'least(3, greatest(.3, coalesce((item->>''scale'')::real, 1)))',
    'least(3, greatest(.15, coalesce((item->>''scale'')::real, 1)))');
  if patched = def then raise exception 'moment_sticker_api did not match the expected definition'; end if;
  execute patched;
end $$;
