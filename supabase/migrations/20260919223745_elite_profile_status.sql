alter table public.profiles
  add column if not exists is_elite boolean not null default false;

-- Elite is an awarded status, not a self-serve profile setting. The trigger keeps direct Data API
-- updates from promoting an authenticated account while still allowing trusted migrations/admins.
create or replace function private.guard_elite_status()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if (select auth.uid()) is not null then
    if tg_op = 'INSERT' and new.is_elite then
      raise exception 'Elite status is managed by DRINK2';
    end if;
    if tg_op = 'UPDATE' and new.is_elite is distinct from old.is_elite then
      raise exception 'Elite status is managed by DRINK2';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists protect_elite_status on public.profiles;
create trigger protect_elite_status
before insert or update on public.profiles
for each row execute function private.guard_elite_status();

revoke all on function private.guard_elite_status() from public, anon, authenticated;

update public.profiles
set is_elite = true,
    updated_at = now()
where lower(handle) = 'drew';
