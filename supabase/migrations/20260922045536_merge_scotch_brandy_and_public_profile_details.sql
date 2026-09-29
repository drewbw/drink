-- Scotch and brandy are one stock line everywhere. Legacy clients are normalized server-side.
do $$
declare old_row public.event_bar_items%rowtype;
begin
  for old_row in
    select * from public.event_bar_items where kind='alcohol' and item_key='scotch'
  loop
    if exists (
      select 1 from public.event_bar_items
      where event_id=old_row.event_id and kind='alcohol' and item_key='brandy'
    ) then
      update public.event_bar_items as current
      set name='Scotch / brandy',
          available=current.available or old_row.available,
          guest_disabled=current.guest_disabled and old_row.guest_disabled,
          quantity=case when current.quantity is null or old_row.quantity is null then null else current.quantity+old_row.quantity end,
          position=least(current.position,old_row.position)
      where current.event_id=old_row.event_id and current.kind='alcohol' and current.item_key='brandy';
      delete from public.event_bar_items where id=old_row.id;
    else
      update public.event_bar_items set item_key='brandy',name='Scotch / brandy' where id=old_row.id;
    end if;
  end loop;
  update public.event_bar_items set name='Scotch / brandy'
  where kind='alcohol' and item_key='brandy' and name<>'Scotch / brandy';
end $$;

create or replace function private.normalize_scotch_brandy_stock()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
  if new.kind='alcohol' and new.item_key in ('scotch','brandy') then
    new.item_key := 'brandy';
    new.name := 'Scotch / brandy';
  end if;
  return new;
end;
$$;
revoke all on function private.normalize_scotch_brandy_stock() from public,anon,authenticated;
drop trigger if exists normalize_scotch_brandy_stock on public.event_bar_items;
create trigger normalize_scotch_brandy_stock before insert or update on public.event_bar_items
for each row execute function private.normalize_scotch_brandy_stock();

create or replace function private.normalize_scotch_brandy_order()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
  if lower(coalesce(new.alcohol,'')) in ('scotch','brandy','scotch / brandy') then
    new.alcohol := 'Scotch / brandy';
  end if;
  return new;
end;
$$;
revoke all on function private.normalize_scotch_brandy_order() from public,anon,authenticated;
drop trigger if exists normalize_scotch_brandy_order on public.drink_requests;
create trigger normalize_scotch_brandy_order before insert on public.drink_requests
for each row execute function private.normalize_scotch_brandy_order();

delete from private.drink2_menu_catalog where kind='alcohol' and item_key='scotch';
update private.drink2_menu_catalog set name='Scotch / brandy'
where kind='alcohol' and item_key='brandy';
update private.drink2_menu_catalog
set needs=array_replace(needs,'scotch','brandy'),spirit='Scotch / brandy'
where kind='cocktail' and item_key in ('scotch-soda','brandy-dry');

-- Accepted friends get a single, bounded profile card query: description, rank and friend count.
create or replace function private.get_friend_profile_cards()
returns table(
  friendship_id uuid,profile_id uuid,display_name text,handle text,avatar_url text,
  bio text,rank text,friend_count bigint
)
language sql stable security definer set search_path='' as $$
  with accepted as (
    select f.id as friendship_id,
      case when f.user_one=(select auth.uid()) then f.user_two else f.user_one end as friend_id
    from public.friendships f
    where (select auth.uid()) is not null
      and (select auth.uid()) in (f.user_one,f.user_two)
      and f.status='accepted'
  ),
  serves as (
    select a.friend_id,count(d.id)::bigint as total
    from accepted a left join public.event_drinks d on d.served_by=a.friend_id
    group by a.friend_id
  ),
  counts as (
    select a.friend_id,count(f.id)::bigint as total
    from accepted a
    left join public.friendships f on a.friend_id in (f.user_one,f.user_two) and f.status='accepted'
    group by a.friend_id
  )
  select a.friendship_id,p.id,p.display_name,p.handle,p.avatar_url,p.bio,
    case when p.is_elite or coalesce(s.total,0)>=250 then 'Elite'
      when s.total>=100 then 'Headliner' when s.total>=50 then 'Pour Pro'
      when s.total>=25 then 'Mixer' when s.total>=10 then 'Shaker' else 'Rookie' end,
    coalesce(c.total,0)
  from accepted a
  join public.profiles p on p.id=a.friend_id
  left join serves s on s.friend_id=a.friend_id
  left join counts c on c.friend_id=a.friend_id
  order by p.display_name,p.handle;
$$;
revoke all on function private.get_friend_profile_cards() from public,anon;
grant execute on function private.get_friend_profile_cards() to authenticated;

create or replace function public.get_friend_profile_cards()
returns table(
  friendship_id uuid,profile_id uuid,display_name text,handle text,avatar_url text,
  bio text,rank text,friend_count bigint
)
language sql stable security invoker set search_path='' as $$
  select * from private.get_friend_profile_cards();
$$;
revoke all on function public.get_friend_profile_cards() from public,anon;
grant execute on function public.get_friend_profile_cards() to authenticated;
