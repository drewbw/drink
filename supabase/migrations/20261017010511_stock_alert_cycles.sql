create or replace function private.stock_empty_alert() returns trigger language plpgsql security definer set search_path='' as $$
declare person uuid; room_title text;
begin
  if new.quantity=0 and coalesce(old.quantity,10)>0 and new.available then
    select title into room_title from public.events where id=new.event_id and status in ('upcoming','live');
    if room_title is null then return new; end if;
    for person in select user_id from public.event_people where event_id=new.event_id and role in ('host','bartender') and user_id is not null union select owner_id from public.events where id=new.event_id loop
      perform private.enqueue_drink2_push(person,'stock-empty','Order more',new.name||' is empty at '||room_title||'. Time to restock.',
        jsonb_build_object('screen','EventDetails','eventId',new.event_id,'itemId',new.id,'itemName',new.name,'action','restock'),
        'empty:'||new.id||':'||gen_random_uuid());
    end loop;
  elsif new.quantity>0 and coalesce(old.quantity,0)=0 then
    update public.activity_notifications set read_at=coalesce(read_at,now()) where kind='stock-empty' and data->>'itemId'=new.id::text and read_at is null;
    update private.drink2_push_jobs set status='skipped',updated_at=now() where kind='stock-empty' and payload->'data'->>'itemId'=new.id::text and status='pending';
  end if;
  return new;
end $$;

