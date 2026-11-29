revoke all on table public.ai_bar_scans from public, anon, authenticated;
revoke execute on function public.claim_ai_bar_scan(uuid) from public, anon;
