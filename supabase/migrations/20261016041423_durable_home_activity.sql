create table public.activity_notifications (
  id uuid primary key default gen_random_uuid(),
  recipient uuid not null references auth.users(id) on delete cascade,
  kind text not null,
  title text not null,
  body text not null default '',
  data jsonb not null default '{}'::jsonb,
  dedupe_key text not null,
  created_at timestamptz not null default now(),
  read_at timestamptz,
  unique (recipient, dedupe_key)
);
create index activity_notifications_recipient_created_idx on public.activity_notifications(recipient,created_at desc,id desc);
create index activity_notifications_unread_idx on public.activity_notifications(recipient) where read_at is null;
alter table public.activity_notifications enable row level security;
revoke all on public.activity_notifications from anon,authenticated;
grant select on public.activity_notifications to authenticated;
grant update(read_at) on public.activity_notifications to authenticated;
create policy "Recipients can read their activity" on public.activity_notifications for select to authenticated using (recipient=(select auth.uid()));
create policy "Recipients can mark their activity read" on public.activity_notifications for update to authenticated using (recipient=(select auth.uid())) with check (recipient=(select auth.uid()));

create or replace function private.enqueue_drink2_push(person uuid,kind text,title text,body text,data jsonb,dedupe text)
returns void language plpgsql security definer set search_path='' as $function$
begin
  if person is null or kind not in ('new-order','drink-ready','event-invite','bartender-invite','event-ended','event-access','event-update','order-cancelled') then return; end if;
  -- In-app activity exists independently of OS permission, device registration and push opt-outs.
  insert into public.activity_notifications(recipient,kind,title,body,data,dedupe_key)
  values(person,kind,left(title,100),left(coalesce(body,''),200),coalesce(data,'{}'::jsonb)||jsonb_build_object('notificationKind',kind),coalesce(dedupe,gen_random_uuid()::text))
  on conflict(recipient,dedupe_key) do nothing;
  if not private.drink2_notification_allowed(person,kind) then return; end if;
  insert into private.drink2_push_jobs as jobs(recipient,token,kind,payload,dedupe_key)
  select person,t.expo_push_token,kind,jsonb_build_object('title',left(title,100),'body',left(body,200),'data',coalesce(data,'{}'::jsonb)||jsonb_build_object('notificationKind',kind)),dedupe
  from public.device_push_tokens t where t.user_id=person
  on conflict(dedupe_key,token) do update set status='pending',payload=excluded.payload,available_at=now(),updated_at=now()
  where jobs.kind='drink-ready' and jobs.status='skipped' and jobs.attempts=0;
end $function$;
revoke all on function private.enqueue_drink2_push(uuid,text,text,text,jsonb,text) from public,anon,authenticated;

insert into public.activity_notifications(recipient,kind,title,body,data,dedupe_key,created_at)
select distinct on (recipient,dedupe_key) recipient,kind,coalesce(payload->>'title','Event activity'),coalesce(payload->>'body',''),coalesce(payload->'data','{}'::jsonb),dedupe_key,created_at
from private.drink2_push_jobs
where recipient is not null and dedupe_key is not null and kind in ('new-order','drink-ready','event-invite','bartender-invite','event-ended','event-access','event-update','order-cancelled')
order by recipient,dedupe_key,created_at
on conflict(recipient,dedupe_key) do nothing;

create or replace function private.reconcile_order_activity()
returns trigger language plpgsql security definer set search_path='' as $function$
begin
  if new.status<>'assigned' then
    update public.activity_notifications set read_at=coalesce(read_at,now()) where kind='new-order' and data->>'requestId'=new.id::text and read_at is null;
  end if;
  if new.status<>'completed' then
    delete from public.activity_notifications where kind='drink-ready' and data->>'requestId'=new.id::text;
  elsif new.picked_up_at is not null then
    update public.activity_notifications set read_at=coalesce(read_at,now()) where kind='drink-ready' and data->>'requestId'=new.id::text and read_at is null;
  end if;
  return new;
end $function$;
revoke all on function private.reconcile_order_activity() from public,anon,authenticated;
create trigger reconcile_order_activity after update of status,picked_up_at on public.drink_requests for each row execute function private.reconcile_order_activity();
create index activity_notifications_request_idx on public.activity_notifications((data->>'requestId')) where kind in ('new-order','drink-ready');
do $$ begin
  if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='activity_notifications') then
    alter publication supabase_realtime add table public.activity_notifications;
  end if;
end $$;
notify pgrst,'reload schema';
