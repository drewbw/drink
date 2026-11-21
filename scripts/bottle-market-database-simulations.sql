-- Every simulated quote, watch and push stays inside this rolled-back transaction.
begin;
do $$
declare person uuid; other_person uuid; product uuid; winner uuid; stale uuid; soldout uuid; token uuid; alias_product uuid; canonical uuid; document jsonb; jobs integer;
begin
 select id into person from public.profiles order by id limit 1;
 select id into other_person from public.profiles order by id offset 1 limit 1;
 select id into product from public.price_products where slug='smirnoff-red-700';
 select id into winner from public.price_offers where product_id=product and retailer='Liquorland';
 select id into stale from public.price_offers where product_id=product and retailer='Big Barrel';
 select id into soldout from public.price_offers where product_id=product and retailer like 'Thirsty%';
 if winner is null or stale is null or soldout is null then raise exception 'Three-chain bottle fixture missing'; end if;
 delete from public.price_watches where product_id=product or user_id=person;
 delete from private.drink2_push_jobs where recipient=person and kind='price-drop';
 insert into public.notification_preferences(user_id,push_enabled,price_drops,notification_sound) values(person,true,true,true)
 on conflict(user_id) do update set push_enabled=true,price_drops=true,notification_sound=true;
 insert into public.device_push_tokens(user_id,expo_push_token,platform) values(person,'ExponentPushToken[abcdefghijklmnopqrstuv]','android') on conflict do nothing;
 perform set_config('request.jwt.claim.sub',person::text,true);
 execute 'set local role authenticated';
 perform public.set_price_monitor(product,3500,'ringtone');
 execute 'reset role';
 update public.price_offers set cents=4500,checked_at=now(),available=true where product_id=product;
 update public.price_offers set cents=100,checked_at=now()-interval '3 hours' where id=stale;
 update public.price_offers set cents=100,available=false where id=soldout;
 token:=gen_random_uuid();
 update private.price_sources set lease_token=token,lease_until=now()+interval '10 minutes' where offer_id=winner;
 insert into private.price_check_runs(id,offer_id) values(token,winner);
 perform public.finish_price_check(winner,token,3500,true,'{"confirmed":true,"reference_cents":4500}');
 if exists(select 1 from private.drink2_push_jobs where recipient=person and kind='price-drop') then raise exception 'Equal, stale or sold-out quote fired an alert'; end if;
 token:=gen_random_uuid();
 update private.price_sources set lease_token=token,lease_until=now()+interval '10 minutes' where offer_id=winner;
 insert into private.price_check_runs(id,offer_id) values(token,winner);
 perform public.finish_price_check(winner,token,3499,true,'{"confirmed":true,"reference_cents":4500}');
 if not exists(select 1 from private.drink2_push_jobs where recipient=person and kind='price-drop' and payload->>'body' like '%34.99 at Liquorland.%' and payload->'data'->>'productId'=product::text and payload->'data'->>'alertMode'='ringtone') then raise exception 'Cross-chain alert did not name the actual winning chain'; end if;
 select count(*) into jobs from private.drink2_push_jobs where recipient=person and kind='price-drop';
 -- Stable cheap prices cannot enqueue another copy, and missing sale evidence clears the badge.
 token:=gen_random_uuid();
 update private.price_sources set lease_token=token,lease_until=now()+interval '10 minutes' where offer_id=winner;
 insert into private.price_check_runs(id,offer_id) values(token,winner);
 perform public.finish_price_check(winner,token,3499,true,'{}');
 if (select count(*) from private.drink2_push_jobs where recipient=person and kind='price-drop')<>jobs then raise exception 'Duplicate check duplicated an alert'; end if;
 if (select reference_cents from public.price_offers where id=winner) is not null then raise exception 'Expired advertised sale reference survived'; end if;
 if not exists(select 1 from public.price_history where offer_id=winner and cents=3499 and available) then raise exception 'Actual history missing'; end if;
 -- A real drop must reach its owner, never another account.
 update public.price_offers set previous_cents=4500 where id=winner;
 document:=public.get_home_price_market();
 if not exists(select 1 from jsonb_array_elements(document->'drops') p where p->>'id'=product::text) then raise exception 'Home omitted personal drop'; end if;
 perform set_config('request.jwt.claim.sub',other_person::text,true);
 document:=public.get_home_price_market();
 if exists(select 1 from jsonb_array_elements(document->'drops') p where p->>'id'=product::text) then raise exception 'Home leaked another account monitor'; end if;
 perform set_config('request.jwt.claim.sub',person::text,true);
 select id,canonical_id into alias_product,canonical from public.price_products where canonical_id is not null limit 1;
 execute 'set local role authenticated';
 perform public.set_price_monitor(alias_product,5100,'notification');
 execute 'reset role';
 if not exists(select 1 from public.price_watches where user_id=person and product_id=canonical and target_cents=5100) then raise exception 'Legacy retailer link failed to resolve bottle'; end if;
 if exists(select 1 from public.price_watches where product_id=alias_product) then raise exception 'Alias created a duplicate monitor'; end if;
 if (select count(*) from public.price_products where active)<555 then raise exception 'Expanded catalogue is missing bottles'; end if;
 if exists(select 1 from public.price_products where active and (image_url is null or image_url not like 'https://%')) then raise exception 'Bottle icon missing'; end if;
 -- Different sizes/packs are never part of a merged bottle identity.
 if exists(select 1 from public.price_products a join public.price_products p on p.id=a.canonical_id where a.size_ml<>p.size_ml or a.pack_count<>p.pack_count) then raise exception 'Variant mismatch in aliases'; end if;
end $$;
select 'BOTTLE_MARKET_DATABASE_SIMULATIONS_OK' as result;
rollback;
