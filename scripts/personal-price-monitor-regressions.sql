-- Rollback-only verification. No test alert can be seen by the push dispatcher.
begin;
do $$
declare person uuid; product uuid; offer uuid; token uuid; snapshot jsonb; blocked boolean; previous_jobs integer;
begin
 select id into person from public.profiles order by id limit 1;
 select id into product from public.price_products where slug='ll-5410316442930';
 select id into offer from public.price_offers where product_id=product;
 if person is null or product is null then raise exception 'Test fixtures unavailable'; end if;
 delete from public.price_watches where user_id=person;
 perform set_config('request.jwt.claim.sub',person::text,true);
 execute 'set local role authenticated';
 snapshot:=public.get_price_market('NZ');
 if jsonb_array_length(snapshot->'products')<>0 or jsonb_array_length(snapshot->'watches')<>0 then raise exception 'Empty account has default tracking'; end if;
 snapshot:=public.get_price_catalogue();
 if jsonb_array_length(snapshot)<>(select count(*) from public.price_products where active and canonical_id is null) then raise exception 'Catalogue entries missing'; end if;
 if exists(select 1 from jsonb_array_elements(snapshot) p where p->>'image_url' is null) then raise exception 'Product image missing'; end if;
 blocked:=false;
 begin perform public.set_price_monitor(product,null,'notification'); exception when raise_exception then blocked:=true; end;
 if not blocked then raise exception 'A target is required'; end if;
 blocked:=false;
 begin perform public.set_price_monitor(product,3500,'invalid'); exception when raise_exception then blocked:=true; end;
 if not blocked then raise exception 'Invalid alert mode accepted'; end if;
 perform public.set_price_monitor(product,3500,'ringtone');
 if (select alert_mode from public.price_watches where user_id=person and product_id=product)<>'ringtone' then raise exception 'Ringtone did not persist'; end if;
 snapshot:=public.get_price_market('NZ');
 if jsonb_array_length(snapshot->'products')<>1 or jsonb_array_length(snapshot->'watches')<>1 then raise exception 'Monitor page includes unselected products'; end if;
 execute 'reset role';
 insert into public.notification_preferences(user_id,push_enabled,price_drops,notification_sound) values(person,true,true,true)
 on conflict(user_id) do update set push_enabled=true,price_drops=true,notification_sound=true;
 insert into public.device_push_tokens(user_id,expo_push_token,platform) values(person,'ExponentPushToken[abcdefghijklmnopqrstuv]','android') on conflict do nothing;
 update private.price_monitor_config set enabled=true where singleton;
 update public.price_offers set cents=4500,checked_at=now(),available=true where id=offer;
 select count(*) into previous_jobs from private.drink2_push_jobs where recipient=person and kind='price-drop';
 token:=gen_random_uuid();
 update private.price_sources set lease_token=token,lease_until=now()+interval '10 minutes' where offer_id=offer;
 insert into private.price_check_runs(id,offer_id) values(token,offer);
 perform public.finish_price_check(offer,token,3500,true,'{"confirmed":true}');
 if (select last_alert_at from public.price_watches where user_id=person and product_id=product) is not null then raise exception 'Equal-to price fired a below alert'; end if;
 token:=gen_random_uuid();
 update private.price_sources set lease_token=token,lease_until=now()+interval '10 minutes' where offer_id=offer;
 insert into private.price_check_runs(id,offer_id) values(token,offer);
 perform public.finish_price_check(offer,token,3499,true,'{"confirmed":true}');
 if not exists(select 1 from private.drink2_push_jobs where recipient=person and kind='price-drop' and payload->'data'->>'productId'=product::text and payload->'data'->>'alertMode'='ringtone') then raise exception 'Below-target ringtone push not queued'; end if;
 execute 'set local role authenticated';
 perform public.set_price_monitor(product,3500,'notification');
 if (select alert_mode from public.price_watches where user_id=person and product_id=product)<>'notification' then raise exception 'Notification choice did not persist'; end if;
 delete from public.price_watches where user_id=person and product_id=product;
 snapshot:=public.get_price_market('NZ');
 if jsonb_array_length(snapshot->'watches')<>0 then raise exception 'Monitor removal failed'; end if;
 execute 'reset role';
 if exists(select 1 from private.drink2_push_jobs where recipient=person and kind='price-drop' and payload->'data'->>'productId'=product::text and status='pending') then raise exception 'Removed monitor has a pending alert'; end if;
 -- Catalogue baselines are now intentionally collected as well, with the same hard cap.
 update private.price_sources set next_check_at=now(),lease_until=null;
 snapshot:=public.claim_price_checks((select worker_token from private.price_monitor_config));
 if jsonb_array_length(snapshot)>2 then raise exception 'Collector exceeded bounded batch'; end if;
 if exists(select 1 from jsonb_array_elements(snapshot) claimed join public.price_offers o on o.id=(claimed->>'offer_id')::uuid join public.price_products p on p.id=o.product_id where not p.active) then raise exception 'Inactive bottle claimed'; end if;

end $$;
select 'PERSONAL_PRICE_MONITOR_REGRESSIONS_OK' as result;
rollback;
