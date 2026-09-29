-- Restore distinct spirits without inventing the pre-merge quantities.
drop trigger if exists normalize_scotch_brandy_stock on public.event_bar_items;
drop trigger if exists normalize_scotch_brandy_order on public.drink_requests;
drop function if exists private.normalize_scotch_brandy_stock();
drop function if exists private.normalize_scotch_brandy_order();
update public.event_bar_items set name='Brandy' where kind='alcohol' and item_key='brandy';
insert into private.drink2_menu_catalog(kind,item_key,name,needs) values('alcohol','scotch','Scotch',array[]::text[]) on conflict(kind,item_key) do update set name=excluded.name;
update private.drink2_menu_catalog set name='Brandy' where kind='alcohol' and item_key='brandy';
update private.drink2_menu_catalog set spirit='Scotch',needs=array['scotch','soda-water'] where kind='cocktail' and item_key='scotch-soda';
update private.drink2_menu_catalog set spirit='Brandy' where kind='cocktail' and item_key='brandy-dry';
alter table public.profiles add column location text check(char_length(location)<=60),
 add column favourite_drink text check(char_length(favourite_drink)<=80);
alter table public.events add column visibility text not null default 'private' check(visibility in ('public','private'));
alter table public.notification_preferences add column runner_mode boolean not null default false,
 add column private_events boolean not null default true,
 add column confirm_orders boolean not null default false,
 add column quiet_entrances boolean not null default false;
-- Only safe profile metadata is exposed. Private titles, dates, codes and IDs never leave SQL.
create function private.profile_events(target_profile_id uuid)
returns table(event_id uuid,title text,starts_at timestamptz,visibility text)
language sql stable security definer set search_path='' as $$
 select case when e.visibility='public' or e.owner_id=(select auth.uid()) then e.id end,
 case when e.visibility='public' or e.owner_id=(select auth.uid()) then e.title else 'Private event' end,
 case when e.visibility='public' or e.owner_id=(select auth.uid()) then e.starts_at end,e.visibility
 from public.events e where (select auth.uid()) is not null and e.owner_id=target_profile_id and e.status<>'cancelled'
 order by e.starts_at desc limit 100;
$$;
revoke all on function private.profile_events(uuid) from public,anon;
grant execute on function private.profile_events(uuid) to authenticated;
create function public.profile_events(target_profile_id uuid)
returns table(event_id uuid,title text,starts_at timestamptz,visibility text)
language sql stable security invoker set search_path='' as $$ select * from private.profile_events(target_profile_id); $$;
revoke all on function public.profile_events(uuid) from public,anon;
grant execute on function public.profile_events(uuid) to authenticated;
