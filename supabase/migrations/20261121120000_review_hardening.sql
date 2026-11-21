-- Production review fixes.

-- 1) Bar-team return is role-specific and a demotion by someone else clears it.
alter table public.event_people add column if not exists past_bar_role text check (past_bar_role in ('bartender', 'host'));
update public.event_people set past_bar_role = case when role in ('host', 'bartender') then role when was_bar_team then 'bartender' else null end
  where past_bar_role is null and (role in ('host', 'bartender') or was_bar_team);

create or replace function private.remember_bar_team() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    new.past_bar_role := old.past_bar_role;
    new.was_bar_team := old.was_bar_team;
    -- Someone else moved them off the bar team: that is a demotion, so they can't walk straight back.
    if old.role in ('host', 'bartender') and new.role = 'guest' and auth.uid() is distinct from new.user_id then
      new.past_bar_role := null;
      new.was_bar_team := false;
    end if;
  end if;
  if new.role = 'host' then new.past_bar_role := 'host'; new.was_bar_team := true;
  elsif new.role = 'bartender' and coalesce(new.past_bar_role, '') <> 'host' then new.past_bar_role := 'bartender'; new.was_bar_team := true;
  end if;
  return new;
end $$;

create or replace function private.request_event_role_change(target_event_id uuid, requested_role text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare actor uuid := auth.uid(); room public.events%rowtype; member_role text; past text; prior public.event_access_requests%rowtype; may_return boolean;
begin
  if actor is null then raise exception 'Authentication required'; end if;
  if requested_role not in ('guest', 'host', 'bartender') then raise exception 'Choose a valid role'; end if;
  select * into room from public.events where id = target_event_id for update;
  if room.id is null or room.status in ('completed', 'cancelled') then raise exception 'This event has ended'; end if;
  select role, past_bar_role into member_role, past from public.event_people where event_id = room.id and user_id = actor for update;
  if member_role is null then raise exception 'Join this event first'; end if;
  if member_role = requested_role then return jsonb_build_object('pending', false); end if;
  if requested_role in ('host', 'bartender') and exists(select 1 from auth.users where id = actor and is_anonymous) then raise exception 'Create an account before joining the bar team'; end if;
  -- Straight back only to the bar-team role you held (or a lower one); hosts approve anything else.
  may_return := actor = room.owner_id or past = 'host' or (past = 'bartender' and requested_role = 'bartender');
  if member_role = 'guest' and requested_role in ('host', 'bartender') and not may_return then
    select * into prior from public.event_access_requests where event_id = room.id and user_id = actor and request_kind = 'role';
    if prior.status = 'pending' and prior.requested_role = requested_role then return jsonb_build_object('pending', true); end if;
    if prior.responded_at > now() - interval '5 minutes' then raise exception 'Please wait five minutes before requesting again'; end if;
    insert into public.event_access_requests(event_id, user_id, request_kind, requested_role) values(room.id, actor, 'role', requested_role)
    on conflict(event_id, user_id, request_kind) do update set requested_role = excluded.requested_role, status = 'pending', created_at = now(), responded_at = null, reviewed_by = null;
    return jsonb_build_object('pending', true);
  end if;
  -- A bartender promoting themselves to host also needs approval unless they were host before.
  if member_role = 'bartender' and requested_role = 'host' and not (actor = room.owner_id or past = 'host') then
    select * into prior from public.event_access_requests where event_id = room.id and user_id = actor and request_kind = 'role';
    if prior.status = 'pending' and prior.requested_role = requested_role then return jsonb_build_object('pending', true); end if;
    if prior.responded_at > now() - interval '5 minutes' then raise exception 'Please wait five minutes before requesting again'; end if;
    insert into public.event_access_requests(event_id, user_id, request_kind, requested_role) values(room.id, actor, 'role', requested_role)
    on conflict(event_id, user_id, request_kind) do update set requested_role = excluded.requested_role, status = 'pending', created_at = now(), responded_at = null, reviewed_by = null;
    return jsonb_build_object('pending', true);
  end if;
  update public.event_people set role = requested_role where event_id = room.id and user_id = actor;
  if requested_role = 'guest' then update public.drink_requests set assigned_bartender_id = null where event_id = room.id and assigned_bartender_id = actor and status = 'assigned'; end if;
  update public.event_access_requests set status = 'declined', responded_at = now() where event_id = room.id and user_id = actor and request_kind = 'role' and status = 'pending';
  return jsonb_build_object('pending', false);
end $$;

-- 3) Your country is only stored while your flag is on.
create or replace function private.clear_hidden_country() returns trigger language plpgsql set search_path = '' as $$
begin
  if not coalesce(new.show_flag, false) then new.country_code := null; end if;
  return new;
end $$;
drop trigger if exists clear_hidden_country on public.profiles;
create trigger clear_hidden_country before insert or update of show_flag, country_code on public.profiles
  for each row execute function private.clear_hidden_country();
update public.profiles set country_code = null where not show_flag and country_code is not null;

-- 2) Coffee orders must be a real coffee whose base is stocked and switched on.
CREATE OR REPLACE FUNCTION private.validate_drink2_order()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare unrestricted boolean; recipe record; ingredient text; ingredient_kind text;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if new.walk_up and not private.can_manage_event(new.event_id) then raise exception 'Only the bar team can log orders for other people'; end if;
  if length(btrim(new.drink_name)) not between 1 and 80 or length(coalesce(new.notes,''))>1000 or length(coalesce(new.for_name,''))>60 then raise exception 'Invalid order details'; end if;
  select guests_can_order_anything into unrestricted from public.events where id=new.event_id;
  select * into recipe from private.drink2_menu_catalog where kind='cocktail' and lower(name)=lower(new.drink_name)
    and ((lower(nullif(btrim(new.alcohol),'')) is not distinct from lower(nullif(btrim(spirit),''))
      and lower(nullif(btrim(new.mixer),'')) is not distinct from lower(nullif(btrim(mix),'')))
      or (new.alcohol is null and new.mixer is null)) limit 1;
  if found then
    if exists(select 1 from public.event_bar_items where event_id=new.event_id and kind='cocktail' and item_key=recipe.item_key and case when unrestricted then guest_disabled else not available end) then
      raise exception 'This drink has been taken off the menu';
    end if;
    if not unrestricted and exists(select 1 from unnest(recipe.needs) need where not exists(
      select 1 from public.event_bar_items where event_id=new.event_id and item_key=need and available and (quantity is null or quantity>0))) then
      raise exception 'This drink is no longer stocked';
    end if;
    new.alcohol := recipe.spirit;
    new.mixer := recipe.mix;
    return new;
  end if;
  if exists(select 1 from public.event_bar_items where event_id=new.event_id and kind='cocktail' and custom and lower(name)=lower(new.drink_name) and available and (not unrestricted or not guest_disabled)) then return new; end if;
  -- Coffee is made to order from the coffee shelf. It must be a real coffee from the menu, and its
  -- base (beans, chocolate, chai or matcha) must be on the bar and switched on.
  if new.alcohol is null and new.mixer is null and coalesce(new.notes,'') ~ '(^|\n)Coffee: ' then
    declare base text[] := case
      when new.drink_name ~* 'hot chocolate' then array['chocolate']
      when new.drink_name ~* 'chai latte' then array['chai']
      when new.drink_name ~* 'matcha latte' then array['matcha']
      when new.drink_name ~* '(flat white|latte|cappuccino|long black|americano|espresso|macchiato|piccolo|cortado|mocha)' then array['espresso-beans','decaf-beans']
      else null end;
    begin
      if base is null then raise exception 'Choose a drink from the menu'; end if;
      if coalesce(unrestricted,false) then
        if not exists(select 1 from unnest(base) k where not exists(select 1 from public.event_bar_items b where b.event_id=new.event_id and b.kind='coffee' and b.item_key=k and (b.guest_disabled or b.quantity=0))) then
          raise exception 'Coffee isn''t on the bar right now';
        end if;
      elsif not exists(select 1 from public.event_bar_items b where b.event_id=new.event_id and b.kind='coffee' and b.item_key=any(base) and b.available and (b.quantity is null or b.quantity>0)) then
        raise exception 'Coffee isn''t on the bar right now';
      end if;
    end;
    return new;
  end if;
  if new.alcohol is null and new.mixer is null then raise exception 'Choose a drink from the menu'; end if;
  for ingredient,ingredient_kind in select new.alcohol,'alcohol' union all select new.mixer,'mixer' loop
    if ingredient is null then continue; end if;
    if new.walk_up and private.can_manage_event(new.event_id)
      and not exists(select 1 from public.event_bar_items where event_id=new.event_id and lower(name)=lower(ingredient)) then
      if length(btrim(ingredient)) not between 1 and 60 then raise exception 'Keep custom ingredient names between 1 and 60 characters'; end if;
      continue;
    end if;
    if unrestricted then
      if exists(select 1 from public.event_bar_items where event_id=new.event_id and lower(name)=lower(ingredient) and (kind=ingredient_kind or (ingredient_kind='mixer' and kind='water')) and guest_disabled) then raise exception 'This drink has been taken off the menu'; end if;
      if not exists(select 1 from private.drink2_menu_catalog where lower(name)=lower(ingredient) and (kind=ingredient_kind or (ingredient_kind='mixer' and kind='water')))
        and not exists(select 1 from public.event_bar_items where event_id=new.event_id and lower(name)=lower(ingredient) and custom and available and not guest_disabled and (quantity is null or quantity>0) and (kind=ingredient_kind or (ingredient_kind='mixer' and kind='water'))) then raise exception 'Choose a drink from the menu'; end if;
    elsif not exists(select 1 from public.event_bar_items where event_id=new.event_id and lower(name)=lower(ingredient) and available and (quantity is null or quantity>0) and (kind=ingredient_kind or (ingredient_kind='mixer' and kind='water'))) then
      raise exception 'This drink is no longer stocked';
    end if;
  end loop;
  return new;
end;
$function$
;
