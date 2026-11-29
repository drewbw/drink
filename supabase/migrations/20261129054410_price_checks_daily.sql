-- Checks run once every 24 hours, only for bottles a Platinum member monitors (plus suggested/baseline
-- sources), and price alerts go to Platinum members only. Freshness windows follow the daily cadence.
create or replace function private.tick_price_monitor()
returns void language plpgsql security definer set search_path = '' as $function$
declare cfg private.price_monitor_config%rowtype;
begin
 select * into cfg from private.price_monitor_config where singleton;
 if not cfg.enabled or not exists(select 1 from private.price_sources s join public.price_offers o on o.id=s.offer_id join public.price_products p on p.id=o.product_id
  where s.enabled and p.active and (s.baseline_enabled or s.featured or private.price_watched_by_member(p.id)) and s.next_check_at<=now() and (s.lease_until is null or s.lease_until<now())) then return; end if;
 if (select count(*)*2 from private.price_check_runs where reserved_at>=date_trunc('day',now()))>=cfg.daily_limit then return; end if;
 perform net.http_post(url:='https://aanlrvuwtmunkbmejoeg.supabase.co/functions/v1/price-monitor',headers:=jsonb_build_object('Content-Type','application/json','x-price-worker-token',cfg.worker_token),body:='{}'::jsonb,timeout_milliseconds:=120000);
 update private.price_monitor_config set last_invoked_at=now() where singleton;
end $function$;

create or replace function public.claim_price_checks(worker_token text)
returns jsonb language plpgsql security definer set search_path = '' as $function$
declare config private.price_monitor_config%rowtype; source record; result jsonb:='[]'; used integer;
begin
 if not pg_try_advisory_xact_lock(76290211) then return '[]'; end if;
 select * into config from private.price_monitor_config where singleton for update;
 if worker_token is distinct from config.worker_token then raise exception 'Worker unauthorized' using errcode='42501'; end if;
 if not config.enabled then return '[]'; end if;
 select count(*)*2 into used from private.price_check_runs where reserved_at>=date_trunc('day',now());
 for source in select s.*,o.url,o.product_id,p.size_ml,p.pack_count,p.currency,private.price_watched_by_member(p.id) as watched
  from private.price_sources s join public.price_offers o on o.id=s.offer_id join public.price_products p on p.id=o.product_id
  where s.enabled and p.active and (s.baseline_enabled or s.featured or private.price_watched_by_member(p.id)) and s.next_check_at<=now() and (s.lease_until is null or s.lease_until<now())
  order by watched desc,s.featured desc,s.next_check_at limit least(2,greatest(0,(config.daily_limit-used)/2)) for update of s skip locked loop
  update private.price_sources set lease_token=gen_random_uuid(),lease_until=now()+interval '10 minutes',next_check_at=now()+interval '24 hours'
   where offer_id=source.offer_id returning lease_token into source.lease_token;
  insert into private.price_check_runs(id,offer_id) values(source.lease_token,source.offer_id);
  result:=result||jsonb_build_array(jsonb_build_object('offer_id',source.offer_id,'lease_token',source.lease_token,'url',source.url,'allowed_host',source.allowed_host,'expected_names',source.expected_names,'size_ml',source.size_ml,'pack_count',source.pack_count,'currency',source.currency));
 end loop; return result;
end $function$;

create or replace function public.finish_price_check(check_id uuid, check_token uuid, observed_cents integer DEFAULT NULL::integer, is_available boolean DEFAULT false, evidence jsonb DEFAULT '{}'::jsonb, failure text DEFAULT NULL::text)
returns void language plpgsql security definer set search_path = '' as $function$
declare src private.price_sources%rowtype; offer public.price_offers%rowtype; product public.price_products%rowtype; watcher record; old_fresh boolean; label text; winner public.price_offers%rowtype; below boolean; should_alert boolean;
begin
 select * into src from private.price_sources where offer_id=check_id for update;
 if not found or src.lease_token is distinct from check_token or src.lease_until<now() then raise exception 'Expired price check'; end if;
 if failure is not null then
   update private.price_sources set failures=failures+1,last_error=left(failure,100),lease_until=null,lease_token=null,next_check_at=now()+case when not src.featured and not exists(select 1 from public.price_watches w join public.price_offers o on o.product_id=w.product_id where o.id=check_id) then interval '24 hours' else least(interval '24 hours',interval '1 hour'*power(2,least(failures,4))) end where offer_id=check_id;
   update private.price_check_runs set finished_at=now(),outcome='failed',evidence=jsonb_build_object('error',left(failure,100)) where id=check_token; return;
 end if;
 if not src.enabled or not (select enabled from private.price_monitor_config where singleton) then raise exception 'Monitoring disabled'; end if;
 if observed_cents is null or observed_cents not between 100 and 999999 then raise exception 'Invalid price'; end if;
 select * into offer from public.price_offers where id=check_id for update;
 select * into product from public.price_products where id=offer.product_id;
 old_fresh:=offer.checked_at>now()-interval '26 hours' and offer.available;
 if offer.cents is not null and observed_cents<>offer.cents and coalesce((evidence->>'confirmed')::boolean,false)=false then raise exception 'Price change requires independent refetch'; end if;
 update public.price_offers set previous_cents=case when old_fresh then cents else null end,cents=observed_cents,checked_at=now(),available=is_available where id=check_id;
 insert into public.price_history(offer_id,cents,available) values(check_id,observed_cents,is_available);
 update public.price_offers set reference_cents=case when jsonb_typeof(evidence->'reference_cents')='number' and (evidence->>'reference_cents')::numeric between observed_cents+1 and 999999 then (evidence->>'reference_cents')::integer else null end,reference_checked_at=now() where id=check_id;
 update private.price_sources set failures=0,last_error=null,last_success_at=now(),lease_until=null,lease_token=null where offer_id=check_id;
 update private.price_check_runs set finished_at=now(),outcome='verified',evidence=finish_price_check.evidence where id=check_token;
 perform pg_advisory_xact_lock(hashtextextended(product.id::text,76290213));
 select * into winner from public.price_offers where product_id=product.id and available and checked_at>now()-interval '26 hours' order by cents,id limit 1;
 for watcher in select w.* from public.price_watches w where w.product_id=product.id and w.alerts order by w.user_id for update loop
   below:=winner.id is not null and winner.cents<watcher.target_cents;
   should_alert:=case when watcher.target_cents is null then old_fresh and is_available and observed_cents<offer.cents else coalesce(below,false) and not watcher.last_below_target end;
   update public.price_watches set last_below_target=coalesce(below,false) where user_id=watcher.user_id and product_id=product.id;
   if should_alert and private.is_platinum(watcher.user_id) and (watcher.last_alert_at is null or watcher.last_alert_at<now()-interval '24 hours') then
     label:=product.name||' is now NZ$'||to_char(winner.cents/100.0,'FM999990.00')||' at '||winner.retailer||'.';
     perform private.enqueue_drink2_push(watcher.user_id,'price-drop','Price monitor triggered',label,jsonb_build_object('screen','PriceMarket','productId',product.id,'alertMode',watcher.alert_mode),'price:'||watcher.user_id||':'||product.id||':'||to_char(now(),'YYYY-MM-DD'));
     update public.price_watches set last_alert_at=now() where user_id=watcher.user_id and product_id=product.id;
   end if;
 end loop;
end $function$;
