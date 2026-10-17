create or replace function private.merge_guest_activity()
returns trigger language plpgsql security definer set search_path='' as $function$
begin
  insert into public.activity_notifications as existing(recipient,kind,title,body,data,dedupe_key,created_at,read_at)
  select new.account_id,a.kind,a.title,a.body,a.data,a.dedupe_key,a.created_at,a.read_at from public.activity_notifications a where a.recipient=new.guest_id
  on conflict(recipient,dedupe_key) do update set read_at=coalesce(existing.read_at,excluded.read_at);
  delete from public.activity_notifications where recipient=new.guest_id;
  return new;
end $function$;
revoke all on function private.merge_guest_activity() from public,anon,authenticated;
create trigger merge_guest_activity after insert or update on private.guest_account_merges for each row execute function private.merge_guest_activity();

insert into public.activity_notifications as existing(recipient,kind,title,body,data,dedupe_key,created_at,read_at)
select distinct on (m.account_id,a.dedupe_key) m.account_id,a.kind,a.title,a.body,a.data,a.dedupe_key,a.created_at,a.read_at
from public.activity_notifications a join private.guest_account_merges m on m.guest_id=a.recipient
order by m.account_id,a.dedupe_key,a.read_at desc nulls last,a.created_at desc
on conflict(recipient,dedupe_key) do update set read_at=coalesce(existing.read_at,excluded.read_at);
delete from public.activity_notifications a using private.guest_account_merges m where a.recipient=m.guest_id;

update public.activity_notifications a set read_at=coalesce(a.read_at,now()) from public.drink_requests r
where r.id::text=a.data->>'requestId' and a.read_at is null and ((a.kind='new-order' and r.status<>'assigned') or (a.kind='drink-ready' and r.picked_up_at is not null));
delete from public.activity_notifications a using public.drink_requests r where a.kind='drink-ready' and r.id::text=a.data->>'requestId' and r.status<>'completed';
