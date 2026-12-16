-- Cops & Robbers: the host can let the robbers see where the cops are, on its own timer.
--  * cop_pings turns it on; cop_ping_every is how often each cop's position is revealed to the free robbers.
--  * A cop's row keeps its "position at the last ping" on the cops' timer, a robber's on the robbers' timer.
--  * With the setting off, a cop's position is still never sent to anyone.
alter table private.chase_rooms add column cop_pings boolean not null default false,
 add column cop_ping_every integer not null default 300 check(cop_ping_every in (60,120,300,600));

do $$
declare def text;before text;
begin
 def:=pg_get_functiondef('private.chase_action(uuid,text,jsonb)'::regprocedure);
 before:=def;def:=replace(def,$f$k:=case when clock_timestamp()>=r.hunt_at then floor(extract(epoch from clock_timestamp()-r.hunt_at)/r.ping_every)::int else -1 end;$f$,$f$k:=case when clock_timestamp()>=r.hunt_at then floor(extract(epoch from clock_timestamp()-r.hunt_at)/(case when hunter then r.cop_ping_every else r.ping_every end))::int else -1 end;$f$);
 if def=before then raise exception 'chase_action: ping number not found';end if;
 before:=def;def:=replace(def,$f$cops,recruit,boundary,players)$f$,$f$cops,recruit,cop_pings,cop_ping_every,boundary,players)$f$);
 if def=before then raise exception 'chase_action: create columns not found';end if;
 before:=def;def:=replace(def,$f$coalesce((payload->>'recruit')::boolean,true),private.chase_boundary(payload->'boundary'),jsonb_build_array(player))$f$,$f$coalesce((payload->>'recruit')::boolean,true),coalesce((payload->>'cop_pings')::boolean,false),coalesce((payload->>'cop_ping_every')::int,300),private.chase_boundary(payload->'boundary'),jsonb_build_array(player))$f$);
 if def=before then raise exception 'chase_action: create values not found';end if;
 before:=def;def:=replace(def,$f$r.recruit:=coalesce((payload->>'recruit')::boolean,r.recruit);$f$,$f$r.recruit:=coalesce((payload->>'recruit')::boolean,r.recruit);
     r.cop_pings:=coalesce((payload->>'cop_pings')::boolean,r.cop_pings);r.cop_ping_every:=coalesce((payload->>'cop_ping_every')::int,r.cop_ping_every);$f$);
 if def=before then raise exception 'chase_action: settings not found';end if;
 before:=def;def:=replace(def,$f$recruit=r.recruit,boundary=r.boundary,$f$,$f$recruit=r.recruit,cop_pings=r.cop_pings,cop_ping_every=r.cop_ping_every,boundary=r.boundary,$f$);
 if def=before then raise exception 'chase_action: update not found';end if;
 execute def;

 def:=pg_get_functiondef('private.chase_view(private.chase_rooms)'::regprocedure);
 before:=def;def:=replace(def,$f$my_fix timestamptz;my_out timestamptz;$f$,$f$my_fix timestamptz;my_out timestamptz;kc integer;cop_fixes jsonb:='[]';$f$);
 if def=before then raise exception 'chase_view: declarations not found';end if;
 before:=def;def:=replace(def,$f$ if r.phase='live' and my_role in ('robber','cop') then select reported_at$f$,$f$ -- What the robbers get to see of the cops, when the host allows it: each cop as they were at the last cop ping.
 if hunting and my_role='robber' and r.cop_pings then
   kc:=floor(extract(epoch from clock_timestamp()-r.hunt_at)/r.cop_ping_every)::int;
   select coalesce(jsonb_agg(jsonb_build_object('id',p->>'id',
     'lat',case when x.ping_no=kc then x.ping_lat else x.lat end,'lng',case when x.ping_no=kc then x.ping_lng else x.lng end,
     'accuracy',case when x.ping_no=kc then x.ping_accuracy else x.accuracy end,'seen_at',case when x.ping_no=kc then x.ping_reported_at else x.reported_at end)),'[]')
   into cop_fixes from jsonb_array_elements(r.players) p left join private.chase_positions x on x.event_id=r.event_id and x.user_id::text=p->>'id'
   where p->>'role'='cop' or (r.recruit and p->>'caught_at' is not null);
 end if;
 if r.phase='live' and my_role in ('robber','cop') then select reported_at$f$);
 if def=before then raise exception 'chase_view: position lookup not found';end if;
 before:=def;def:=replace(def,$f$'boundary',r.boundary,$f$,$f$'cop_pings',r.cop_pings,'cop_ping_every',r.cop_ping_every,'cop_fixes',cop_fixes,
  'next_cop_ping_at',case when kc is not null then r.hunt_at+make_interval(secs=>(kc+1)*r.cop_ping_every) end,'boundary',r.boundary,$f$);
 if def=before then raise exception 'chase_view: boundary not found';end if;
 execute def;
end $$;
