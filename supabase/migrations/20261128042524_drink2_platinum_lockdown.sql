-- Deny-by-default: no client role touches memberships directly (RLS has no policies, and TRUNCATE
-- is not covered by RLS, so the table grants go too). Functions are signed-in only.
revoke all on table public.platinum_memberships from public, anon, authenticated;
revoke execute on function private.is_platinum(uuid) from public, anon, authenticated;
revoke execute on function public.get_my_platinum() from public, anon;
revoke execute on function public.get_profile_badges_v2(uuid[]) from public, anon;
