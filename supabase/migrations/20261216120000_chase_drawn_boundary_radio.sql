-- Cops & Robbers: a boundary anyone the host picks can draw, and push-to-talk radios: one for the robbers, one for the police.
--  * A boundary may now be a drawn shape: {points:[{lat,lng}...]} with 3 to 40 corners. It is stored with its centre
--    and reach as lat/lng/radius, so anything that only knows circles still frames it correctly.
--  * The host can hand the pen to one player in the lobby (drawer). The host and that player may change the boundary.
--  * Each side has its own radio channel of short voice clips. Free robbers hear robbers; cops (and recruited robbers)
--    hear cops. Neither side is ever sent the other's, and every clip is deleted with the chase.
alter table private.chase_rooms add column drawer uuid;
create table private.chase_radio_clips(
 id bigint generated always as identity primary key,
 event_id uuid not null references private.chase_rooms(event_id) on delete cascade,room_id uuid not null,sender uuid not null,
 team text not null check(team in ('robber','cop')),audio text not null,seconds real not null default 0,created_at timestamptz not null default clock_timestamp()
);
create index chase_radio_clips_event on private.chase_radio_clips(event_id,id);
alter table private.chase_radio_clips enable row level security;
revoke all on private.chase_radio_clips from public,anon,authenticated;

create or replace function private.chase_boundary(b jsonb) returns jsonb language plpgsql immutable set search_path='' as $$
declare lat double precision;lng double precision;radius integer;pts jsonb;bad integer;far double precision;
begin
 if b is null or jsonb_typeof(b)<>'object' then return null;end if;
 if jsonb_typeof(b->'points')='array' then
   if jsonb_array_length(b->'points') not between 3 and 40 then raise exception 'A drawn boundary needs between 3 and 40 corners';end if;
   select jsonb_agg(jsonb_build_object('lat',(p->>'lat')::double precision,'lng',(p->>'lng')::double precision) order by o),
     avg((p->>'lat')::double precision),avg((p->>'lng')::double precision),
     count(*) filter(where (p->>'lat')::double precision is null or (p->>'lng')::double precision is null or (p->>'lat')::double precision not between -90 and 90 or (p->>'lng')::double precision not between -180 and 180)
   into pts,lat,lng,bad from jsonb_array_elements(b->'points') with ordinality x(p,o);
   if bad>0 then raise exception 'That boundary is not valid';end if;
   select max(private.chase_metres(lat,lng,(p->>'lat')::double precision,(p->>'lng')::double precision)) into far from jsonb_array_elements(pts) p;
   if far<20 or far>5000 then raise exception 'That boundary is too small or too large';end if;
   return jsonb_build_object('lat',lat,'lng',lng,'radius',ceil(far)::int,'points',pts);
 end if;
 lat:=(b->>'lat')::double precision;lng:=(b->>'lng')::double precision;radius:=(b->>'radius')::int;
 if lat is null or lng is null or radius is null or lat not between -90 and 90 or lng not between -180 and 180 or not (radius=0 or radius between 50 and 5000) then raise exception 'That boundary is not valid';end if;
 return jsonb_build_object('lat',lat,'lng',lng,'radius',radius);
end $$;

-- Is this fix outside the boundary? A fix gets the benefit of its own uncertainty, up to 25 m, on a circle and on a
-- drawn shape alike. The app counts down with the same sums (metresOutside in chase.ts).
create function private.chase_outside(b jsonb,at_lat double precision,at_lng double precision,acc real) returns boolean language plpgsql immutable set search_path='' as $$
declare slack double precision:=least(greatest(coalesce(acc,0),0),25);n integer;i integer;j integer;inside boolean:=false;best double precision:=1e12;
 kx double precision:=111320*cos(radians(at_lat));ax double precision;ay double precision;bx double precision;cy double precision;len2 double precision;t double precision;
begin
 if b is null or coalesce((b->>'radius')::int,0)<=0 then return false;end if;
 if jsonb_typeof(b->'points') is distinct from 'array' then
   return private.chase_metres((b->>'lat')::double precision,(b->>'lng')::double precision,at_lat,at_lng)-slack>(b->>'radius')::int;
 end if;
 -- Corners in metres east and north of the fix: the fix is the origin.
 n:=jsonb_array_length(b->'points');j:=n-1;
 for i in 0..n-1 loop
   ax:=((b->'points'->i->>'lng')::double precision-at_lng)*kx;ay:=((b->'points'->i->>'lat')::double precision-at_lat)*111320;
   bx:=((b->'points'->j->>'lng')::double precision-at_lng)*kx;cy:=((b->'points'->j->>'lat')::double precision-at_lat)*111320;
   if (ay>0)<>(cy>0) and ax+(bx-ax)*(0-ay)/(cy-ay)>0 then inside:=not inside;end if;
   len2:=(bx-ax)*(bx-ax)+(cy-ay)*(cy-ay);
   t:=case when len2=0 then 0 else least(1,greatest(0,(-ax*(bx-ax)-ay*(cy-ay))/len2)) end;
   best:=least(best,sqrt(power(ax+t*(bx-ax),2)+power(ay+t*(cy-ay),2)));
   j:=i;
 end loop;
 return not inside and best>slack;
end $$;

create or replace function private.chase_clear(target_event_id uuid) returns void language sql security definer set search_path='' as $$
 delete from private.chase_positions where event_id=target_event_id;
 delete from private.chase_radio_clips where event_id=target_event_id;
 delete from private.drink2_push_jobs where kind='chase-alert' and status='pending' and payload->'data'->>'eventId'=target_event_id::text;
$$;

-- The radio: one call both sends (when `clip` is given) and collects what the rest of the caller's own side has said
-- since `after_id`. Which side that is comes from the room, never from the caller. A first call with no `after_id` only reports where the tape is, so nobody hears old messages.
create function private.chase_radio(target_event_id uuid,room uuid,after_id bigint default null,clip text default null,clip_seconds real default 0) returns jsonb language plpgsql security definer set search_path='' as $$
declare me uuid:=auth.uid();r private.chase_rooms;latest bigint;heard jsonb:='[]';side text;
begin
 if me is null or not private.is_event_member(target_event_id) then raise exception 'Join this event to play';end if;
 select * into r from private.chase_rooms where event_id=target_event_id and id=room and phase='live' and ends_at>clock_timestamp();
 -- A caught robber is on the police channel when recruiting is on, and off the air otherwise.
 select case when p->>'role'='cop' or (r.recruit and p->>'caught_at' is not null) then 'cop' when p->>'caught_at' is null then 'robber' end into side
 from jsonb_array_elements(r.players) p where p->>'id'=me::text;
 if r.id is null or side is null then return jsonb_build_object('open',false,'last',after_id,'clips','[]'::jsonb);end if;
 if clip is not null then
   if length(clip) not between 200 and 400000 or clip !~ '^[A-Za-z0-9+/]+=*$' then raise exception 'That message could not be sent';end if;
   if (select count(*) from private.chase_radio_clips c where c.event_id=target_event_id and c.sender=me and c.created_at>clock_timestamp()-interval '10 seconds')>=4 then raise exception 'Give the radio a second';end if;
   insert into private.chase_radio_clips(event_id,room_id,sender,team,audio,seconds) values(target_event_id,r.id,me,side,clip,least(greatest(coalesce(clip_seconds,0),0),30));
 end if;
 select coalesce(max(c.id),0) into latest from private.chase_radio_clips c where c.event_id=target_event_id and c.room_id=r.id and c.team=side;
 if after_id is not null then
   select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'from',c.sender,'audio',c.audio,'seconds',c.seconds) order by c.id),'[]') into heard
   from (select * from private.chase_radio_clips c where c.event_id=target_event_id and c.room_id=r.id and c.team=side and c.id>after_id and c.sender<>me and c.created_at>clock_timestamp()-interval '45 seconds' order by c.id limit 4) c;
 end if;
 return jsonb_build_object('open',true,'team',side,'last',latest,'clips',heard);
end $$;
create function public.chase_radio(target_event_id uuid,room uuid,after_id bigint default null,clip text default null,clip_seconds real default 0) returns jsonb language sql security invoker set search_path='' as $$select private.chase_radio(target_event_id,room,after_id,clip,clip_seconds)$$;

-- The chase functions are large and already carry everything else: only the marked fragments change, and each is
-- checked so a mismatch aborts the migration instead of half-applying.
do $$
declare def text;before text;
begin
 def:=pg_get_functiondef('private.chase_action(uuid,text,jsonb)'::regprocedure);
 before:=def;def:=replace(def,$f$outside:=private.chase_metres((r.boundary->>'lat')::double precision,(r.boundary->>'lng')::double precision,lat,lng)-least(acc,25)>(r.boundary->>'radius')::int;$f$,$f$outside:=private.chase_outside(r.boundary,lat,lng,acc);$f$);
 if def=before then raise exception 'chase_action: boundary check not found';end if;
 before:=def;def:=replace(def,$f$if payload ? 'boundary' then r.boundary:=private.chase_boundary(payload->'boundary');end if;$f$,$f$if payload ? 'boundary' then r.boundary:=private.chase_boundary(payload->'boundary');end if;
     -- The host may hand the pen to one player, or take it back with null.
     if payload ? 'drawer' then r.drawer:=(select (p->>'id')::uuid from jsonb_array_elements(r.players) p where p->>'id'=payload->>'drawer' and p->>'id'<>r.host::text);end if;
   elsif operation='boundary' then
     if r.phase<>'lobby' or not (host_action or r.drawer is not distinct from me) then raise exception 'Only the host or the player drawing the boundary can change it';end if;
     r.boundary:=private.chase_boundary(payload->'boundary');$f$);
 if def=before then raise exception 'chase_action: settings not found';end if;
 before:=def;def:=replace(def,$f$if jsonb_array_length(r.players)=0 then r.phase:='finished';r.outcome:='ended';$f$,$f$if target=r.drawer::text then r.drawer:=null;end if;
     if jsonb_array_length(r.players)=0 then r.phase:='finished';r.outcome:='ended';$f$);
 if def=before then raise exception 'chase_action: leave not found';end if;
 before:=def;def:=replace(def,$f$recruit=r.recruit,boundary=r.boundary,players=r.players$f$,$f$recruit=r.recruit,boundary=r.boundary,drawer=r.drawer,players=r.players$f$);
 if def=before then raise exception 'chase_action: update not found';end if;
 execute def;
 def:=pg_get_functiondef('private.chase_view(private.chase_rooms)'::regprocedure);
 before:=def;def:=replace(def,$f$'boundary',r.boundary,$f$,$f$'boundary',r.boundary,'drawer',r.drawer,$f$);
 if def=before then raise exception 'chase_view: boundary not found';end if;
 execute def;
end $$;

revoke all on function private.chase_outside(jsonb,double precision,double precision,real) from public,anon,authenticated;
revoke all on function private.chase_radio(uuid,uuid,bigint,text,real),public.chase_radio(uuid,uuid,bigint,text,real) from public,anon;
grant execute on function private.chase_radio(uuid,uuid,bigint,text,real),public.chase_radio(uuid,uuid,bigint,text,real) to authenticated;
