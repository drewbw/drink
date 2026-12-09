-- One switch for the whole price market: private.price_monitor_config.enabled already stops the price monitor;
-- this lets the app read it too, so pausing hides the market in the app and stops checks and alerts together.
--   Pause:  update private.price_monitor_config set enabled = false where singleton;
--   Resume: update private.price_monitor_config set enabled = true  where singleton;
create or replace function public.market_enabled()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$ select coalesce((select enabled from private.price_monitor_config where singleton), false) $$;

revoke all on function public.market_enabled() from public;
grant execute on function public.market_enabled() to anon, authenticated;

-- Paused until the owner says otherwise.
update private.price_monitor_config set enabled = false where singleton;
