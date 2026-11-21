alter table private.moment_widget_tokens add column session_id uuid references auth.sessions(id) on delete cascade;
create index moment_widget_tokens_session_idx on private.moment_widget_tokens(session_id);
do $$ declare src text; marker text:='insert into private.moment_widget_tokens(token_hash,user_id,device_id)'; begin
  select pg_get_functiondef('private.moments_api(text,jsonb)'::regprocedure) into src;
  if position(marker in src)=0 then raise exception 'Widget token issuance marker changed'; end if;
  src:=replace(src,marker,'insert into private.moment_widget_tokens(token_hash,user_id,device_id,session_id)');
  src:=replace(src,$old$values(encode(extensions.digest(token,'sha256'),'hex'),actor,target)$old$,$new$values(encode(extensions.digest(token,'sha256'),'hex'),actor,target,(auth.jwt()->>'session_id')::uuid)$new$);
  src:=replace(src,'set token_hash=excluded.token_hash,expires_at=now()+interval ''90 days''','set token_hash=excluded.token_hash,expires_at=now()+interval ''90 days'',session_id=excluded.session_id');
  execute src;
end $$;
create or replace function public.moments_widget_state(widget_token text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare person uuid; result jsonb;
begin
  if length(widget_token)<>64 then return null; end if;
  select t.user_id into person from private.moment_widget_tokens t join auth.sessions s on s.id=t.session_id and s.user_id=t.user_id
  where t.token_hash=encode(extensions.digest(widget_token,'sha256'),'hex') and t.expires_at>now();
  if person is null then return null; end if;
  select jsonb_build_object('id',p.id,'author',a.display_name,'kind',p.kind,'thumbnail_path',p.thumbnail_path,'expires_at',p.expires_at)
  into result from private.moment_posts p join private.moment_recipients r on r.post_id=p.id and r.user_id=person join private.moment_settings s on s.user_id=person join public.profiles a on a.id=p.author_id
  where p.published_at is not null and p.deleted_at is null and p.expires_at>now() and p.author_id=any(s.audience)
    and not private.moment_blocked(person,p.author_id) and not exists(select 1 from private.moment_relations x where x.owner_id=person and x.target_id=p.author_id and (hidden or muted))
  order by p.published_at desc,p.id desc limit 1;
  return jsonb_build_object('post',result);
end $$;
