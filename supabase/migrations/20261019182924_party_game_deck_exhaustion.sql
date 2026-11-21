-- A very fast group can pass through an entire performance deck. Cycle only
-- after every card was used, retaining the monotonic cursor for retry safety.
create or replace function private.party_deal(r private.party_rooms) returns private.party_rooms language plpgsql set search_path='' as $$
declare c private.party_cards;n integer:=coalesce(array_length(r.deck,1),0);
begin
 if n=0 then raise exception 'This game has no cards. Start a new game';end if;
 r.cursor:=r.cursor+1;
 select * into c from private.party_cards where id=r.deck[(r.cursor%n)+1];
 if c.id is null then raise exception 'This card is unavailable. Start a new game';end if;
 r.prompt:=case when r.kind='imposter' then '' else c.body end;r.category:=c.category;
 r.word:=case when r.kind='imposter' then c.body else '' end;
 r.card_data:=jsonb_build_object('choices',c.choices,'forbidden',c.forbidden);
 return r;
end $$;
revoke all on function private.party_deal(private.party_rooms) from public,anon,authenticated;
