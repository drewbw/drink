-- Owner signup alerts. Delivery starts disabled until a real sender passes its test.
create table private.drink2_signup_email_state (
  singleton boolean primary key default true check (singleton),
  enabled boolean not null default false,
  registered_count bigint not null check (registered_count >= 0),
  mail_from text,
  mail_to text not null default 'wycherleydrew@gmail.com' check (mail_to = 'wycherleydrew@gmail.com'),
  token_secret_id uuid not null,
  token_hash bytea not null,
  worker_lease uuid,
  worker_until timestamptz,
  last_request_id bigint,
  last_dispatch_at timestamptz
);
create table private.drink2_signup_email_seen (user_id uuid primary key);
create table private.drink2_signup_email_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid unique references auth.users(id) on delete cascade,
  kind text not null default 'signup' check (kind in ('signup','test')),
  display_name text not null,
  email text,
  handle text,
  total_users bigint not null check (total_users >= 0),
  occurred_at timestamptz not null default now(),
  status text not null default 'pending' check (status in ('pending','sending','sent','failed')),
  attempts integer not null default 0 check (attempts >= 0),
  available_at timestamptz not null default now(),
  first_attempt_at timestamptz,
  run_id uuid,
  lease_until timestamptz,
  payload jsonb,
  provider_id text,
  sent_at timestamptz,
  last_error text,
  check ((kind = 'signup' and user_id is not null) or (kind = 'test' and user_id is null))
);
create index drink2_signup_email_pending on private.drink2_signup_email_jobs(available_at,occurred_at) where status in ('pending','sending');
alter table private.drink2_signup_email_state enable row level security;
alter table private.drink2_signup_email_seen enable row level security;
alter table private.drink2_signup_email_jobs enable row level security;
revoke all on private.drink2_signup_email_state, private.drink2_signup_email_seen, private.drink2_signup_email_jobs from public,anon,authenticated,service_role;

-- Serialize baseline installation against concurrent registrations and deletions.
lock table auth.users in share row exclusive mode;
do $bootstrap$
declare token text := encode(extensions.gen_random_bytes(32),'hex'); secret_id uuid;
begin
  secret_id := vault.create_secret(token,'drink2_signup_worker_token','Internal signup mail worker authentication');
  insert into private.drink2_signup_email_state(registered_count,token_secret_id,token_hash)
  select count(*),secret_id,extensions.digest(token,'sha256') from auth.users where is_anonymous is not true and deleted_at is null;
  insert into private.drink2_signup_email_seen select id from auth.users where is_anonymous is not true;
end $bootstrap$;

create function private.dispatch_signup_email_worker(action text default 'drain', test_job uuid default null)
returns bigint language plpgsql security definer set search_path = '' as $function$
declare config private.drink2_signup_email_state; token text; request_id bigint;
begin
  select * into config from private.drink2_signup_email_state where singleton;
  if action not in ('health','drain','test') then raise exception 'Invalid mail worker action'; end if;
  if action = 'drain' and (not config.enabled or not exists(select 1 from private.drink2_signup_email_jobs where status in ('pending','sending') and available_at <= now())) then return null; end if;
  if action = 'drain' and (config.worker_until>now() or config.last_dispatch_at>clock_timestamp()-interval '2 seconds') then return null; end if;
  select decrypted_secret into token from vault.decrypted_secrets where id=config.token_secret_id;
  request_id := net.http_post(
    url := 'https://aanlrvuwtmunkbmejoeg.supabase.co/functions/v1/drink2-signup-email',
    headers := jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||token),
    body := jsonb_build_object('action',action,'job_id',test_job), timeout_milliseconds := 120000);
  update private.drink2_signup_email_state set last_request_id=request_id,last_dispatch_at=now() where singleton;
  return request_id;
end $function$;
revoke all on function private.dispatch_signup_email_worker(text,uuid) from public,anon,authenticated,service_role;

create function private.capture_signup_email()
returns trigger language plpgsql security definer set search_path = '' as $function$
declare old_member boolean := false; new_member boolean := false; total bigint; newly_seen uuid;
begin
  if TG_OP <> 'INSERT' then old_member := old.is_anonymous is not true and old.deleted_at is null; end if;
  if TG_OP <> 'DELETE' then new_member := new.is_anonymous is not true and new.deleted_at is null; end if;
  if old_member = new_member then return null; end if;
  update private.drink2_signup_email_state set registered_count=registered_count+case when new_member then 1 else -1 end where singleton returning registered_count into total;
  if new_member then
    insert into private.drink2_signup_email_seen(user_id) values(new.id) on conflict do nothing returning user_id into newly_seen;
    if newly_seen is not null then
      insert into private.drink2_signup_email_jobs(user_id,display_name,email,handle,total_users)
      values(new.id,left(coalesce(nullif(btrim(new.raw_user_meta_data->>'display_name'),''),nullif(btrim(new.raw_user_meta_data->>'full_name'),''),nullif(btrim(new.raw_user_meta_data->>'name'),''),nullif(split_part(new.email,'@',1),''),'New user'),120),left(new.email,320),left(new.raw_user_meta_data->>'handle',80),total);
      -- A network/dispatch outage cannot prevent account creation. The durable job remains.
      begin perform private.dispatch_signup_email_worker(); exception when others then raise warning 'Signup alert wakeup failed; queued for retry'; end;
    end if;
  end if;
  return null;
end $function$;
revoke all on function private.capture_signup_email() from public,anon,authenticated,service_role;
create trigger zz_drink2_signup_email after insert or update or delete on auth.users for each row execute function private.capture_signup_email();

-- These RPCs are service-only. The worker additionally authenticates its private callback token.
create function private.require_signup_email_service() returns void language plpgsql set search_path='' as $function$
begin if coalesce(auth.jwt()->>'role','') <> 'service_role' then raise insufficient_privilege using message='Service access required'; end if; end $function$;
revoke all on function private.require_signup_email_service() from public,anon,authenticated,service_role;

create function public.drink2_signup_email_auth(worker_token text) returns jsonb
language plpgsql security definer set search_path='' as $function$
declare config private.drink2_signup_email_state;
begin
  perform private.require_signup_email_service();
  select * into config from private.drink2_signup_email_state where singleton;
  if worker_token is null or length(worker_token) <> 64 or extensions.digest(worker_token,'sha256') <> config.token_hash then return null; end if;
  return jsonb_build_object('enabled',config.enabled,'from',config.mail_from,'to',config.mail_to,'total_users',config.registered_count);
end $function$;

create function public.drink2_signup_email_claim(only_test uuid default null) returns jsonb
language plpgsql security definer set search_path='' as $function$
declare config private.drink2_signup_email_state; run uuid := gen_random_uuid(); jobs jsonb;
begin
  perform private.require_signup_email_service();
  select * into config from private.drink2_signup_email_state where singleton for update;
  if (not config.enabled and only_test is null) or config.mail_from is null or config.worker_until > now() then return null; end if;
  if only_test is not null and not exists(select 1 from private.drink2_signup_email_jobs where id=only_test and kind='test') then return null; end if;
  update private.drink2_signup_email_jobs set status='pending',run_id=null,lease_until=null where status='sending' and lease_until<now();
  -- Resend keys last 24h; stop automatic retries at 20h, leaving a safety margin.
  update private.drink2_signup_email_jobs set status='failed',last_error='idempotency_window_expired' where status='pending' and first_attempt_at < now()-interval '20 hours';
  with selected as (
    select id from private.drink2_signup_email_jobs where status='pending' and available_at<=now()
      and (only_test is null or id=only_test) order by occurred_at,id limit 10 for update skip locked
  ), claimed as (
    update private.drink2_signup_email_jobs j set status='sending',attempts=attempts+1,first_attempt_at=coalesce(first_attempt_at,now()),run_id=run,lease_until=now()+interval '3 minutes'
    from selected s where s.id=j.id returning j.*
  ) select jsonb_agg(to_jsonb(claimed) order by occurred_at,id) into jobs from claimed;
  if jobs is null then return null; end if;
  update private.drink2_signup_email_state set worker_lease=run,worker_until=now()+interval '3 minutes' where singleton;
  return jsonb_build_object('run_id',run,'jobs',jobs,'from',config.mail_from,'to',config.mail_to);
end $function$;

create function public.drink2_signup_email_payload(job_id uuid, lease uuid, email_payload jsonb) returns jsonb
language plpgsql security definer set search_path='' as $function$
declare result jsonb;
begin
  perform private.require_signup_email_service();
  if email_payload->'to' is distinct from '["wycherleydrew@gmail.com"]'::jsonb or jsonb_typeof(email_payload->'subject') is distinct from 'string' or jsonb_typeof(email_payload->'text') is distinct from 'string' then raise exception 'Invalid signup email payload'; end if;
  update private.drink2_signup_email_jobs set payload=coalesce(payload,email_payload)
  where id=job_id and run_id=lease and status='sending' returning payload into result;
  if result is null then raise exception 'Mail lease expired'; end if;
  return result;
end $function$;

create function public.drink2_signup_email_finish(job_id uuid, lease uuid, message_id text default null, error_code text default null, retryable boolean default true, retry_after integer default 0) returns boolean
language plpgsql security definer set search_path='' as $function$
begin
  perform private.require_signup_email_service();
  update private.drink2_signup_email_jobs set
    status=case when message_id is not null then 'sent' when not retryable or first_attempt_at<now()-interval '20 hours' then 'failed' else 'pending' end,
    provider_id=message_id,sent_at=case when message_id is not null then now() else null end,
    last_error=left(error_code,100),run_id=null,lease_until=null,
    available_at=now()+make_interval(secs=>greatest(least(greatest(retry_after,0),3600),least(3600,(30*power(2,least(attempts-1,7)))::integer)))
  where id=job_id and run_id=lease and status='sending';
  return found;
end $function$;

create function public.drink2_signup_email_release(lease uuid) returns void
language plpgsql security definer set search_path='' as $function$
begin
  perform private.require_signup_email_service();
  -- Return unattempted claimed jobs after an interrupted batch, preserving their payload/key.
  update private.drink2_signup_email_jobs set status='pending',run_id=null,lease_until=null where run_id=lease and status='sending';
  update private.drink2_signup_email_state set worker_lease=null,worker_until=null where singleton and worker_lease=lease;
  delete from private.drink2_signup_email_jobs where status in ('sent','failed') and occurred_at<now()-interval '30 days';
  begin perform private.dispatch_signup_email_worker(); exception when others then raise warning 'Signup mail retry wakeup failed'; end;
end $function$;

create function private.queue_signup_test_email() returns uuid language plpgsql security definer set search_path='' as $function$
declare job uuid;
begin
  insert into private.drink2_signup_email_jobs(kind,display_name,email,handle,total_users)
  select 'test','DRINK2 Test User','test@example.invalid','test_signup',registered_count from private.drink2_signup_email_state
  returning id into job;
  return job;
end $function$;
revoke all on function private.queue_signup_test_email() from public,anon,authenticated,service_role;

revoke all on function public.drink2_signup_email_auth(text),public.drink2_signup_email_claim(uuid),public.drink2_signup_email_payload(uuid,uuid,jsonb),public.drink2_signup_email_finish(uuid,uuid,text,text,boolean,integer),public.drink2_signup_email_release(uuid) from public,anon,authenticated;
grant execute on function public.drink2_signup_email_auth(text),public.drink2_signup_email_claim(uuid),public.drink2_signup_email_payload(uuid,uuid,jsonb),public.drink2_signup_email_finish(uuid,uuid,text,text,boolean,integer),public.drink2_signup_email_release(uuid) to service_role;

select cron.schedule('drink2-signup-email-delivery','* * * * *',$cron$select private.dispatch_signup_email_worker();$cron$);
notify pgrst,'reload schema';
