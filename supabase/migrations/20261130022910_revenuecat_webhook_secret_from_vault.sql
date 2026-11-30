-- The webhook password RevenueCat sends in its Authorization header (Vault: 'drink2_revenuecat_webhook_secret').
create or replace function public.revenuecat_webhook_secret()
returns text language sql stable security definer set search_path = '' as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'drink2_revenuecat_webhook_secret' limit 1;
$$;
revoke all on function public.revenuecat_webhook_secret() from public, anon, authenticated;
grant execute on function public.revenuecat_webhook_secret() to service_role;
