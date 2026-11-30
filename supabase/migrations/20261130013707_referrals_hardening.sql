-- Referral program hardening: safe under double taps, retries, two devices and floods.
--  * The same account redeeming twice at once (or retrying after a lost response) gets the same success, never a
--    raw duplicate-key error; a code is only ever credited once.
--  * Two people redeeming each other's codes at the same moment can't both succeed.
--  * A notification problem can never undo a referral.
--  * One code can credit at most 20 new friends a day; extra redemptions are told to retry later (the app keeps
--    the code and tries again), so a viral share still lands, just spread out, and a sign-up script can't farm weeks.
--  * Every refusal carries a stable hint so the app knows whether to drop the code or keep it for a retry.

create or replace function public.redeem_referral(referral_code text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  account auth.users%rowtype;
  clean text := upper(regexp_replace(coalesce(referral_code, ''), '[^A-Za-z0-9]', '', 'g'));
  owner uuid;
  owner_name text;
  existing uuid;
  total integer;
  granted integer := 0;
  my_name text;
begin
  if me is null then raise exception 'Sign in required' using errcode = '42501', hint = 'sign_in'; end if;
  select * into account from auth.users where id = me;
  if not found then raise exception 'Sign in required' using errcode = '42501', hint = 'sign_in'; end if;
  if account.is_anonymous then raise exception 'Create an account first.' using errcode = '42501', hint = 'account_required'; end if;
  if clean !~ '^[A-HJ-NP-Z2-9]{6}$' then raise exception 'That code doesn''t look right.' using hint = 'invalid_code'; end if;
  select profile_id into owner from public.referral_codes where code = clean;
  if owner is null then raise exception 'We couldn''t find that code.' using hint = 'invalid_code'; end if;
  if owner = me then raise exception 'That''s your own code.' using hint = 'own_code'; end if;

  -- One redemption at a time per account, and per pair (so A->B and B->A can't pass the circular check together).
  perform pg_advisory_xact_lock(hashtextextended('referral-me:' || me::text, 0));
  perform pg_advisory_xact_lock(hashtextextended('referral-pair:' || least(me, owner)::text || greatest(me, owner)::text, 0));

  select referrer_id into existing from public.referrals where referred_id = me;
  if existing is not null then
    -- A retry of a redemption that already worked (e.g. the response was lost): same answer as the first time.
    if existing = owner then
      select coalesce(nullif(display_name, ''), handle) into owner_name from public.profiles where id = owner;
      return jsonb_build_object('ok', true, 'already', true, 'referrer', split_part(coalesce(owner_name, 'your friend'), ' ', 1));
    end if;
    raise exception 'You''ve already used a referral code.' using hint = 'already_referred';
  end if;
  if account.created_at < now() - interval '14 days' then raise exception 'Referral codes are for new accounts.' using hint = 'too_late'; end if;
  if exists (select 1 from public.referrals where referred_id = owner and referrer_id = me) then raise exception 'You invited this person.' using hint = 'circular'; end if;
  if (select count(*) from public.referrals where referrer_id = owner and created_at > now() - interval '24 hours') >= 20 then
    raise exception 'Lots of people are joining with this code right now. We''ll add you shortly.' using hint = 'referrer_busy';
  end if;

  begin
    insert into public.referrals(referred_id, referrer_id, code) values (me, owner, clean);
  exception when unique_violation then
    raise exception 'You''ve already used a referral code.' using hint = 'already_referred';
  end;

  granted := private.settle_referral_rewards(owner);
  select count(*) into total from public.referrals where referrer_id = owner;
  select coalesce(nullif(display_name, ''), handle, 'A friend') into my_name from public.profiles where id = me;
  select coalesce(nullif(display_name, ''), handle) into owner_name from public.profiles where id = owner;

  -- Notifications are a courtesy: if queuing one fails, the referral and any reward still stand.
  begin
    if granted > 0 then
      perform private.referral_push(owner, 'You earned 7 days of Platinum', split_part(coalesce(my_name, 'A friend'), ' ', 1) || ' joined with your code. Enjoy Platinum on us.', 'referral-reward:' || owner || ':' || total);
    else
      perform private.referral_push(owner, split_part(coalesce(my_name, 'A friend'), ' ', 1) || ' joined with your code', (5 - total % 5) || ' more for 7 days of Platinum.', 'referral-join:' || owner || ':' || me);
    end if;
  exception when others then
    null;
  end;
  return jsonb_build_object('ok', true, 'referrer', split_part(coalesce(owner_name, 'your friend'), ' ', 1));
end $$;

revoke all on function public.redeem_referral(text) from public, anon;
grant execute on function public.redeem_referral(text) to authenticated;
