-- Cops & Robbers: the zone. With it on (the default), the boundary closes in on its centre through the hunt.
--  * Four stages. Each holds for its first half and closes for its second, each proportionally tighter than the last,
--    ending as the hunt does on a circle about 25 m across.
--  * Only the line moves: a free robber outside it for 20 seconds is caught, exactly as with a fixed boundary.
--  * No boundary, no zone. The app draws it with the same sums (zoneAt in chase.ts).
alter table private.chase_rooms add column zone boolean not null default true;

create function private.chase_zone(b jsonb,hunt_at timestamptz,ends_at timestamptz,at timestamptz) returns jsonb language plpgsql immutable set search_path='' as $$
declare radius double precision:=coalesce((b->>'radius')::double precision,0);span double precision;p double precision;k integer;q double precision;s double precision;
 lat double precision;lng double precision;pts jsonb;
begin
 if b is null or radius<=0 or hunt_at is null or ends_at is null or at<hunt_at then return b;end if;
 span:=extract(epoch from ends_at-hunt_at);
 if span<=0 then return b;end if;
 p:=least(1,extract(epoch from at-hunt_at)/span);
 k:=least(3,floor(p*4)::int);q:=p*4-k;
 s:=power(least(1,12.5/radius),(k+greatest(0,q-0.5)*2)/4);
 lat:=(b->>'lat')::double precision;lng:=(b->>'lng')::double precision;
 if jsonb_typeof(b->'points')='array' then
   select jsonb_agg(jsonb_build_object('lat',lat+((c->>'lat')::double precision-lat)*s,'lng',lng+((c->>'lng')::double precision-lng)*s) order by o)
   into pts from jsonb_array_elements(b->'points') with ordinality x(c,o);
   return jsonb_build_object('lat',lat,'lng',lng,'radius',ceil(radius*s)::int,'points',pts);
 end if;
 return jsonb_build_object('lat',lat,'lng',lng,'radius',ceil(radius*s)::int);
end $$;
revoke all on function private.chase_zone(jsonb,timestamptz,timestamptz,timestamptz) from public,anon,authenticated;

do $$
declare def text;before text;
begin
 def:=pg_get_functiondef('private.chase_action(uuid,text,jsonb)'::regprocedure);
 before:=def;def:=replace(def,$f$outside:=private.chase_outside(r.boundary,lat,lng,acc);$f$,$f$outside:=private.chase_outside(case when r.zone then private.chase_zone(r.boundary,r.hunt_at,r.ends_at,clock_timestamp()) else r.boundary end,lat,lng,acc);$f$);
 if def=before then raise exception 'chase_action: boundary check not found';end if;
 before:=def;def:=replace(def,$f$cops,recruit,cop_pings,cop_ping_every,boundary,players)$f$,$f$cops,recruit,cop_pings,cop_ping_every,zone,boundary,players)$f$);
 if def=before then raise exception 'chase_action: create columns not found';end if;
 before:=def;def:=replace(def,$f$coalesce((payload->>'cop_ping_every')::int,300),private.chase_boundary(payload->'boundary'),$f$,$f$coalesce((payload->>'cop_ping_every')::int,300),coalesce((payload->>'zone')::boolean,true),private.chase_boundary(payload->'boundary'),$f$);
 if def=before then raise exception 'chase_action: create values not found';end if;
 before:=def;def:=replace(def,$f$r.cop_pings:=coalesce((payload->>'cop_pings')::boolean,r.cop_pings);$f$,$f$r.cop_pings:=coalesce((payload->>'cop_pings')::boolean,r.cop_pings);r.zone:=coalesce((payload->>'zone')::boolean,r.zone);$f$);
 if def=before then raise exception 'chase_action: settings not found';end if;
 before:=def;def:=replace(def,$f$cop_pings=r.cop_pings,cop_ping_every=r.cop_ping_every,boundary=r.boundary,$f$,$f$cop_pings=r.cop_pings,cop_ping_every=r.cop_ping_every,zone=r.zone,boundary=r.boundary,$f$);
 if def=before then raise exception 'chase_action: update not found';end if;
 execute def;

 def:=pg_get_functiondef('private.chase_view(private.chase_rooms)'::regprocedure);
 before:=def;def:=replace(def,$f$'cop_pings',r.cop_pings,$f$,$f$'zone',r.zone,'cop_pings',r.cop_pings,$f$);
 if def=before then raise exception 'chase_view: settings not found';end if;
 execute def;
end $$;
