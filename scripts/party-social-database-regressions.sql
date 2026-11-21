-- Execute inside BEGIN / ROLLBACK so identities, events and rooms never persist.
do $test$
declare
  a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); c uuid:=gen_random_uuid(); e uuid;
  snapshot jsonb; room_id text; k text; saved private.party_rooms; old_body text;
begin
  insert into auth.users(id,email,raw_user_meta_data) values
    (a,a||'@social-qa.invalid','{"display_name":"Social A"}'),
    (b,b||'@social-qa.invalid','{"display_name":"Social B"}'),
    (c,c||'@social-qa.invalid','{"display_name":"Social C"}');
  insert into public.profiles(id,handle,display_name) values
    (a,'qa_'||substr(replace(a::text,'-',''),1,16),'Social A'),
    (b,'qa_'||substr(replace(b::text,'-',''),1,16),'Social B'),
    (c,'qa_'||substr(replace(c::text,'-',''),1,16),'Social C') on conflict(id) do nothing;
  perform set_config('request.jwt.claim.sub',a::text,true);
  set local role authenticated;
  select id into e from public.create_event_atomic('Social deck QA','party',now()+interval '5 minutes','private','host',jsonb_build_array(jsonb_build_object('user_id',b,'name','Social B','role','guest'),jsonb_build_object('user_id',c,'name','Social C','role','guest')),'Pacific/Auckland');
  foreach k in array array['likely','never','rather','quickfire'] loop
    snapshot:=public.party_action(e,'create',jsonb_build_object('kind',k,'rounds',case when k='quickfire' then 1 else 5 end));
    room_id:=snapshot->'room'->>'id';
    reset role;
    select * into saved from private.party_rooms where event_id=e;
    assert array_length(saved.deck,1)=80, 'new games receive exactly the edited deck';
    assert not exists(select 1 from unnest(saved.deck) d(id) left join private.party_cards card on card.id=d.id where card.id is null or not card.active or card.kind<>k), 'every dealt card is current and belongs to its game';
    assert (select count(distinct body) from private.party_cards where id=any(saved.deck))=80, 'no repeated prompt text in the deck';
    set local role authenticated;
    snapshot:=public.party_action(e,'end',jsonb_build_object('id',room_id));
  end loop;
  reset role;
  saved.kind:='likely'; saved.deck:=array[1]; saved.cursor:=-1;
  select body into old_body from private.party_cards where id=1 and not active;
  assert old_body is not null, 'retired cards are kept for in-flight games';
  saved:=private.party_deal(saved);
  assert saved.prompt=old_body, 'an older stored deck can still deal its original card';
  assert not has_table_privilege('authenticated','private.party_cards','SELECT'), 'the content refresh does not expose the private catalogue';
end $test$;
select 'PARTY_SOCIAL_DATABASE_REGRESSIONS_OK' as result;
