-- Price alerts use the durable push outbox, without adding market clutter to the event feed.
-- Keep every existing event/moment permission and dedupe rule intact.
do $migration$
declare definition text; branch text;
begin
 select pg_get_functiondef('private.enqueue_drink2_push(uuid,text,text,text,jsonb,text)'::regprocedure) into definition;
 branch:=$branch$  if kind='price-drop' then
    if person is null or not private.drink2_notification_allowed(person,kind) then return; end if;
    insert into private.drink2_push_jobs(recipient,token,kind,payload,dedupe_key)
    select person,t.expo_push_token,kind,jsonb_build_object('title',left(title,100),'body',left(coalesce(body,''),200),'data',coalesce(data,'{}'::jsonb)||jsonb_build_object('notificationKind',kind,'alertMode',w.alert_mode)),dedupe
    from public.device_push_tokens t join public.price_watches w on w.user_id=t.user_id
    where t.user_id=person and w.product_id::text=data->>'productId' and w.alerts
    on conflict(dedupe_key,token) do nothing;
    return;
  end if;
$branch$;
 if position(E'\nbegin\n' in definition)=0 or position('if kind=''price-drop'' then' in definition)>0 then raise exception 'Review price alert queue patch'; end if;
 execute replace(definition,E'\nbegin\n',E'\nbegin\n'||branch);
end $migration$;
