-- Cops & Robbers: a one-player chase for testing. A chase still needs two players unless the start asks for
-- `solo`, which only development builds of the app ever send. The lone player is dealt a robber and the hunt runs as usual.
do $$
declare def text;before text;
begin
 def:=pg_get_functiondef('private.chase_action(uuid,text,jsonb)'::regprocedure);
 before:=def;def:=replace(def,$f$if n<2 then raise exception 'At least 2 event members must be playing';end if;$f$,$f$if n<2 and not (n=1 and coalesce((payload->>'solo')::boolean,false)) then raise exception 'At least 2 event members must be playing';end if;$f$);
 if def=before then raise exception 'chase_action: player count check not found';end if;
 execute def;
end $$;
