-- Coffee orders (no spirit or mixer, a 'Coffee:' spec in the notes) are accepted when the bar stocks coffee.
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
  -- Coffee is made to order from the coffee shelf; it names no spirit or mixer.
  if new.alcohol is null and new.mixer is null and coalesce(new.notes,'') ~ '(^|\n)Coffee: ' then
    if not coalesce(unrestricted,false) and not exists(select 1 from public.event_bar_items where event_id=new.event_id and kind='coffee' and available and (quantity is null or quantity>0)) then
      raise exception 'Coffee isn''t on the bar right now';
    end if;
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
