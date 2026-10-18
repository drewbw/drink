-- Gmail delivery is driven by the user's connected Codex automation, not Resend.
alter table private.drink2_signup_email_state
  add column gmail_enabled boolean not null default false,
  add column gmail_last_checked_at timestamptz,
  add column gmail_last_success_at timestamptz;
alter table private.drink2_signup_email_jobs add column gmail_send_started_at timestamptz;
alter table private.drink2_signup_email_state
  add constraint drink2_signup_email_single_delivery check (not (enabled and gmail_enabled));

-- Keep the old provider worker dormant; signup capture remains transactional.
select cron.alter_job(job_id := jobid, active := false)
from cron.job where jobname = 'drink2-signup-email-delivery';

create function private.claim_signup_gmail_job() returns jsonb
language plpgsql set search_path = '' as $function$
declare config private.drink2_signup_email_state; job private.drink2_signup_email_jobs;
  lease uuid := gen_random_uuid();
begin
  select * into config from private.drink2_signup_email_state where singleton for update;
  if not config.gmail_enabled then return null; end if;
  if config.enabled then raise exception 'Another signup email sender is enabled'; end if;
  update private.drink2_signup_email_state set gmail_last_checked_at = now() where singleton;
  if config.worker_until > now() then return null; end if;
  delete from private.drink2_signup_email_jobs
    where status in ('sent','failed') and occurred_at < now() - interval '30 days';
  select * into job from private.drink2_signup_email_jobs
    where (status = 'pending' and available_at <= now())
       or (status = 'sending' and lease_until <= now())
    order by occurred_at,id limit 1 for update skip locked;
  if not found then return null; end if;
  update private.drink2_signup_email_jobs set status = 'sending', run_id = lease,
    lease_until = now() + interval '20 minutes', attempts = attempts + 1,
    first_attempt_at = coalesce(first_attempt_at,now())
    where id = job.id returning * into job;
  update private.drink2_signup_email_state set worker_lease = lease,
    worker_until = now() + interval '20 minutes' where singleton;
  return jsonb_build_object('id',job.id,'lease',lease,'to',config.mail_to,
    'kind',job.kind,'display_name',job.display_name,'email',job.email,'handle',job.handle,
    'total_users',job.total_users,'occurred_at',job.occurred_at,'attempts',job.attempts,
    'send_started_at',job.gmail_send_started_at,
    'reference','DRINK2SIGNUP' || replace(job.id::text,'-',''));
end $function$;

-- Commit this before calling Gmail. An interrupted send must be reconciled in Sent,
-- never blindly retried: Gmail has no per-message idempotency key in this connector.
create function private.begin_signup_gmail_send(job_id uuid, lease uuid) returns boolean
language plpgsql set search_path = '' as $function$
begin
  update private.drink2_signup_email_jobs set gmail_send_started_at = now()
    where id = job_id and run_id = lease and status = 'sending'
      and lease_until > now() and gmail_send_started_at is null
      and exists (select 1 from private.drink2_signup_email_state where singleton and gmail_enabled and not enabled);
  return found;
end $function$;

create function private.finish_signup_gmail_job(job_id uuid, lease uuid, message_id text) returns boolean
language plpgsql set search_path = '' as $function$
declare changed boolean;
begin
  if message_id is null or message_id !~ '^[0-9a-f]{8,64}$' then raise exception 'Invalid Gmail message ID'; end if;
  if exists(select 1 from private.drink2_signup_email_jobs
    where id = job_id and status = 'sent' and provider_id = 'gmail:' || message_id) then return true; end if;
  update private.drink2_signup_email_jobs set status = 'sent', provider_id = 'gmail:' || message_id,
    sent_at = now(), last_error = null, run_id = null, lease_until = null
    where id = job_id and run_id = lease and status = 'sending';
  changed := found;
  if changed then
    update private.drink2_signup_email_state set worker_lease = null, worker_until = null,
      gmail_last_success_at = now() where singleton and worker_lease = lease;
  end if;
  return changed;
end $function$;

create function private.defer_signup_gmail_job(job_id uuid, lease uuid, error_code text, terminal boolean default false) returns boolean
language plpgsql set search_path = '' as $function$
declare changed boolean;
begin
  update private.drink2_signup_email_jobs set status = case when terminal then 'failed' else 'pending' end,
    last_error = left(error_code,100), available_at = now() + interval '5 minutes',
    run_id = null, lease_until = null
    where id = job_id and run_id = lease and status = 'sending';
  changed := found;
  if changed then
    update private.drink2_signup_email_state set worker_lease = null, worker_until = null
      where singleton and worker_lease = lease;
  end if;
  return changed;
end $function$;

revoke all on function private.claim_signup_gmail_job(),
  private.begin_signup_gmail_send(uuid,uuid), private.finish_signup_gmail_job(uuid,uuid,text),
  private.defer_signup_gmail_job(uuid,uuid,text,boolean) from public,anon,authenticated,service_role;

-- No mail-provider credentials or verified sender domain are required for Gmail.
update private.drink2_signup_email_state set enabled = false, gmail_enabled = true where singleton;
