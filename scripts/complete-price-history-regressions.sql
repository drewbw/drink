-- Archive, cursor, scope and scheduler tests never commit simulated prices or pushes.
begin;
do $$
declare person uuid; product uuid; first_offer uuid; second_offer uuid; wrong_offer uuid; response jsonb; cursor jsonb; anchor timestamptz; keys jsonb:='{}'; item jsonb; seen integer:=0; total integer; blocked boolean:=false; claims jsonb; claim_id uuid;
begin
 if (select count(distinct o.product_id) from public.price_history h join public.price_offers o on o.id=h.offer_id join public.price_products p on p.id=o.product_id where p.active)<>(select count(*) from public.price_products where active) then raise exception 'Every catalogue bottle must have its actual initial observation'; end if;
 if exists(select 1 from cron.job where command ilike '%delete from public.price_history%') then raise exception 'Full history is still scheduled for deletion'; end if;
 if has_function_privilege('anon','public.get_bottle_price_history(uuid,text,uuid,timestamptz,uuid,timestamptz)','execute') then raise exception 'History RPC exposed without authentication'; end if;
 select id into person from public.profiles order by id limit 1;
 select id into product from public.price_products where slug='smirnoff-red-700';
 select id into first_offer from public.price_offers where product_id=product order by id limit 1;
 select id into second_offer from public.price_offers where product_id=product order by id offset 1 limit 1;
 select id into wrong_offer from public.price_offers where product_id<>product limit 1;
 delete from public.price_history h using public.price_offers o where o.id=h.offer_id and o.product_id=product;
 insert into public.price_history(offer_id,checked_at,cents,available)
 select offer,now()-interval '3 hours'*g,4000+g%50,true from generate_series(0,1152) g cross join unnest(array[first_offer,second_offer]) offer;
 perform set_config('request.jwt.claim.sub',person::text,true);
 execute 'set local role authenticated';
 response:=public.get_bottle_price_history(product);
 total:=(response->'summary'->>'count')::integer; anchor:=(response->>'as_of')::timestamptz;
 if total<>2306 then raise exception 'Full history lost archive rows: %',total; end if;
 if (response->'summary'->>'first_at')::timestamptz>now()-interval '140 days' then raise exception 'All history clips old observations'; end if;
 if not exists(select 1 from jsonb_array_elements(response->'series') s cross join jsonb_array_elements(s->'points') p where (p->>'at')::timestamptz<now()-interval '90 days') then raise exception 'All-time chart has a hidden age limit'; end if;
 loop
  for item in select * from jsonb_array_elements(response->'observations') loop
   if keys ? ((item->>'offer_id')||':'||(item->>'at')) then raise exception 'History pagination duplicated a tied timestamp'; end if;
   keys:=keys||jsonb_build_object((item->>'offer_id')||':'||(item->>'at'),true); seen:=seen+1;
  end loop;
  cursor:=response->'next';exit when cursor is null or cursor='null'::jsonb;
  response:=public.get_bottle_price_history(product,'all',null,(cursor->>'at')::timestamptz,(cursor->>'offer_id')::uuid,anchor);
  if (response->'summary'->>'count')::integer<>total then raise exception 'Snapshot count changed during paging'; end if;
 end loop;
 if seen<>2306 then raise exception 'Full archive pagination skipped rows: %',seen; end if;
 response:=public.get_bottle_price_history(product,'all',first_offer);
 if (response->'summary'->>'count')::integer<>1153 or jsonb_array_length(response->'series')<>1 then raise exception 'Retailer history filter failed'; end if;
 response:=public.get_bottle_price_history(product,'1d');
 if (response->'summary'->>'count')::integer<>18 then raise exception 'Day filter does not match observed dates'; end if;
 begin perform public.get_bottle_price_history(product,'all',wrong_offer); exception when raise_exception then blocked:=true; end;
 if not blocked then raise exception 'Cross-bottle retailer accepted'; end if;
 blocked:=false;
 begin perform public.get_bottle_price_history(product,'all',null,now(),null); exception when raise_exception then blocked:=true; end;
 if not blocked then raise exception 'Partial cursor accepted'; end if;
 execute 'reset role';
 -- An unwatched bottle still gets a daily baseline check, without bypassing the budget.
 delete from public.price_watches where product_id=product;
 update private.price_sources set next_check_at=now()+interval '2 days',lease_until=null;
 update private.price_sources set featured=false,enabled=true,next_check_at=now()-interval '1 day' where offer_id=first_offer;
 claims:=public.claim_price_checks((select worker_token from private.price_monitor_config));
 if jsonb_array_length(claims)<>1 or claims->0->>'offer_id'<>first_offer::text then raise exception 'Catalogue baseline scheduling failed'; end if;
 if (select next_check_at from private.price_sources where offer_id=first_offer)<now()+interval '23 hours' then raise exception 'Unwatched catalogue is not on daily cadence'; end if;
 perform public.finish_price_check(first_offer,(claims->0->>'lease_token')::uuid,null,false,'{}','test_ambiguous');
 if (select next_check_at from private.price_sources where offer_id=first_offer)<now()+interval '23 hours' then raise exception 'Failed catalogue check spends repeatedly within a day'; end if;
 update private.price_sources set next_check_at=now()-interval '1 day',lease_until=null where offer_id=first_offer;
 insert into private.price_check_runs(id,offer_id) select gen_random_uuid(),first_offer from generate_series(1,greatest(0,250-(select count(*) from private.price_check_runs where reserved_at>=date_trunc('day',now()))));
 claims:=public.claim_price_checks((select worker_token from private.price_monitor_config));
 if jsonb_array_length(claims)<>0 then raise exception 'Catalogue bypasses reserved request cap'; end if;
end $$;
select 'COMPLETE_PRICE_HISTORY_REGRESSIONS_OK 2306 observations, tied cursors, 144-day archive, retailer/date filters, daily baseline and budget' as result;
rollback;
