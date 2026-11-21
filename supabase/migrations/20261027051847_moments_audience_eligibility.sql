-- Do not offer people who have blocked future sharing in the audience picker.
do $$ declare src text; marker text:='jsonb_build_object(''relations'','; begin
  select pg_get_functiondef('private.moments_api(text,jsonb)'::regprocedure) into src;
  if position(marker in src)=0 then raise exception 'Moments settings projection marker changed'; end if;
  execute replace(src,marker,$replacement$jsonb_build_object('eligible_friends',coalesce((select jsonb_agg(case when f.user_one=actor then f.user_two else f.user_one end) from public.friendships f where f.status='accepted' and (f.user_one=actor or f.user_two=actor) and not private.moment_blocked(actor,case when f.user_one=actor then f.user_two else f.user_one end)),'[]'::jsonb),'relations',$replacement$);
end $$;
