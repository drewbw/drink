-- Firecrawl cost control: stop the always-on daily "baseline" checks of ~110 unmonitored bottles.
-- Bottles are now checked only when a Platinum member monitors them (or they are suggested).
-- The previous list is kept in private.price_sources_baseline_backup so it can be restored with:
--   update private.price_sources s set baseline_enabled = true from private.price_sources_baseline_backup b
--   where b.offer_id = s.offer_id and b.baseline_enabled;
create table if not exists private.price_sources_baseline_backup as
  select offer_id, baseline_enabled from private.price_sources where baseline_enabled;
alter table private.price_sources_baseline_backup enable row level security;
revoke all on private.price_sources_baseline_backup from anon, authenticated;
update private.price_sources set baseline_enabled = false where baseline_enabled;
