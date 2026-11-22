-- Overnight stays are always private: they never appear on public profiles or activity.
create or replace function private.force_crash_pad_private()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.event_type = 'crash_pad' then
    new.visibility := 'private';
  end if;
  return new;
end;
$$;

revoke all on function private.force_crash_pad_private() from public, anon, authenticated;

drop trigger if exists force_crash_pad_private on public.events;
create trigger force_crash_pad_private
before insert or update of visibility, event_type on public.events
for each row execute function private.force_crash_pad_private();

update public.events set visibility = 'private' where event_type = 'crash_pad' and visibility <> 'private';

notify pgrst, 'reload schema';
