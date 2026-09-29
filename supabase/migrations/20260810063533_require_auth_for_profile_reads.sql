-- Guest accounts use Supabase anonymous authentication and therefore carry the
-- authenticated role. The database anon role is an unauthenticated API caller
-- and must not be able to enumerate member profiles.
drop policy if exists "Profiles are publicly readable" on public.profiles;

create policy "Authenticated people can read profiles"
on public.profiles
for select
to authenticated
using (true);

revoke select on table public.profiles from anon;
