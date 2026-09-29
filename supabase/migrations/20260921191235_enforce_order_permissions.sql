-- Server-side menu checks protect orders even from old or modified app clients.
create table private.drink2_menu_catalog (
  kind text not null,item_key text not null,name text not null,needs text[] not null,
  spirit text,mix text,primary key(kind,item_key)
);
alter table private.drink2_menu_catalog enable row level security;
revoke all on private.drink2_menu_catalog from public,anon,authenticated;
insert into private.drink2_menu_catalog(kind,item_key,name,needs,spirit,mix) values
('alcohol','vodka','Vodka',array[]::text[],null,null),
('alcohol','gin','Gin',array[]::text[],null,null),
('alcohol','tequila','Tequila',array[]::text[],null,null),
('alcohol','white-rum','White rum',array[]::text[],null,null),
('alcohol','dark-rum','Dark rum',array[]::text[],null,null),
('alcohol','spiced-rum','Spiced rum',array[]::text[],null,null),
('alcohol','whiskey','Whiskey',array[]::text[],null,null),
('alcohol','bourbon','Bourbon',array[]::text[],null,null),
('alcohol','scotch','Scotch',array[]::text[],null,null),
('alcohol','brandy','Brandy',array[]::text[],null,null),
('alcohol','aperol','Aperol',array[]::text[],null,null),
('alcohol','campari','Campari',array[]::text[],null,null),
('alcohol','sweet-vermouth','Sweet vermouth',array[]::text[],null,null),
('alcohol','dry-vermouth','Dry vermouth',array[]::text[],null,null),
('alcohol','triple-sec','Triple sec',array[]::text[],null,null),
('alcohol','coffee-liqueur','Coffee liqueur',array[]::text[],null,null),
('alcohol','amaretto','Amaretto',array[]::text[],null,null),
('alcohol','irish-cream','Irish cream',array[]::text[],null,null),
('alcohol','peach-schnapps','Peach schnapps',array[]::text[],null,null),
('alcohol','elderflower-liqueur','Elderflower liqueur',array[]::text[],null,null),
('alcohol','blue-curacao','Blue curaçao',array[]::text[],null,null),
('alcohol','limoncello','Limoncello',array[]::text[],null,null),
('alcohol','prosecco','Prosecco',array[]::text[],null,null),
('alcohol','champagne','Champagne',array[]::text[],null,null),
('alcohol','white-wine','White wine',array[]::text[],null,null),
('alcohol','red-wine','Red wine',array[]::text[],null,null),
('alcohol','rose-wine','Rosé',array[]::text[],null,null),
('alcohol','beer','Beer',array[]::text[],null,null),
('alcohol','cider','Cider',array[]::text[],null,null),
('alcohol','hard-seltzer','Hard seltzer',array[]::text[],null,null),
('mixer','coke','Coke',array[]::text[],null,null),
('mixer','diet-coke','Diet coke',array[]::text[],null,null),
('mixer','lemonade','Lemonade',array[]::text[],null,null),
('mixer','lemon-lime-soda','Lemon-lime soda',array[]::text[],null,null),
('mixer','ginger-beer','Ginger beer',array[]::text[],null,null),
('mixer','ginger-ale','Ginger ale',array[]::text[],null,null),
('mixer','grapefruit-soda','Grapefruit soda',array[]::text[],null,null),
('mixer','red-bull','Red Bull',array[]::text[],null,null),
('mixer','v-energy','V',array[]::text[],null,null),
('mixer','iced-tea','Iced tea',array[]::text[],null,null),
('mixer','orange-juice','Orange juice',array[]::text[],null,null),
('mixer','pineapple-juice','Pineapple juice',array[]::text[],null,null),
('mixer','cranberry-juice','Cranberry juice',array[]::text[],null,null),
('mixer','apple-juice','Apple juice',array[]::text[],null,null),
('mixer','grapefruit-juice','Grapefruit juice',array[]::text[],null,null),
('mixer','tomato-juice','Tomato juice',array[]::text[],null,null),
('mixer','lime-cordial','Lime cordial',array[]::text[],null,null),
('mixer','simple-syrup','Sugar syrup',array[]::text[],null,null),
('mixer','bitters','Bitters',array[]::text[],null,null),
('mixer','espresso','Espresso',array[]::text[],null,null),
('mixer','milk','Milk',array[]::text[],null,null),
('mixer','cream','Cream',array[]::text[],null,null),
('mixer','coconut-cream','Coconut cream',array[]::text[],null,null),
('water','ice','Ice',array[]::text[],null,null),
('water','still-water','Still water',array[]::text[],null,null),
('water','sparkling-water','Sparkling water',array[]::text[],null,null),
('water','soda-water','Soda water',array[]::text[],null,null),
('water','tonic-water','Tonic water',array[]::text[],null,null),
('cocktail','gin-tonic','Gin & tonic',array['gin','tonic-water'],'Gin','Tonic water, lime'),
('cocktail','gin-lemonade','Gin & lemonade',array['gin','lemonade'],'Gin','Lemonade'),
('cocktail','gin-fizz','Gin fizz',array['gin','soda-water','simple-syrup'],'Gin','Sugar syrup, soda water'),
('cocktail','tom-collins','Tom Collins',array['gin','lemonade','soda-water'],'Gin','Lemonade, soda water'),
('cocktail','dry-martini','Dry martini',array['gin','dry-vermouth'],'Gin','Dry vermouth'),
('cocktail','negroni','Negroni',array['gin','campari','sweet-vermouth'],'Gin','Campari, sweet vermouth'),
('cocktail','french-75','French 75',array['gin','prosecco'],'Gin','Prosecco'),
('cocktail','vodka-soda','Vodka soda',array['vodka','soda-water'],'Vodka','Soda water, lime'),
('cocktail','vodka-lemonade','Vodka lemonade',array['vodka','lemonade'],'Vodka','Lemonade'),
('cocktail','vodka-cranberry','Vodka cranberry',array['vodka','cranberry-juice'],'Vodka','Cranberry juice'),
('cocktail','screwdriver','Screwdriver',array['vodka','orange-juice'],'Vodka','Orange juice'),
('cocktail','sea-breeze','Sea breeze',array['vodka','cranberry-juice','grapefruit-juice'],'Vodka','Cranberry, grapefruit'),
('cocktail','moscow-mule','Moscow mule',array['vodka','ginger-beer'],'Vodka','Ginger beer, lime'),
('cocktail','vodka-red-bull','Vodka Red Bull',array['vodka','red-bull'],'Vodka','Red Bull'),
('cocktail','vodka-v','Vodka V',array['vodka','v-energy'],'Vodka','V'),
('cocktail','vodka-martini','Vodka martini',array['vodka','dry-vermouth'],'Vodka','Dry vermouth'),
('cocktail','espresso-martini','Espresso martini',array['vodka','coffee-liqueur','espresso'],'Vodka','Coffee liqueur, espresso'),
('cocktail','white-russian','White Russian',array['vodka','coffee-liqueur','cream'],'Vodka','Coffee liqueur, cream'),
('cocktail','bloody-mary','Bloody Mary',array['vodka','tomato-juice'],'Vodka','Tomato juice'),
('cocktail','cosmopolitan','Cosmopolitan',array['vodka','triple-sec','cranberry-juice'],'Vodka','Triple sec, cranberry'),
('cocktail','blue-lagoon','Blue lagoon',array['vodka','blue-curacao','lemonade'],'Vodka','Blue curaçao, lemonade'),
('cocktail','long-island','Long Island',array['vodka','gin','white-rum','tequila','triple-sec','coke'],'Everything','Triple sec, coke'),
('cocktail','margarita','Margarita',array['tequila','triple-sec'],'Tequila','Triple sec, lime'),
('cocktail','paloma','Paloma',array['tequila','grapefruit-soda'],'Tequila','Grapefruit soda'),
('cocktail','tequila-sunrise','Tequila sunrise',array['tequila','orange-juice'],'Tequila','Orange juice'),
('cocktail','ranch-water','Ranch water',array['tequila','sparkling-water'],'Tequila','Sparkling water, lime'),
('cocktail','tequila-soda','Tequila soda',array['tequila','soda-water'],'Tequila','Soda water, lime'),
('cocktail','rum-coke','Rum & coke',array['white-rum','coke'],'White rum','Coke, lime'),
('cocktail','mojito','Mojito',array['white-rum','soda-water','lime-cordial'],'White rum','Lime, mint, soda water'),
('cocktail','daiquiri','Daiquiri',array['white-rum','simple-syrup'],'White rum','Sugar syrup, lime'),
('cocktail','pina-colada','Piña colada',array['white-rum','pineapple-juice','coconut-cream'],'White rum','Pineapple, coconut cream'),
('cocktail','dark-stormy','Dark & stormy',array['dark-rum','ginger-beer'],'Dark rum','Ginger beer, lime'),
('cocktail','spiced-dry','Spiced rum & dry',array['spiced-rum','ginger-ale'],'Spiced rum','Ginger ale'),
('cocktail','whiskey-coke','Whiskey & coke',array['whiskey','coke'],'Whiskey','Coke'),
('cocktail','whiskey-sour','Whiskey sour',array['whiskey','simple-syrup'],'Whiskey','Sugar syrup, lemon'),
('cocktail','manhattan','Manhattan',array['whiskey','sweet-vermouth','bitters'],'Whiskey','Sweet vermouth, bitters'),
('cocktail','old-fashioned','Old fashioned',array['bourbon','bitters'],'Bourbon','Bitters, sugar'),
('cocktail','bourbon-ginger','Bourbon & ginger',array['bourbon','ginger-ale'],'Bourbon','Ginger ale'),
('cocktail','scotch-soda','Scotch & soda',array['scotch','soda-water'],'Scotch','Soda water'),
('cocktail','brandy-dry','Brandy & dry',array['brandy','ginger-ale'],'Brandy','Ginger ale'),
('cocktail','aperol-spritz','Aperol spritz',array['aperol','prosecco','soda-water'],'Aperol','Prosecco, soda water'),
('cocktail','hugo-spritz','Hugo spritz',array['elderflower-liqueur','prosecco','soda-water'],'Elderflower liqueur','Prosecco, soda water'),
('cocktail','limoncello-spritz','Limoncello spritz',array['limoncello','prosecco','soda-water'],'Limoncello','Prosecco, soda water'),
('cocktail','americano','Americano',array['campari','sweet-vermouth','soda-water'],'Campari','Sweet vermouth, soda'),
('cocktail','amaretto-sour','Amaretto sour',array['amaretto','lemonade'],'Amaretto','Lemonade'),
('cocktail','irish-cream-ice','Irish cream on ice',array['irish-cream'],'Irish cream','Over ice'),
('cocktail','mimosa','Mimosa',array['prosecco','orange-juice'],'Prosecco','Orange juice'),
('cocktail','bellini','Bellini',array['prosecco','peach-schnapps'],'Prosecco','Peach schnapps'),
('cocktail','wine-spritzer','Wine spritzer',array['white-wine','soda-water'],'White wine','Soda water'),
('cocktail','shandy','Shandy',array['beer','lemonade'],'Beer','Lemonade'),
('cocktail','lemon-lime-bitters','Lemon, lime & bitters',array['lemonade','lime-cordial','bitters'],null,'Lemonade, lime, bitters'),
('cocktail','virgin-mojito','Virgin mojito',array['soda-water','lime-cordial'],null,'Lime, mint, soda water'),
('cocktail','shirley-temple','Shirley Temple',array['lemon-lime-soda','cranberry-juice'],null,'Lemon-lime soda, cranberry'),
('cocktail','espresso-tonic','Espresso tonic',array['espresso','tonic-water'],null,'Espresso, tonic water'),
('cocktail','ginger-lime','Ginger & lime',array['ginger-beer','lime-cordial'],null,'Ginger beer, lime'),
('cocktail','arnold-palmer','Arnold Palmer',array['iced-tea','lemonade'],null,'Iced tea, lemonade'),
('cocktail','virgin-colada','Virgin colada',array['pineapple-juice','coconut-cream'],null,'Pineapple, coconut cream'),
('cocktail','cranberry-fizz','Cranberry fizz',array['cranberry-juice','soda-water'],null,'Cranberry, soda water');

create function private.validate_drink2_order() returns trigger
language plpgsql security definer set search_path='' as $$
declare unrestricted boolean; recipe record; ingredient text; ingredient_kind text;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if new.walk_up and not private.can_manage_event(new.event_id) then raise exception 'Only the bar team can log orders for other people'; end if;
  if length(btrim(new.drink_name)) not between 1 and 80 or length(coalesce(new.notes,''))>1000 or length(coalesce(new.for_name,''))>60 then raise exception 'Invalid order details'; end if;
  select guests_can_order_anything into unrestricted from public.events where id=new.event_id;
  select * into recipe from private.drink2_menu_catalog where kind='cocktail' and lower(name)=lower(new.drink_name) limit 1;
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
  if new.alcohol is null and new.mixer is null then raise exception 'Choose a drink from the menu'; end if;
  for ingredient,ingredient_kind in select new.alcohol,'alcohol' union all select new.mixer,'mixer' loop
    if ingredient is null then continue; end if;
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
$$;
revoke all on function private.validate_drink2_order() from public,anon,authenticated;
create trigger validate_drink2_order before insert on public.drink_requests for each row execute function private.validate_drink2_order();

-- A repeat completion must pass the same authorization check as the first completion.
create or replace function private.complete_drink_request(target_request_id uuid)
returns table(request_id uuid,event_id uuid,completed boolean)
language plpgsql security definer set search_path='' as $$
#variable_conflict use_column
declare actor uuid := auth.uid(); ticket public.drink_requests%rowtype;
begin
  if actor is null then raise exception 'Authentication required'; end if;
  select r.* into ticket from public.drink_requests r where r.id=target_request_id for update;
  if ticket.id is null then raise exception 'This order no longer exists'; end if;
  if not private.can_manage_event(ticket.event_id) then raise exception 'Only the bar team can complete an order'; end if;
  if ticket.status='completed' then return query select ticket.id,ticket.event_id,true; return; end if;
  if ticket.status<>'assigned' then raise exception 'This order was cancelled'; end if;
  update public.drink_requests set status='completed',completed_at=now(),assigned_bartender_id=actor,assigned_at=coalesce(ticket.assigned_at,now()) where id=ticket.id;
  insert into public.event_drinks(event_id,served_by,request_id) values(ticket.event_id,actor,ticket.id) on conflict(request_id) where request_id is not null do nothing;
  return query select ticket.id,ticket.event_id,true;
end;
$$;
