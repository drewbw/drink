-- Home-screen widget: align its visibility with the in-app Moments feed.
-- The previous filter required the viewer's own moment_settings row AND the
-- author to be inside the viewer's own *posting* audience, so anyone who had
-- never posted (or posted to a different circle) never saw a moment. It also
-- ignored the recipient "delivered" flag and friends' public posts.
-- Now: delivered moments sent to the viewer, plus friends' "everyone" moments,
-- newest first, never the viewer's own, never expired/deleted/blocked/hidden/muted.
-- Returns up to 5 posts so the widget can fall back to the next valid moment
-- natively when the newest one expires. 'post' stays for installed builds.
-- Each successful use also extends the widget token (still bound to the live
-- auth session) so the widget keeps working for people who rarely open the app.
create or replace function public.moments_widget_state(widget_token text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare person uuid; token_id text; rows jsonb;
begin
  if widget_token is null or length(widget_token)<>64 then return null; end if;
  token_id:=encode(extensions.digest(widget_token,'sha256'),'hex');
  select t.user_id into person from private.moment_widget_tokens t join auth.sessions s on s.id=t.session_id and s.user_id=t.user_id
  where t.token_hash=token_id and t.expires_at>now();
  if person is null then return null; end if;
  update private.moment_widget_tokens set expires_at=now()+interval '90 days'
  where token_hash=token_id and expires_at<now()+interval '80 days';
  select coalesce(jsonb_agg(q.item order by q.published_at desc,q.id desc),'[]') into rows from (
    select p.id,p.published_at,jsonb_build_object('id',p.id,'author',a.display_name,'kind',p.kind,'thumbnail_path',p.thumbnail_path,'expires_at',p.expires_at,'published_at',p.published_at) item
    from private.moment_posts p join public.profiles a on a.id=p.author_id
    left join private.moment_recipients r on r.post_id=p.id and r.user_id=person
    where p.author_id<>person and p.published_at is not null and p.deleted_at is null and p.expires_at>now() and p.thumbnail_path is not null
      and ((r.user_id is not null and r.delivered) or (p.audience='everyone' and private.moment_friend(person,p.author_id)))
      and private.moment_readable(p.id,person)
      and not private.moment_blocked(person,p.author_id)
      and not exists(select 1 from private.moment_relations x where x.owner_id=person and x.target_id=p.author_id and (x.hidden or x.muted or x.blocked))
    order by p.published_at desc,p.id desc limit 5
  ) q;
  return jsonb_build_object('post',rows->0,'posts',rows);
end $$;
revoke all on function public.moments_widget_state(text) from public,anon,authenticated;
grant execute on function public.moments_widget_state(text) to service_role;
