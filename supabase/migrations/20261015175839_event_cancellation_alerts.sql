create or replace function private.queue_important_event_activity()
returns trigger language plpgsql security definer set search_path='' as $$
declare person uuid; event_title text; payload jsonb; message text; room uuid;
begin
  if tg_table_name='events' then
    if new.status='completed' then return new; end if;
    room:=new.id; event_title:=new.title;
    message:=case when new.status='cancelled' then 'The event has been cancelled.' when new.starts_at is distinct from old.starts_at or new.time_zone is distinct from old.time_zone then 'The event time has changed. Open the event for the latest details.' else 'Event details have changed. Open the event for the latest details.' end;
    for person in select distinct user_id from public.event_people where event_id=room and user_id is not null union select new.owner_id loop
      if person is distinct from auth.uid() then
        perform private.enqueue_drink2_push(person,'event-update',case when new.status='cancelled' then 'Event cancelled' else 'Event updated' end,event_title||': '||message,jsonb_build_object('screen','EventDetails','eventId',room),'event-update:'||room||':'||clock_timestamp());
      end if;
    end loop;
  elsif tg_table_name='drink_requests' then
    if new.status<>'cancelled' or old.status='cancelled' then return new; end if;
    room:=new.event_id;
    select title into event_title from public.events where id=room and status in ('upcoming','live');
    if event_title is null then return new; end if;
    payload:=jsonb_build_object('screen','EventDetails','eventId',room,'requestId',new.id);
    for person in select distinct user_id from public.event_people where event_id=room and role in ('host','bartender') and user_id is not null union select new.requester_id loop
      if person is not null and person is distinct from auth.uid() then
        perform private.enqueue_drink2_push(person,'order-cancelled','Order cancelled',new.drink_name||' was cancelled at '||event_title||'.',payload,'order-cancelled:'||new.id);
      end if;
    end loop;
  end if;
  return new;
end $$;

create trigger important_event_cancelled after update of status on public.events for each row when (new.status='cancelled' and old.status is distinct from new.status) execute function private.queue_important_event_activity();
