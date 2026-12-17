-- Cops & Robbers: each side sees its own on the map.
--  * Cops hunt as a team: each cop is sent where the other cops are now.
--  * Free robbers are sent where the other free robbers are now, when the host leaves "Robbers see each other" on
--    (the default).
--  * Nobody is sent the other side this way: that still only comes through the pings.
-- Patches the live functions in place; every replace is checked.
alter table private.chase_rooms add column robber_mates boolean not null default true;

do $$
declare def text;before text;
begin
 def:=pg_get_functiondef('private.chase_action(uuid,text,jsonb)'::regprocedure);
 before:=def;def:=replace(def,$f$cop_ping_every,zone,boundary,players)$f$,$f$cop_ping_every,zone,robber_mates,boundary,players)$f$);
 if def=before then raise exception 'chase_action: create columns not found';end if;
 before:=def;def:=replace(def,$f$coalesce((payload->>'zone')::boolean,true),private.chase_boundary(payload->'boundary'),$f$,$f$coalesce((payload->>'zone')::boolean,true),coalesce((payload->>'robber_mates')::boolean,true),private.chase_boundary(payload->'boundary'),$f$);
 if def=before then raise exception 'chase_action: create values not found';end if;
 before:=def;def:=replace(def,$f$r.zone:=coalesce((payload->>'zone')::boolean,r.zone);$f$,$f$r.zone:=coalesce((payload->>'zone')::boolean,r.zone);r.robber_mates:=coalesce((payload->>'robber_mates')::boolean,r.robber_mates);$f$);
 if def=before then raise exception 'chase_action: settings not found';end if;
 before:=def;def:=replace(def,$f$zone=r.zone,zone_path=r.zone_path,$f$,$f$zone=r.zone,robber_mates=r.robber_mates,zone_path=r.zone_path,$f$);
 if def=before then raise exception 'chase_action: update not found';end if;
 execute def;

 def:=pg_get_functiondef('private.chase_view(private.chase_rooms)'::regprocedure);
 before:=def;def:=replace(def,$f$cop_fixes jsonb:='[]';$f$,$f$cop_fixes jsonb:='[]';mates jsonb:='[]';$f$);
 if def=before then raise exception 'chase_view: declarations not found';end if;
 before:=def;def:=replace(def,$f$ if r.phase='live' and my_role in ('robber','cop') then select reported_at$f$,$f$ -- Your own side, as they are now: the other cops for a cop, the other free robbers for a robber when the host allows it.
 if r.phase='live' and (my_role='cop' or (my_role='robber' and r.robber_mates)) then
   select coalesce(jsonb_agg(jsonb_build_object('id',p->>'id','lat',x.lat,'lng',x.lng,'accuracy',x.accuracy,'seen_at',x.reported_at)),'[]')
   into mates from jsonb_array_elements(r.players) p join private.chase_positions x on x.event_id=r.event_id and x.user_id::text=p->>'id'
   where p->>'id'<>me and case when my_role='cop' then p->>'role'='cop' or (r.recruit and p->>'caught_at' is not null) else p->>'role'='robber' and p->>'caught_at' is null end;
 end if;
 if r.phase='live' and my_role in ('robber','cop') then select reported_at$f$);
 if def=before then raise exception 'chase_view: own-fix line not found';end if;
 before:=def;def:=replace(def,$f$'cop_fixes',cop_fixes,$f$,$f$'cop_fixes',cop_fixes,'mates',mates,'robber_mates',r.robber_mates,$f$);
 if def=before then raise exception 'chase_view: result not found';end if;
 execute def;
end $$;
