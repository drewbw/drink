-- Home-screen widget: also return the viewer's own posting streak, so the widget
-- can show it in a small flame pill. 'streak' = { count, posted_today, until_ms },
-- where until_ms is the instant the streak breaks without a new post (local
-- midnight after the day following the last posting day), so the widget can
-- hide a lapsed streak on its own between refreshes. Same streak rule as the
-- moment_action 'summary' operation. Purely additive for older widget builds.
create or replace function public.moments_widget_state(widget_token text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare person uuid; token_id text; rows jsonb; tz text; local_day date; latest date; streak integer:=0;
begin
  if widget_token is null or length(widget_token)<>64 then return null; end if;
  token_id:=encode(extensions.digest(widget_token,'sha256'),'hex');
  select t.user_id into person from private.moment_widget_tokens t join auth.sessions s on s.id=t.session_id and s.user_id=t.user_id
  where t.token_hash=token_id and t.expires_at>now();
  if person is null then return null; end if;
  update private.moment_widget_tokens set expires_at=now()+interval '90 days'
  where token_hash=token_id and expires_at<now()+interval '80 days';
  select coalesce(jsonb_agg(q.item order by q.published_at desc,q.id desc),'[]') into rows from (
    select p.id,p.published_at,jsonb_build_object('id',p.id,'author',a.display_name,'author_id',a.id,'author_avatar',nullif(btrim(a.avatar_url),''),'kind',p.kind,'thumbnail_path',p.thumbnail_path,'expires_at',p.expires_at,'published_at',p.published_at) item
    from private.moment_posts p join public.profiles a on a.id=p.author_id
    left join private.moment_recipients r on r.post_id=p.id and r.user_id=person
    where p.author_id<>person and p.published_at is not null and p.deleted_at is null and p.expires_at>now() and p.thumbnail_path is not null
      and ((r.user_id is not null and r.delivered) or (p.audience='everyone' and private.moment_friend(person,p.author_id)))
      and private.moment_readable(p.id,person)
      and not private.moment_blocked(person,p.author_id)
      and not exists(select 1 from private.moment_relations x where x.owner_id=person and x.target_id=p.author_id and (x.hidden or x.muted or x.blocked))
    order by p.published_at desc,p.id desc limit 5
  ) q;
  tz:=coalesce((select m.timezone from private.moment_settings m where m.user_id=person),'Pacific/Auckland');
  if not exists(select 1 from pg_catalog.pg_timezone_names z where z.name=tz) then tz:='Pacific/Auckland'; end if;
  local_day:=(now() at time zone tz)::date;
  select max(d.day) into latest from private.moment_days d where d.user_id=person and d.day<=local_day;
  if latest>=local_day-1 then
    select count(*)::integer into streak from (select d.day,row_number() over(order by d.day desc)::integer as n from private.moment_days d where d.user_id=person and d.day<=latest) x where x.day=latest-(x.n-1);
  end if;
  return jsonb_build_object('post',rows->0,'posts',rows,'streak',jsonb_build_object('count',streak,'posted_today',coalesce(latest=local_day,false),
    'until_ms',case when streak>0 then floor(extract(epoch from ((latest+2)::timestamp at time zone tz))*1000)::bigint end));
end $$;
revoke all on function public.moments_widget_state(text) from public,anon,authenticated;
grant execute on function public.moments_widget_state(text) to service_role;
notify pgrst, 'reload schema';
