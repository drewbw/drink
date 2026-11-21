-- Vault fallback avoids requiring a second project-management login just to store a key.
create function public.price_collector_secret(worker_token text) returns text
language plpgsql stable security definer set search_path='' as $$
begin
 if worker_token is distinct from (select c.worker_token from private.price_monitor_config c where singleton) then
   raise exception 'Worker unauthorized' using errcode='42501';
 end if;
 return (select decrypted_secret from vault.decrypted_secrets where name='drink2_firecrawl_api_key');
end $$;
revoke all on function public.price_collector_secret(text) from public,anon,authenticated;
grant execute on function public.price_collector_secret(text) to service_role;
