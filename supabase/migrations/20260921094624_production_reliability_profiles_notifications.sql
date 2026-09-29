-- Public profile presentation for every signed-in person, including named event guests.
drop policy if exists "People can read profiles visible to them" on public.profiles;
create policy "Signed-in people can view all profiles" on public.profiles for select to authenticated using (true);
update public.profiles set profile_visibility = 'everyone' where profile_visibility <> 'everyone';

create or replace function public.search_profiles(search_term text)
returns table(profile_id uuid, display_name text, handle text, avatar_url text, friendship_id uuid, friendship_status text, requested_by uuid)
language sql stable security invoker set search_path = '' as $$
  with input as (select lower(trim(leading '@' from trim(coalesce(search_term, '')))) as needle)
  select p.id,p.display_name,p.handle,p.avatar_url,f.id,f.status,f.requested_by
  from public.profiles p cross join input
  left join public.friendships f on f.user_one=least(p.id,(select auth.uid())) and f.user_two=greatest(p.id,(select auth.uid()))
  where (select auth.uid()) is not null and p.id<>(select auth.uid())
    and p.handle !~ '^member_[0-9a-f]{8,13}$'
    and (input.needle='' or strpos(lower(p.display_name),input.needle)>0 or strpos(lower(p.handle),input.needle)>0)
  order by case when lower(p.handle)=input.needle then 0 when starts_with(lower(p.handle),input.needle) then 1 else 2 end,p.display_name,p.handle
  limit 40;
$$;
revoke all on function public.search_profiles(text) from public,anon;
grant execute on function public.search_profiles(text) to authenticated;

-- Only aggregate profile counters are public. Event access, join codes, and photos stay protected.
create or replace function private.get_public_profile_stats(target_profile_id uuid)
returns table(events bigint,completed bigint,friends bigint)
language sql stable security definer set search_path='' as $$
  select
    (select count(*) from public.events e where e.owner_id=target_profile_id and e.status<>'cancelled'),
    (select count(*) from public.events e where e.owner_id=target_profile_id and e.status='completed'),
    (select count(*) from public.friendships f where target_profile_id in (f.user_one,f.user_two) and f.status='accepted')
  where (select auth.uid()) is not null and exists(select 1 from public.profiles where id=target_profile_id);
$$;
revoke all on function private.get_public_profile_stats(uuid) from public,anon;
grant execute on function private.get_public_profile_stats(uuid) to authenticated;
create or replace function public.get_public_profile_stats(target_profile_id uuid)
returns table(events bigint,completed bigint,friends bigint)
language sql stable security invoker set search_path='' as $$ select * from private.get_public_profile_stats(target_profile_id); $$;
revoke all on function public.get_public_profile_stats(uuid) from public,anon;
grant execute on function public.get_public_profile_stats(uuid) to authenticated;

create table public.notification_preferences (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  push_enabled boolean not null default true,
  new_orders boolean not null default true,
  drink_ready boolean not null default true,
  order_nudges boolean not null default true,
  friend_requests boolean not null default true,
  bartender_invites boolean not null default true,
  notification_sound boolean not null default true,
  sound_effects boolean not null default true,
  updated_at timestamptz not null default now()
);
alter table public.notification_preferences enable row level security;
grant select,insert,update,delete on public.notification_preferences to authenticated;
grant all on public.notification_preferences to service_role;
create policy "Read own notification preferences" on public.notification_preferences for select to authenticated using(user_id=(select auth.uid()));
create policy "Create own notification preferences" on public.notification_preferences for insert to authenticated with check(user_id=(select auth.uid()));
create policy "Update own notification preferences" on public.notification_preferences for update to authenticated using(user_id=(select auth.uid())) with check(user_id=(select auth.uid()));
create policy "Delete own notification preferences" on public.notification_preferences for delete to authenticated using(user_id=(select auth.uid()));

-- Preserve the existing friend-alert opt-out when adding push controls.
insert into public.notification_preferences(user_id,friend_requests) select id,friend_request_alerts from public.profiles;
