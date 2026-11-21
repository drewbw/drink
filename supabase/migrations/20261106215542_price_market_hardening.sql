-- Only the bounded RPC may create or edit a watch. Ownership is checked inside it.
revoke insert,update on public.price_watches from authenticated;
revoke insert(user_id,product_id,target_cents,alerts),update(target_cents,alerts) on public.price_watches from authenticated;
create or replace function public.set_price_watch(watched_product uuid,price_target integer default null,enable_alerts boolean default false) returns void
language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null then raise exception 'Sign in required'; end if;
 perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text,76290212));
 if not exists(select 1 from public.price_products where id=watched_product and active) then raise exception 'Product unavailable'; end if;
 if not exists(select 1 from public.price_watches where user_id=auth.uid() and product_id=watched_product)
 and (select count(*) from public.price_watches where user_id=auth.uid())>=100 then raise exception 'Watchlist limit reached'; end if;
 insert into public.price_watches(user_id,product_id,target_cents,alerts) values(auth.uid(),watched_product,price_target,enable_alerts)
 on conflict(user_id,product_id) do update set target_cents=excluded.target_cents,alerts=excluded.alerts;
end $$;
revoke all on function public.set_price_watch(uuid,integer,boolean) from public,anon;
grant execute on function public.set_price_watch(uuid,integer,boolean) to authenticated;

create function private.cancel_price_watch_pushes() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='DELETE' or new.alerts=false or new.target_cents is distinct from old.target_cents then
   update private.drink2_push_jobs set status='failed',last_error='Price watch changed',updated_at=now()
   where recipient=old.user_id and kind='price-drop' and payload->'data'->>'productId'=old.product_id::text and status='pending';
 end if;
 return null;
end $$;
revoke all on function private.cancel_price_watch_pushes() from public,anon,authenticated;
create trigger price_watch_cancel_push after update of alerts,target_cents or delete on public.price_watches for each row execute function private.cancel_price_watch_pushes();

create or replace function private.tick_price_monitor() returns void language plpgsql security definer set search_path='' as $$
declare cfg private.price_monitor_config%rowtype;
begin
 select * into cfg from private.price_monitor_config where singleton;
 if not cfg.enabled then return; end if;
 perform net.http_post(url:='https://aanlrvuwtmunkbmejoeg.supabase.co/functions/v1/price-monitor',headers:=jsonb_build_object('Content-Type','application/json','x-price-worker-token',cfg.worker_token),body:='{}'::jsonb,timeout_milliseconds:=120000);
 update private.price_monitor_config set last_invoked_at=now() where singleton;
end $$;
