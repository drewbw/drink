-- Cops & Robbers: how fast the zone closes, and how.
--  * zone_speed: 'slow' gets through two of the four stages by the end of the hunt, 'normal' all four (as before),
--    'fast' all four by halfway, after which the zone stays on its final circle.
--  * zone_style: 'stages' holds for the first half of each stage and closes for the second (as before); 'smooth'
--    closes the whole time.
-- The app draws it with the same sums (zoneAt in chase.ts). Patches the live functions in place; every replace is checked.
alter table private.chase_rooms
  add column zone_speed text not null default 'normal' check (zone_speed in ('slow','normal','fast')),
  add column zone_style text not null default 'stages' check (zone_style in ('stages','smooth'));

create function private.chase_zone(b jsonb,path jsonb,hunt_at timestamptz,ends_at timestamptz,at timestamptz,speed text,style text) returns jsonb language plpgsql immutable set search_path='' as $$
declare radius double precision:=coalesce((b->>'radius')::double precision,0);span double precision;g double precision;k integer;q double precision;e double precision;
 stages double precision:=4*case speed when 'slow' then 0.5 when 'fast' then 2 else 1 end;
 f double precision;s0 double precision;s1 double precision;sc double precision;lat double precision;lng double precision;
 olat double precision:=0;olng double precision:=0;pts jsonb;
begin
 if b is null or radius<=0 or hunt_at is null or ends_at is null or at<hunt_at then return b;end if;
 span:=extract(epoch from ends_at-hunt_at);
 if span<=0 then return b;end if;
 g:=least(least(4,stages),least(1,extract(epoch from at-hunt_at)/span)*stages);
 k:=least(3,floor(g)::int);q:=g-k;e:=case when style='smooth' then q else greatest(0,q-0.5)*2 end;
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
revoke all on function private.chase_zone(jsonb,jsonb,timestamptz,timestamptz,timestamptz,text,text) from public,anon,authenticated;

do $$
declare def text;before text;
begin
 def:=pg_get_functiondef('private.chase_action(uuid,text,jsonb)'::regprocedure);
 before:=def;def:=replace(def,$f$private.chase_zone(r.boundary,r.zone_path,r.hunt_at,r.ends_at,clock_timestamp())$f$,$f$private.chase_zone(r.boundary,r.zone_path,r.hunt_at,r.ends_at,clock_timestamp(),r.zone_speed,r.zone_style)$f$);
 if def=before then raise exception 'chase_action: boundary check not found';end if;
 before:=def;def:=replace(def,$f$cop_ping_every,zone,robber_mates,boundary,players)$f$,$f$cop_ping_every,zone,robber_mates,zone_speed,zone_style,boundary,players)$f$);
 if def=before then raise exception 'chase_action: create columns not found';end if;
 before:=def;def:=replace(def,$f$coalesce((payload->>'robber_mates')::boolean,true),private.chase_boundary(payload->'boundary'),$f$,$f$coalesce((payload->>'robber_mates')::boolean,true),case when payload->>'zone_speed' in ('slow','fast') then payload->>'zone_speed' else 'normal' end,case when payload->>'zone_style'='smooth' then 'smooth' else 'stages' end,private.chase_boundary(payload->'boundary'),$f$);
 if def=before then raise exception 'chase_action: create values not found';end if;
 before:=def;def:=replace(def,$f$r.robber_mates:=coalesce((payload->>'robber_mates')::boolean,r.robber_mates);$f$,$f$r.robber_mates:=coalesce((payload->>'robber_mates')::boolean,r.robber_mates);r.zone_speed:=case when payload->>'zone_speed' in ('slow','normal','fast') then payload->>'zone_speed' else r.zone_speed end;r.zone_style:=case when payload->>'zone_style' in ('stages','smooth') then payload->>'zone_style' else r.zone_style end;$f$);
 if def=before then raise exception 'chase_action: settings not found';end if;
 before:=def;def:=replace(def,$f$robber_mates=r.robber_mates,zone_path=r.zone_path,$f$,$f$robber_mates=r.robber_mates,zone_speed=r.zone_speed,zone_style=r.zone_style,zone_path=r.zone_path,$f$);
 if def=before then raise exception 'chase_action: update not found';end if;
 execute def;

 def:=pg_get_functiondef('private.chase_view(private.chase_rooms)'::regprocedure);
 before:=def;def:=replace(def,$f$'mates',mates,'robber_mates',r.robber_mates,$f$,$f$'mates',mates,'robber_mates',r.robber_mates,'zone_speed',r.zone_speed,'zone_style',r.zone_style,$f$);
 if def=before then raise exception 'chase_view: result not found';end if;
 execute def;
end $$;

drop function private.chase_zone(jsonb,jsonb,timestamptz,timestamptz,timestamptz);
