-- Moment reactions already notify the author (moments_api 'react' -> private.moment_notify),
-- coalesced by moment_recipients.last_notified_at (at most one push per reactor per post every
-- 5 minutes, so quickly changing a reaction does not spam) plus a 5-minute dedupe bucket, and
-- gated by notification_preferences.push_enabled/moment_reactions.
--
-- This migration:
--   1. Gives reaction pushes a direct title ("Sam reacted <emoji> to your moment") and uses the
--      moment caption (or a short prompt) as the body. Moment posts are unchanged.
--   2. Sends reaction pushes with sound 'clink.wav' on the Android channel 'moment-reaction-v1'.
--      Builds without that channel fall back to expo-notifications' default channel (high
--      importance, default sound); iOS builds without clink.wav play the default sound.

create or replace function private.moment_notify(person uuid, kind text, post uuid, actor uuid, body text, dedupe text)
 returns void
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare enabled boolean; payload jsonb; heading text; detail text;
begin
  if private.moment_blocked(person,actor) or exists(select 1 from private.moment_relations where owner_id=person and target_id=actor and (muted or hidden)) then return; end if;
  enabled:=coalesce((select push_enabled and case when kind='moment-post' then moment_posts else moment_reactions end from public.notification_preferences where user_id=person),true);
  payload:=jsonb_build_object('screen','Moments','postId',post,'actorId',actor,'notificationKind',kind);
  if kind='moment-reaction' then
    heading:=left(rtrim(body,'.'),100);
    detail:=coalesce((select nullif(btrim(caption),'') from private.moment_posts where id=post),'Tap to see your moment.');
  else
    heading:='Moments';
    detail:=body;
  end if;
  insert into public.activity_notifications(recipient,kind,title,body,data,dedupe_key) values(person,kind,heading,left(detail,200),payload,dedupe) on conflict(recipient,dedupe_key) do nothing;
  if not enabled then return; end if;
  insert into private.drink2_push_jobs(recipient,token,kind,payload,dedupe_key)
  select person,t.expo_push_token,kind,jsonb_build_object('title',heading,'body',left(detail,200),'data',payload),dedupe from public.device_push_tokens t where t.user_id=person
  on conflict(dedupe_key,token) do nothing;
end $function$;
revoke all on function private.moment_notify(uuid,text,uuid,uuid,text,text) from public,anon,authenticated;

-- Patch only the sound/channel selection of the live dispatcher, preserving everything else.
do $$ declare src text; begin
  select pg_get_functiondef('private.dispatch_drink2_push()'::regprocedure) into src;
  if position('moment-reaction-v1' in src)=0 then
    if position('then case when j.kind = ''direct-message'' then ''bird.wav'' else ''bell.wav'' end' in src)=0
      or position('when j.kind = ''direct-message'' then case when j.audible then ''drink-chat-bird-v1'' else ''drink-silent-v1'' end' in src)=0 then
      raise exception 'Push dispatcher sound/channel marker changed';
    end if;
    src:=replace(src,
      'then case when j.kind = ''direct-message'' then ''bird.wav'' else ''bell.wav'' end',
      'then case when j.kind = ''direct-message'' then ''bird.wav'' when j.kind = ''moment-reaction'' then ''clink.wav'' else ''bell.wav'' end');
    src:=replace(src,
      'when j.kind = ''direct-message'' then case when j.audible then ''drink-chat-bird-v1'' else ''drink-silent-v1'' end',
      'when j.kind = ''direct-message'' then case when j.audible then ''drink-chat-bird-v1'' else ''drink-silent-v1'' end
        when j.kind = ''moment-reaction'' then case when j.audible then ''moment-reaction-v1'' else ''drink-silent-v1'' end');
    execute src;
  end if;
end $$;
revoke all on function private.dispatch_drink2_push() from public, anon, authenticated;

notify pgrst, 'reload schema';
