-- Shared catalogue; user-owned watches. No fabricated prices or history are seeded.
create table public.price_products (
 id uuid primary key default gen_random_uuid(), slug text unique not null,
 name text not null, category text not null check(category in ('Spirits','Beer','Wine','RTDs')),
 size_ml integer not null check(size_ml between 1 and 10000), pack_count integer not null default 1 check(pack_count between 1 and 100),
 country text not null default 'NZ' check(country='NZ'), currency text not null default 'NZD' check(currency='NZD'), active boolean not null default true
);
create table public.price_offers (
 id uuid primary key default gen_random_uuid(), product_id uuid not null references public.price_products on delete cascade,
 retailer text not null, scope text not null, url text not null check(url like 'https://%'),
 cents integer check(cents between 100 and 999999), previous_cents integer check(previous_cents between 100 and 999999),
 checked_at timestamptz, available boolean not null default false, unique(product_id,retailer,scope)
);
create table public.price_history (
 offer_id uuid not null references public.price_offers on delete cascade,
 checked_at timestamptz not null default now(), cents integer not null check(cents between 100 and 999999),
 primary key(offer_id,checked_at)
);
create table public.price_watches (
 user_id uuid not null references public.profiles on delete cascade, product_id uuid not null references public.price_products on delete cascade,
 target_cents integer check(target_cents between 100 and 999999), alerts boolean not null default false,
 created_at timestamptz not null default now(), last_alert_at timestamptz,
 primary key(user_id,product_id)
);
create index price_watch_product on public.price_watches(product_id) where alerts;
alter table public.price_products enable row level security;
alter table public.price_offers enable row level security;
alter table public.price_history enable row level security;
alter table public.price_watches enable row level security;
revoke all on public.price_products,public.price_offers,public.price_history,public.price_watches from anon,authenticated;
grant select on public.price_products,public.price_offers,public.price_history,public.price_watches to authenticated;
grant insert(user_id,product_id,target_cents,alerts),update(target_cents,alerts),delete on public.price_watches to authenticated;
create policy price_catalogue_read on public.price_products for select to authenticated using(active);
create policy price_offers_read on public.price_offers for select to authenticated using(exists(select 1 from public.price_products p where p.id=product_id and p.active));
create policy price_history_read on public.price_history for select to authenticated using(exists(select 1 from public.price_offers o join public.price_products p on p.id=o.product_id where o.id=offer_id and p.active));
create policy price_watches_read on public.price_watches for select to authenticated using(user_id=(select auth.uid()));
create policy price_watches_insert on public.price_watches for insert to authenticated with check(user_id=(select auth.uid()) and exists(select 1 from public.price_products p where p.id=product_id and p.active));
create policy price_watches_update on public.price_watches for update to authenticated using(user_id=(select auth.uid())) with check(user_id=(select auth.uid()));
create policy price_watches_delete on public.price_watches for delete to authenticated using(user_id=(select auth.uid()));

create function public.set_price_watch(watched_product uuid,price_target integer default null,enable_alerts boolean default false) returns void
language plpgsql security invoker set search_path='' as $$
begin
 if auth.uid() is null then raise exception 'Sign in required'; end if;
 perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text,76290212));
 if not exists(select 1 from public.price_watches where user_id=auth.uid() and product_id=watched_product)
 and (select count(*) from public.price_watches where user_id=auth.uid())>=100 then raise exception 'Watchlist limit reached'; end if;
 insert into public.price_watches(user_id,product_id,target_cents,alerts) values(auth.uid(),watched_product,price_target,enable_alerts)
 on conflict(user_id,product_id) do update set target_cents=excluded.target_cents,alerts=excluded.alerts;
end $$;
revoke all on function public.set_price_watch(uuid,integer,boolean) from public,anon;
grant execute on function public.set_price_watch(uuid,integer,boolean) to authenticated;

create table private.price_monitor_config (
 singleton boolean primary key default true check(singleton), enabled boolean not null default false,
 worker_token text not null default (gen_random_uuid()::text||gen_random_uuid()::text),
 daily_limit integer not null default 500 check(daily_limit between 1 and 100000),
 last_invoked_at timestamptz
);
insert into private.price_monitor_config(singleton) values(true);
create table private.price_sources (
 offer_id uuid primary key references public.price_offers on delete cascade,
 allowed_host text not null, expected_names text[] not null, enabled boolean not null default false,
 next_check_at timestamptz not null default now(), lease_token uuid, lease_until timestamptz,
 failures integer not null default 0, last_error text, last_success_at timestamptz
);
create index price_sources_due on private.price_sources(next_check_at) where enabled;
create table private.price_check_runs (
 id uuid primary key default gen_random_uuid(), offer_id uuid not null references public.price_offers on delete cascade,
 reserved_at timestamptz not null default now(), finished_at timestamptz, outcome text not null default 'reserved', evidence jsonb
);
create index price_check_runs_budget on private.price_check_runs(reserved_at);
alter table private.price_monitor_config enable row level security;
alter table private.price_sources enable row level security;
alter table private.price_check_runs enable row level security;
revoke all on private.price_monitor_config,private.price_sources,private.price_check_runs from public,anon,authenticated;

alter table public.notification_preferences add column price_drops boolean not null default true;
-- Preserve every existing notification category when adding the opt-in watch category.
alter function private.drink2_notification_allowed(uuid,text) rename to drink2_notification_allowed_before_market;
create function private.drink2_notification_allowed(person uuid,kind text) returns boolean
language sql stable security definer set search_path='' as $$
 select case when kind='price-drop' then coalesce((select p.push_enabled and p.price_drops from public.notification_preferences p where p.user_id=person),true)
 else private.drink2_notification_allowed_before_market(person,kind) end
$$;
revoke all on function private.drink2_notification_allowed(uuid,text) from public,anon,authenticated;

create function public.get_price_market(market_country text default 'NZ') returns jsonb
language sql stable security definer set search_path='' as $$
 select case when auth.uid() is null then null else jsonb_build_object(
 'enabled',(select enabled from private.price_monitor_config where singleton),
 'products',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'name',p.name,'category',p.category,'size_ml',p.size_ml,'pack_count',p.pack_count,'country',p.country,'currency',p.currency,
 'offers',coalesce((select jsonb_agg(jsonb_build_object('id',o.id,'retailer',o.retailer,'scope',o.scope,'url',o.url,'cents',o.cents,'previous_cents',o.previous_cents,'checked_at',o.checked_at,'available',o.available,
 'history',coalesce((select jsonb_agg(jsonb_build_object('at',h.checked_at,'cents',h.cents) order by h.checked_at) from (select checked_at,cents from public.price_history where offer_id=o.id and checked_at>now()-interval '30 days' order by checked_at desc limit 720) h),'[]'::jsonb)) order by o.retailer)
 from public.price_offers o where o.product_id=p.id),'[]'::jsonb)) order by p.name)
 from (select * from public.price_products where active and country=market_country order by name limit 100) p),'[]'::jsonb),
 'watches',coalesce((select jsonb_agg(jsonb_build_object('product_id',w.product_id,'target_cents',w.target_cents,'alerts',w.alerts)) from public.price_watches w join public.price_products p on p.id=w.product_id where w.user_id=auth.uid() and p.active and p.country=market_country),'[]'::jsonb)) end
$$;
revoke all on function public.get_price_market(text) from public,anon;
grant execute on function public.get_price_market(text) to authenticated;

-- Service-only API. A separate random worker token protects the cron endpoint.
create function public.claim_price_checks(worker_token text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare config private.price_monitor_config%rowtype; source record; result jsonb:='[]'; used integer;
begin
 if not pg_try_advisory_xact_lock(76290211) then return '[]'; end if;
 select * into config from private.price_monitor_config where singleton for update;
 if worker_token is distinct from config.worker_token then raise exception 'Worker unauthorized' using errcode='42501'; end if;
 if not config.enabled then return '[]'; end if;
 select count(*)*2 into used from private.price_check_runs where reserved_at>=date_trunc('day',now());
 for source in select s.*,o.url,o.product_id,p.size_ml,p.pack_count,p.currency,p.name from private.price_sources s join public.price_offers o on o.id=s.offer_id join public.price_products p on p.id=o.product_id
 where s.enabled and p.active and s.next_check_at<=now() and (s.lease_until is null or s.lease_until<now())
 order by s.next_check_at limit least(2,greatest(0,(config.daily_limit-used)/2)) for update of s skip locked loop
   update private.price_sources set lease_token=gen_random_uuid(),lease_until=now()+interval '10 minutes',next_check_at=now()+interval '1 hour' where offer_id=source.offer_id returning lease_token into source.lease_token;
   insert into private.price_check_runs(id,offer_id) values(source.lease_token,source.offer_id);
   result:=result||jsonb_build_array(jsonb_build_object('offer_id',source.offer_id,'lease_token',source.lease_token,'url',source.url,'allowed_host',source.allowed_host,'expected_names',source.expected_names,'size_ml',source.size_ml,'pack_count',source.pack_count,'currency',source.currency));
 end loop;
 return result;
end $$;

create function public.finish_price_check(check_id uuid,check_token uuid,observed_cents integer default null,is_available boolean default false,evidence jsonb default '{}',failure text default null) returns void
language plpgsql security definer set search_path='' as $$
declare src private.price_sources%rowtype; offer public.price_offers%rowtype; product public.price_products%rowtype; watcher record; old_fresh boolean; label text;
begin
 select * into src from private.price_sources where offer_id=check_id for update;
 if not found or src.lease_token is distinct from check_token or src.lease_until<now() then raise exception 'Expired price check'; end if;
 if failure is not null then
   update private.price_sources set failures=failures+1,last_error=left(failure,100),lease_until=null,lease_token=null,next_check_at=now()+least(interval '24 hours',interval '1 hour'*power(2,least(failures,4))) where offer_id=check_id;
   update private.price_check_runs set finished_at=now(),outcome='failed',evidence=jsonb_build_object('error',left(failure,100)) where id=check_token;
   return;
 end if;
 if not src.enabled or not (select enabled from private.price_monitor_config where singleton) then raise exception 'Monitoring disabled'; end if;
 if observed_cents is null or observed_cents not between 100 and 999999 then raise exception 'Invalid price'; end if;
 select * into offer from public.price_offers where id=check_id for update;
 select * into product from public.price_products where id=offer.product_id;
 old_fresh:=offer.checked_at>now()-interval '2 hours' and offer.available;
 if offer.cents is not null and observed_cents<>offer.cents and coalesce((evidence->>'confirmed')::boolean,false)=false then raise exception 'Price change requires independent refetch'; end if;
 update public.price_offers set previous_cents=case when old_fresh then cents else null end,cents=observed_cents,checked_at=now(),available=is_available where id=check_id;
 insert into public.price_history(offer_id,cents) values(check_id,observed_cents);
 update private.price_sources set failures=0,last_error=null,last_success_at=now(),lease_until=null,lease_token=null where offer_id=check_id;
 update private.price_check_runs set finished_at=now(),outcome='verified',evidence=finish_price_check.evidence where id=check_token;
 -- First observations and recovery after a stale gap establish baselines, never drops.
 for watcher in select w.* from public.price_watches w where w.product_id=product.id and w.alerts and is_available
   and (w.last_alert_at is null or w.last_alert_at<now()-interval '24 hours')
   and ((w.target_cents is null and old_fresh and observed_cents<offer.cents)
     or (w.target_cents is not null and observed_cents<=w.target_cents and (offer.cents is null or offer.cents>w.target_cents)))
   order by w.user_id for update skip locked loop
   label:=product.name||' is now NZ$'||to_char(observed_cents/100.0,'FM999990.00')||' at '||offer.retailer||'.';
   perform private.enqueue_drink2_push(watcher.user_id,'price-drop',case when watcher.target_cents is null then 'A price worth watching' else 'Your target price was reached' end,label,jsonb_build_object('screen','PriceMarket','productId',product.id),'price:'||watcher.user_id||':'||product.id||':'||to_char(now(),'YYYY-MM-DD'));
   update public.price_watches set last_alert_at=now() where user_id=watcher.user_id and product_id=product.id;
 end loop;
end $$;

create function public.price_check_current(check_id uuid) returns integer language sql stable security definer set search_path='' as $$ select cents from public.price_offers where id=check_id $$;
revoke all on function public.claim_price_checks(text),public.finish_price_check(uuid,uuid,integer,boolean,jsonb,text),public.price_check_current(uuid) from public,anon,authenticated;
grant execute on function public.claim_price_checks(text),public.finish_price_check(uuid,uuid,integer,boolean,jsonb,text),public.price_check_current(uuid) to service_role;

create function private.tick_price_monitor() returns void language plpgsql security definer set search_path='' as $$
declare cfg private.price_monitor_config%rowtype;
begin
 select * into cfg from private.price_monitor_config where singleton;
 if not cfg.enabled then return; end if;
 -- The project URL is configured by the operator, never derived from user input.
 perform net.http_post(url:='https://aanlrvuwtmunkbmejoeg.supabase.co/functions/v1/price-monitor',headers:=jsonb_build_object('Content-Type','application/json','x-price-worker-token',cfg.worker_token),body:='{}'::jsonb,timeout_milliseconds:=1000);
 update private.price_monitor_config set last_invoked_at=now() where singleton;
end $$;
revoke all on function private.tick_price_monitor() from public,anon,authenticated;
select cron.schedule('drink2-price-monitor','* * * * *','select private.tick_price_monitor()');
-- Minute ticks drain a bounded queue; each listing is due once an hour.
select cron.schedule('drink2-price-history-retention','17 3 * * *',$$delete from public.price_history where checked_at<now()-interval '90 days'; delete from private.price_check_runs where reserved_at<now()-interval '30 days';$$);

insert into public.price_products(slug,name,category,size_ml) values
 ('smirnoff-red-700','Smirnoff Red Vodka','Spirits',700),
 ('absolut-original-700','Absolut Original Vodka','Spirits',700),
 ('gordons-london-dry-700','Gordon’s London Dry Gin','Spirits',700);
insert into public.price_offers(product_id,retailer,scope,url)
 select id,'Big Barrel','Online · NZ delivery','https://bigbarrel.co.nz/en/'||case slug when 'smirnoff-red-700' then 'smirnoff-vodka-700ml' when 'absolut-original-700' then 'absolut-plain-vodka-700ml' else 'gordons-london-dry-gin-700ml' end from public.price_products;
insert into private.price_sources(offer_id,allowed_host,expected_names)
 select o.id,'bigbarrel.co.nz',case p.slug when 'smirnoff-red-700' then array['Smirnoff Vodka 700ml','Smirnoff Red Vodka 700ml'] when 'absolut-original-700' then array['Absolut Plain Vodka 700ml'] else array['Gordons London Dry Gin 700ml'] end
 from public.price_offers o join public.price_products p on p.id=o.product_id;
-- Sources stay disabled until access, identity, and public-price extraction are verified.
notify pgrst,'reload schema';
