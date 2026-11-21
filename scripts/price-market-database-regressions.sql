-- Transaction-only tests: all prices, watches and queued pushes are rolled back.
begin;
create temporary table price_test_context as select id as person from public.profiles order by id limit 2;
grant select on price_test_context to authenticated;
do $$
declare person uuid; other_person uuid; product uuid; offer uuid; token uuid; payload jsonb; before_alert timestamptz; unauthorized boolean:=false;
begin
 select t.person into person from price_test_context t limit 1;
 select t.person into other_person from price_test_context t offset 1 limit 1;
 select id into product from public.price_products order by name limit 1;
 select id into offer from public.price_offers where product_id=product limit 1;
 if person is null or other_person is null then raise exception 'Two test identities are required'; end if;
 perform set_config('request.jwt.claim.sub',person::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',person,'role','authenticated')::text,true);
 execute 'set local role authenticated';
 perform public.set_price_watch(product,null,true);
 perform public.set_price_watch(product,4000,true);
 if (select target_cents from public.price_watches where product_id=product)<>4000 then raise exception 'Watch upsert failed'; end if;
 if exists(select 1 from public.price_watches where user_id=other_person) then raise exception 'Watch RLS leaked another user'; end if;
 begin
   perform public.price_collector_secret('invalid');
 exception when insufficient_privilege then unauthorized:=true;
 end;
 if not unauthorized then raise exception 'Secret exposed to client'; end if;
 unauthorized:=false;
 begin
   update public.price_offers set cents=100 where id=offer;
 exception when insufficient_privilege then unauthorized:=true;
 end;
 if not unauthorized then raise exception 'Clients can change prices'; end if;
 payload:=public.get_price_market('NZ');
 if jsonb_array_length(payload->'products')<>1 or jsonb_array_length(payload->'watches')<1 then raise exception 'Market RPC incomplete'; end if;
 execute 'reset role';
 update private.price_monitor_config set enabled=true where singleton;
 -- A first observation is a baseline; no target is set for this test.
 update public.price_watches set target_cents=null,last_alert_at=null where user_id=person and product_id=product;
 update public.price_offers set cents=null,checked_at=null,previous_cents=null where id=offer;
 token:=gen_random_uuid();
 update private.price_sources set enabled=true,lease_token=token,lease_until=now()+interval '10 minutes' where offer_id=offer;
 insert into private.price_check_runs(id,offer_id) values(token,offer);
 perform public.finish_price_check(offer,token,4500,true,'{}');
 if (select last_alert_at from public.price_watches where user_id=person and product_id=product) is not null then raise exception 'Baseline incorrectly alerted'; end if;
 -- A changed price must be refetched, and the lease cannot be reused.
 token:=gen_random_uuid();
 update private.price_sources set lease_token=token,lease_until=now()+interval '10 minutes' where offer_id=offer;
 insert into private.price_check_runs(id,offer_id) values(token,offer);
 unauthorized:=false;
 begin perform public.finish_price_check(offer,token,3999,true,'{}'); exception when raise_exception then unauthorized:=true; end;
 if not unauthorized then raise exception 'Unconfirmed drop accepted'; end if;
 perform public.finish_price_check(offer,token,3999,true,'{"confirmed":true}');
 select last_alert_at into before_alert from public.price_watches where user_id=person and product_id=product;
 if before_alert is null then raise exception 'Verified drop did not alert'; end if;
 unauthorized:=false;
 begin perform public.finish_price_check(offer,token,3999,true,'{}'); exception when raise_exception then unauthorized:=true; end;
 if not unauthorized then raise exception 'Reused lease accepted'; end if;
 -- A second drop cannot notify again inside the 24-hour cooldown.
 token:=gen_random_uuid();
 update private.price_sources set lease_token=token,lease_until=now()+interval '10 minutes' where offer_id=offer;
 insert into private.price_check_runs(id,offer_id) values(token,offer);
 perform public.finish_price_check(offer,token,3899,true,'{"confirmed":true}');
 if (select last_alert_at from public.price_watches where user_id=person and product_id=product) is distinct from before_alert then raise exception 'Cooldown failed'; end if;
 -- Restoring fresh data after an outage must not masquerade as a fresh drop.
 update public.price_watches set last_alert_at=null where user_id=person and product_id=product;
 update public.price_offers set checked_at=now()-interval '3 hours' where id=offer;
 token:=gen_random_uuid();
 update private.price_sources set lease_token=token,lease_until=now()+interval '10 minutes' where offer_id=offer;
 insert into private.price_check_runs(id,offer_id) values(token,offer);
 perform public.finish_price_check(offer,token,3799,true,'{"confirmed":true}');
 if (select previous_cents from public.price_offers where id=offer) is not null or (select last_alert_at from public.price_watches where user_id=person and product_id=product) is not null then raise exception 'Stale gap generated a drop'; end if;
 -- Claim is authenticated, bounded, and never hands an in-flight lease out twice.
 unauthorized:=false;
 begin perform public.claim_price_checks('invalid'); exception when insufficient_privilege then unauthorized:=true; end;
 if not unauthorized then raise exception 'Unauthorized worker accepted'; end if;
 update private.price_sources set lease_until=null,next_check_at=now() where enabled;
 payload:=public.claim_price_checks((select worker_token from private.price_monitor_config where singleton));
 if jsonb_array_length(payload)>2 then raise exception 'Worker batch is unbounded'; end if;
 if exists(select 1 from jsonb_array_elements(payload) a join jsonb_array_elements(public.claim_price_checks((select worker_token from private.price_monitor_config where singleton))) b on a->>'offer_id'=b->>'offer_id') then raise exception 'Leases overlap'; end if;
end $$;
select 'PRICE_MARKET_DATABASE_REGRESSIONS_OK' as result;
rollback;
