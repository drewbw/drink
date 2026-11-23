-- Release notes ("What's new") for the latest published build. The app shows them in its update pop-up
-- only when they are set; when both columns are null it falls back to the generic update prompt.
-- The app reads this table directly (select *), so the existing public select grant and RLS policy cover
-- the new columns. No RPC reads app_release_policy, so none needs replacing.
alter table public.app_release_policy
  add column if not exists release_title text,
  add column if not exists release_notes text[];

alter table public.app_release_policy drop constraint if exists app_release_policy_release_title_check;
alter table public.app_release_policy add constraint app_release_policy_release_title_check
  check (release_title is null or char_length(btrim(release_title)) between 1 and 60);

alter table public.app_release_policy drop constraint if exists app_release_policy_release_notes_check;
alter table public.app_release_policy add constraint app_release_policy_release_notes_check
  check (release_notes is null or (cardinality(release_notes) between 1 and 12 and array_position(release_notes, null) is null));

comment on column public.app_release_policy.release_title is 'Optional pop-up title for latest_build (defaults to "New update" in the app).';
comment on column public.app_release_policy.release_notes is 'Exact "What''s new" lines for latest_build, in order. Null means no notes: the app shows its generic update prompt.';

-- Notes describe one build. When latest_build goes up without new notes in the same statement, the old
-- notes are cleared so a newer build never shows the previous release's "What's new".
create or replace function private.clear_stale_release_notes() returns trigger language plpgsql security definer set search_path to '' as $function$
begin
  if new.latest_build > old.latest_build
     and new.release_notes is not distinct from old.release_notes
     and new.release_title is not distinct from old.release_title then
    new.release_notes := null;
    new.release_title := null;
  end if;
  return new;
end $function$;
revoke all on function private.clear_stale_release_notes() from public, anon, authenticated;

drop trigger if exists clear_stale_release_notes on public.app_release_policy;
create trigger clear_stale_release_notes before update of latest_build on public.app_release_policy
  for each row execute function private.clear_stale_release_notes();

-- Publishing a release with notes (one statement, so the push and the notes go out together):
--   update public.app_release_policy
--      set latest_build = <build>, version = '<version>',
--          release_title = null,               -- or a short custom title
--          release_notes = array['First line.', 'Second line.']
--    where platform = 'android';
