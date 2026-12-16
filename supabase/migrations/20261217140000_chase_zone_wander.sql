-- Cops & Robbers: the zone closes on a random spot, not always the middle.
--  * When the chase starts, the server picks where each of the four stages ends up: zone_path holds, for stages 0..4,
--    how far the zone has moved from the boundary's centre (in degrees). Stage 0 is the boundary itself.
--  * Each move is a random point inside the boundary's shape, scaled by how much the zone shrinks in that stage, so
--    every zone sits inside the one before it (exactly for circles and convex shapes) and the last can be anywhere.
--  * Within a stage the zone holds for the first half, then slides and shrinks to the next one in a straight line.
--  * A room started before this has no path: its zone closes on the centre as before.
alter table private.chase_rooms add column zone_path jsonb;

-- Five offsets from the boundary's centre, one per stage end. Null with no boundary.
create function private.chase_zone_path(b jsonb) returns jsonb language plpgsql volatile set search_path='' as $$
declare radius double precision:=coalesce((b->>'radius')::double precision,0);lat double precision;lng double precision;
 s double precision[];f double precision;path jsonb;olat double precision:=0;olng double precision:=0;
 south double precision;north double precision;west double precision;east double precision;ulat double precision;ulng double precision;k integer;tries integer;
begin
 if b is null or radius<=0 then return null;end if;
 lat:=(b->>'lat')::double precision;lng:=(b->>'lng')::double precision;f:=least(1,12.5/radius);
 s:=array[1,power(f,.25),power(f,.5),power(f,.75),f];
 if jsonb_typeof(b->'points')='array' then
   select min((p->>'lat')::double precision),max((p->>'lat')::double precision),min((p->>'lng')::double precision),max((p->>'lng')::double precision)
   into south,north,west,east from jsonb_array_elements(b->'points') p;
 else
   south:=lat-radius/111320;north:=lat+radius/111320;
   west:=lng-radius/(111320*greatest(.05,cos(radians(lat))));east:=lng+radius/(111320*greatest(.05,cos(radians(lat))));
 end if;
 path:=jsonb_build_array(jsonb_build_object('lat',0,'lng',0));
 for k in 1..4 loop
   -- A random point inside the shape, as an offset from its centre. Fifty misses in a row (a thin shape) means stay put.
   ulat:=0;ulng:=0;tries:=0;
   loop
     tries:=tries+1;exit when tries>50;
     ulat:=south+random()*(north-south);ulng:=west+random()*(east-west);
     if not private.chase_outside(b,ulat,ulng,0) then ulat:=ulat-lat;ulng:=ulng-lng;exit;end if;
     ulat:=0;ulng:=0;
   end loop;
   olat:=olat+(s[k]-s[k+1])*ulat;olng:=olng+(s[k]-s[k+1])*ulng;
   path:=path||jsonb_build_array(jsonb_build_object('lat',olat,'lng',olng));
 end loop;
 return path;
end $$;
revoke all on function private.chase_zone_path(jsonb) from public,anon,authenticated;

-- Where the zone is at a moment: the boundary scaled about its centre and moved along the path.
create function private.chase_zone(b jsonb,path jsonb,hunt_at timestamptz,ends_at timestamptz,at timestamptz) returns jsonb language plpgsql immutable set search_path='' as $$
declare radius double precision:=coalesce((b->>'radius')::double precision,0);span double precision;p double precision;k integer;q double precision;e double precision;
 f double precision;s0 double precision;s1 double precision;sc double precision;lat double precision;lng double precision;
 olat double precision:=0;olng double precision:=0;pts jsonb;
begin
 if b is null or radius<=0 or hunt_at is null or ends_at is null or at<hunt_at then return b;end if;
 span:=extract(epoch from ends_at-hunt_at);
 if span<=0 then return b;end if;
 p:=least(1,extract(epoch from at-hunt_at)/span);
 k:=least(3,floor(p*4)::int);q:=p*4-k;e:=greatest(0,q-0.5)*2;
 f:=least(1,12.5/radius);s0:=power(f,k/4.0);s1:=power(f,(k+1)/4.0);sc:=s0+(s1-s0)*e;
 if jsonb_typeof(path)='array' and jsonb_array_length(path)=5 then
   olat:=(path->k->>'lat')::double precision+((path->(k+1)->>'lat')::double precision-(path->k->>'lat')::double precision)*e;
   olng:=(path->k->>'lng')::double precision+((path->(k+1)->>'lng')::double precision-(path->k->>'lng')::double precision)*e;
 end if;
 lat:=(b->>'lat')::double precision;lng:=(b->>'lng')::double precision;
 if jsonb_typeof(b->'points')='array' then
   select jsonb_agg(jsonb_build_object('lat',lat+olat+((c->>'lat')::double precision-lat)*sc,'lng',lng+olng+((c->>'lng')::double precision-lng)*sc) order by o)
   into pts from jsonb_array_elements(b->'points') with ordinality x(c,o);
   return jsonb_build_object('lat',lat+olat,'lng',lng+olng,'radius',ceil(radius*sc)::int,'points',pts);
 end if;
 return jsonb_build_object('lat',lat+olat,'lng',lng+olng,'radius',ceil(radius*sc)::int);
end $$;
revoke all on function private.chase_zone(jsonb,jsonb,timestamptz,timestamptz,timestamptz) from public,anon,authenticated;

do $$
declare def text;before text;
begin
 def:=pg_get_functiondef('private.chase_action(uuid,text,jsonb)'::regprocedure);
 before:=def;def:=replace(def,$f$private.chase_zone(r.boundary,r.hunt_at,r.ends_at,clock_timestamp())$f$,$f$private.chase_zone(r.boundary,r.zone_path,r.hunt_at,r.ends_at,clock_timestamp())$f$);
 if def=before then raise exception 'chase_action: zone check not found';end if;
 before:=def;def:=replace(def,$f$r.phase:='live';r.started_at:=clock_timestamp();$f$,$f$r.phase:='live';r.started_at:=clock_timestamp();r.zone_path:=private.chase_zone_path(r.boundary);$f$);
 if def=before then raise exception 'chase_action: start not found';end if;
 before:=def;def:=replace(def,$f$zone=r.zone,boundary=r.boundary,$f$,$f$zone=r.zone,zone_path=r.zone_path,boundary=r.boundary,$f$);
 if def=before then raise exception 'chase_action: update not found';end if;
 execute def;

 def:=pg_get_functiondef('private.chase_view(private.chase_rooms)'::regprocedure);
 before:=def;def:=replace(def,$f$'zone',r.zone,$f$,$f$'zone',r.zone,'zone_path',r.zone_path,$f$);
 if def=before then raise exception 'chase_view: zone not found';end if;
 execute def;
end $$;

drop function private.chase_zone(jsonb,timestamptz,timestamptz,timestamptz);
