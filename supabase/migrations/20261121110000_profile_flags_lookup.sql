-- One reliable call for the flags shown beside names: only people who turned their flag on.
create or replace function public.get_profile_flags(profile_ids uuid[])
returns table(id uuid, country_code text) language sql stable security definer set search_path = '' as $$
  select p.id, p.country_code from public.profiles p
  where auth.uid() is not null and p.id = any(profile_ids[1:200]) and p.show_flag and p.country_code is not null;
$$;
revoke all on function public.get_profile_flags(uuid[]) from public, anon;
grant execute on function public.get_profile_flags(uuid[]) to authenticated;
notify pgrst, 'reload schema';
