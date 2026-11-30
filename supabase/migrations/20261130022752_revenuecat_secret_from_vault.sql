-- The RevenueCat secret API key lives in Vault (name 'drink2_revenuecat_secret_key'); only the service role
-- (the revenuecat-webhook Edge Function) can read it. The value is never stored in migrations.
create or replace function public.revenuecat_secret()
returns text language sql stable security definer set search_path = '' as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'drink2_revenuecat_secret_key' limit 1;
$$;
revoke all on function public.revenuecat_secret() from public, anon, authenticated;
grant execute on function public.revenuecat_secret() to service_role;

