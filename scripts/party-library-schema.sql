-- Additive upgrade: existing lobbies, stable card IDs and private votes survive.
alter table private.party_cards add column choices jsonb not null default '[]',add column forbidden jsonb not null default '[]';
alter table private.party_rooms drop constraint party_rooms_kind_check,drop constraint party_rooms_rounds_check;
alter table private.party_rooms add constraint party_rooms_kind_check check(kind in ('likely','imposter','never','rather','takes','quickfire','charades','taboo','mindmeld')),
 add constraint party_rooms_rounds_check check(rounds between 1 and 48),
 add column cursor integer not null default -1,add column card_data jsonb not null default '{}',
 add column performer text not null default '',add column turn_points integer not null default 0,add column passed integer not null default 0,add column turns integer;
update private.party_rooms set cursor=round-1;

create or replace function private.party_deal(r private.party_rooms) returns private.party_rooms language plpgsql set search_path='' as $$
declare c private.party_cards;
begin
 r.cursor:=r.cursor+1;
 select * into c from private.party_cards where id=r.deck[r.cursor+1];
 if c.id is null then return private.party_finish_turn(r);end if;
 r.prompt:=case when r.kind='imposter' then '' else c.body end;r.category:=c.category;
 r.word:=case when r.kind='imposter' then c.body else '' end;
 r.card_data:=jsonb_build_object('choices',c.choices,'forbidden',c.forbidden);
 return r;
end $$;

create or replace function private.party_finish_turn(r private.party_rooms) returns private.party_rooms language plpgsql set search_path='' as $$
begin
 select jsonb_agg(p||jsonb_build_object('score',(p->>'score')::int+case when p->>'id'=r.performer then r.turn_points else 0 end) order by ordinal)
 into r.players from jsonb_array_elements(r.players) with ordinality x(p,ordinal);
 r.phase:='reveal';r.deadline:=null;
 r.result:=jsonb_build_object('counts','{}'::jsonb,'winners','[]'::jsonb,'skipped',0,'points',r.turn_points,'performer',r.performer,'passed',r.passed);
 return r;
end $$;
revoke all on function private.party_deal(private.party_rooms),private.party_finish_turn(private.party_rooms) from public,anon,authenticated;

create or replace function private.party_room_view(r private.party_rooms) returns jsonb language plpgsql stable set search_path='' as $$
declare me text:=auth.uid()::text;submitted jsonb;role text;can_see boolean;performing boolean:=r.kind in ('quickfire','charades','taboo');
begin
 select coalesce(jsonb_agg(key),'[]') into submitted from jsonb_object_keys(r.ballots) key;
 if r.kind='imposter' and r.phase in ('roles','clues','vote') and exists(select 1 from jsonb_array_elements(r.players) p where p->>'id'=me) then role:=case when r.imposter=me then 'imposter' else 'crew' end;end if;
 can_see:=not performing or r.phase not in ('perform-ready','perform') or (r.kind='quickfire' and r.phase='perform') or (r.kind<>'quickfire' and r.performer=me);
 return jsonb_build_object('id',r.id,'kind',r.kind,'pack',r.pack,'host',r.host,'phase',r.phase,'round',r.round,'rounds',r.rounds,'players',r.players,'prompt',case when can_see then r.prompt else '' end,'category',r.category,
 'submitted',case when r.phase='roles' then r.ready else submitted end,'mine',r.ballots->>me,'role',role,'word',case when role='crew' then r.word else null end,'result',r.result,'deadline',r.deadline,'version',r.version,'can_takeover',r.host_seen<clock_timestamp()-interval '90 seconds',
 'cursor',r.cursor,'performer',r.performer,'turn_points',r.turn_points,'passed',r.passed,'choices',coalesce(r.card_data->'choices','[]'),'forbidden',case when r.performer=me and r.phase in ('perform-ready','perform') then r.card_data->'forbidden' else '[]'::jsonb end);
end $$;
revoke all on function private.party_room_view(private.party_rooms) from public,anon,authenticated;
