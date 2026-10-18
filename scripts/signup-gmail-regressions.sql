-- All fixtures and state changes roll back; this never sends email.
begin;
do $test$
declare baseline bigint; first_job uuid; second_job uuid; batch jsonb; lease uuid;
begin
  select registered_count into baseline from private.drink2_signup_email_state where singleton for update;
  update private.drink2_signup_email_state set enabled=false,gmail_enabled=true,worker_lease=null,worker_until=null where singleton;
  update private.drink2_signup_email_jobs set available_at=now()+interval '1 day',lease_until=now()+interval '1 day' where status in ('pending','sending');
  first_job:=private.queue_signup_test_email();
  second_job:=private.queue_signup_test_email();
  update private.drink2_signup_email_jobs set occurred_at=now()-interval '1 second' where id=first_job;
  batch:=private.claim_signup_gmail_job(); lease:=(batch->>'lease')::uuid;
  if batch->>'id'<>first_job::text or batch->>'to'<>'wycherleydrew@gmail.com' or (batch->>'total_users')::bigint<>baseline then raise exception 'Wrong Gmail job/count/recipient'; end if;
  if batch->>'reference'<>'DRINK2SIGNUP'||replace(first_job::text,'-','') then raise exception 'Unstable reference'; end if;
  if private.claim_signup_gmail_job() is not null then raise exception 'Active Gmail lease overlapped'; end if;
  if private.begin_signup_gmail_send(first_job,gen_random_uuid()) then raise exception 'Wrong send lease accepted'; end if;
  if not private.begin_signup_gmail_send(first_job,lease) then raise exception 'First send not recorded'; end if;
  if private.begin_signup_gmail_send(first_job,lease) then raise exception 'Repeated Gmail send permitted'; end if;
  if private.finish_signup_gmail_job(first_job,gen_random_uuid(),'abcdef0123456789') then raise exception 'Wrong acknowledgement lease accepted'; end if;
  if not private.defer_signup_gmail_job(first_job,lease,'gmail_delivery_uncertain') then raise exception 'Could not preserve uncertain send'; end if;
  if not exists(select 1 from private.drink2_signup_email_jobs where id=first_job and status='pending' and gmail_send_started_at is not null and available_at>=now()+interval '5 minutes') then raise exception 'Uncertain-send evidence lost'; end if;
  update private.drink2_signup_email_jobs set available_at=now() where id=first_job;
  batch:=private.claim_signup_gmail_job(); lease:=(batch->>'lease')::uuid;
  if batch->>'id'<>first_job::text or batch->>'send_started_at' is null then raise exception 'Uncertain send not recoverable'; end if;
  if private.begin_signup_gmail_send(first_job,lease) then raise exception 'Ambiguous delivery could duplicate'; end if;
  if not private.finish_signup_gmail_job(first_job,lease,'abcdef0123456789') then raise exception 'Reconciled send not acknowledged'; end if;
  if not private.finish_signup_gmail_job(first_job,lease,'abcdef0123456789') then raise exception 'Repeated acknowledgement not idempotent'; end if;
  if not exists(select 1 from private.drink2_signup_email_jobs where id=first_job and status='sent' and provider_id='gmail:abcdef0123456789' and sent_at is not null) then raise exception 'Gmail receipt missing'; end if;
  batch:=private.claim_signup_gmail_job(); lease:=(batch->>'lease')::uuid;
  if batch->>'id'<>second_job::text then raise exception 'Sent job claimed again'; end if;
  update private.drink2_signup_email_state set worker_until=now()-interval '1 second' where singleton;
  update private.drink2_signup_email_jobs set lease_until=now()-interval '1 second' where id=second_job;
  batch:=private.claim_signup_gmail_job();
  if batch->>'id'<>second_job::text or batch->>'lease'=lease::text or batch->>'send_started_at' is not null then raise exception 'Expired lease recovery failed'; end if;
  lease:=(batch->>'lease')::uuid;
  if not private.defer_signup_gmail_job(second_job,lease,'gmail_not_connected',true) then raise exception 'Could not retain failure'; end if;
  if private.claim_signup_gmail_job() is not null then raise exception 'Failed job reclaimed'; end if;
  if (select registered_count from private.drink2_signup_email_state)<>baseline then raise exception 'Gmail tests changed account count'; end if;
  begin
    update private.drink2_signup_email_state set enabled=true where singleton;
    raise exception 'Two delivery methods enabled';
  exception when check_violation then null; end;
  update private.drink2_signup_email_state set gmail_enabled=false where singleton;
  perform private.queue_signup_test_email();
  if private.claim_signup_gmail_job() is not null then raise exception 'Disabled Gmail claimed a job'; end if;
  if has_function_privilege('anon','private.claim_signup_gmail_job()','execute') or has_function_privilege('authenticated','private.begin_signup_gmail_send(uuid,uuid)','execute') or has_function_privilege('service_role','private.finish_signup_gmail_job(uuid,uuid,text)','execute') then raise exception 'Gmail controls exposed to application roles'; end if;
end $test$;
rollback;
select 'SIGNUP_GMAIL_REGRESSIONS_OK' as result;
