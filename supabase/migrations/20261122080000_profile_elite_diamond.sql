-- Elite members can choose to show a small diamond beside their name. It is off by default and
-- only ever true for an account that actually holds Elite (awarded is_elite, or 250+ serves, the
-- same rule private.get_profile_division uses). A non-elite account that sets it is quietly
-- coerced back to false, so the flag can never be used to fake the status.
alter table public.profiles
  add column if not exists show_elite_badge boolean not null default false;

create or replace function private.guard_elite_badge()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.show_elite_badge and not coalesce(new.is_elite, false) then
    if (select count(*) from public.event_drinks d where d.served_by = new.id) < 250 then
      new.show_elite_badge := false;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists sanitize_elite_badge on public.profiles;
create trigger sanitize_elite_badge
before insert or update of show_elite_badge, is_elite on public.profiles
for each row execute function private.guard_elite_badge();

revoke all on function private.guard_elite_badge() from public, anon, authenticated;

grant insert (show_elite_badge), update (show_elite_badge) on public.profiles to authenticated;

insert into supabase_migrations.schema_migrations(version, name, statements)
values ('20261122080000', 'profile_elite_diamond', array['profiles.show_elite_badge + private.guard_elite_badge trigger'])
on conflict (version) do nothing;

notify pgrst, 'reload schema';
