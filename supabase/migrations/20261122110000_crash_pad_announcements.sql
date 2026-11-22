-- Crash Pad announcements.
--
-- Crash Pads reuse the event announcement feed (public.event_posts). Three changes:
--   1. In a Crash Pad only the host posts ("Breakfast at 9", "Door code changed"). Other event types
--      keep their existing rule: any member (or the owner) can post.
--   2. Authors can delete their own announcements (a mistyped door code shouldn't live forever).
--   3. Every other member of a live Crash Pad gets a push + Home activity row ("stay-announcement"),
--      gated by the "important activity" preference like the "Your room is ready" push.

-- 1. Posting rule ------------------------------------------------------------------------------------

drop policy if exists "Event members post announcements" on public.event_posts;
create policy "Event members post announcements" on public.event_posts for insert to authenticated
  with check (
    author_id = (select auth.uid())
    and (
      exists (select from public.events e where e.id = event_posts.event_id and e.owner_id = (select auth.uid()))
      or (
        private.is_event_member(event_id)
        and not exists (select from public.events e where e.id = event_posts.event_id and e.event_type = 'crash_pad')
      )
    )
  );

-- 2. Delete your own --------------------------------------------------------------------------------

grant delete on public.event_posts to authenticated;
drop policy if exists "Authors delete their announcements" on public.event_posts;
create policy "Authors delete their announcements" on public.event_posts for delete to authenticated
  using (author_id = (select auth.uid()));

-- 3. Push to Crash Pad members ----------------------------------------------------------------------

create or replace function private.notify_crash_pad_post()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  pad public.events%rowtype;
  author_name text;
  member uuid;
begin
  select * into pad from public.events where id = new.event_id;
  if pad.id is null or pad.event_type <> 'crash_pad' or pad.status in ('completed', 'cancelled') then return new; end if;
  select nullif(split_part(trim(display_name), ' ', 1), '') into author_name from public.profiles where id = new.author_id;
  for member in
    select distinct p.user_id from public.event_people p
    where p.event_id = new.event_id and p.user_id is not null and p.user_id <> new.author_id
  loop
    perform private.enqueue_drink2_push(
      member, 'stay-announcement',
      coalesce(author_name, 'Your host') || ' ' || chr(183) || ' ' || pad.title,
      left(new.body, 180),
      jsonb_build_object('eventId', new.event_id, 'postId', new.id, 'screen', 'CrashPad'),
      'stay-announcement:' || new.id || ':' || member
    );
  end loop;
  return new;
end;
$$;

revoke execute on function private.notify_crash_pad_post() from public, anon, authenticated;

drop trigger if exists notify_crash_pad_post on public.event_posts;
create trigger notify_crash_pad_post after insert on public.event_posts
  for each row execute function private.notify_crash_pad_post();

create or replace function private.drink2_notification_allowed(person uuid, kind text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select case
    when kind = 'direct-message' then coalesce((select p.push_enabled from public.notification_preferences p where p.user_id = person), true)
    when kind = 'price-drop' then coalesce((select p.push_enabled and p.price_drops from public.notification_preferences p where p.user_id = person), true)
    when kind = 'app-update' then coalesce((select p.push_enabled from public.notification_preferences p where p.user_id = person), true)
    when kind in ('stay-room', 'stay-announcement') then coalesce((select p.push_enabled and p.important_activity from public.notification_preferences p where p.user_id = person), true)
    else private.drink2_notification_allowed_before_market(person, kind)
  end;
$function$;

create or replace function private.enqueue_drink2_push(person uuid, kind text, title text, body text, data jsonb, dedupe text)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if kind='price-drop' then
    if person is null or not private.drink2_notification_allowed(person,kind) then return; end if;
    insert into private.drink2_push_jobs(recipient,token,kind,payload,dedupe_key)
    select person,t.expo_push_token,kind,jsonb_build_object('title',left(title,100),'body',left(coalesce(body,''),200),'data',coalesce(data,'{}'::jsonb)||jsonb_build_object('notificationKind',kind,'alertMode',w.alert_mode)),dedupe
    from public.device_push_tokens t join public.price_watches w on w.user_id=t.user_id
    where t.user_id=person and w.product_id::text=data->>'productId' and w.alerts
    on conflict(dedupe_key,token) do nothing;
    return;
  end if;
  if kind like 'outing-%' or exists(select 1 from public.events e where e.id::text=data->>'eventId' and e.event_type='outings') then return; end if;
  if person is null or kind not in ('new-order','drink-ready','event-invite','bartender-invite','event-ended','event-access','event-update','order-cancelled','nudge','stock-empty','limited-drink','bartender-round','outing-chat','outing-plan','outing-late','pace-warning','safe-ride','stay-room','stay-announcement') then return; end if;
  insert into public.activity_notifications(recipient,kind,title,body,data,dedupe_key)
  values(person,kind,left(title,100),left(coalesce(body,''),200),coalesce(data,'{}'::jsonb)||jsonb_build_object('notificationKind',kind),coalesce(dedupe,gen_random_uuid()::text))
  on conflict(recipient,dedupe_key) do nothing;
  if not private.drink2_notification_allowed(person,kind) then return; end if;
  insert into private.drink2_push_jobs as jobs(recipient,token,kind,payload,dedupe_key)
  select person,t.expo_push_token,kind,jsonb_build_object('title',left(title,100),'body',left(coalesce(body,''),200),'data',coalesce(data,'{}'::jsonb)||jsonb_build_object('notificationKind',kind))||case when kind='bartender-round' then jsonb_build_object('categoryId','bartender-round') else '{}'::jsonb end,dedupe
  from public.device_push_tokens t where t.user_id=person
  on conflict(dedupe_key,token) do update set status='pending',payload=excluded.payload,available_at=now(),updated_at=now()
  where jobs.kind='drink-ready' and jobs.status='skipped' and jobs.attempts=0;
end $function$;

notify pgrst, 'reload schema';
