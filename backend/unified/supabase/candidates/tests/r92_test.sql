-- Disposable-PG acceptance for R92 (finish 3: L13 quiz code from the CSPRNG, L21 size limits on a run's jsonb). Run after the full chain.
-- Fails without R92: the start function still calls random(), and an oversized public view / settings / host is stored.
\set ON_ERROR_STOP 1
BEGIN;
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES ('00000000-0000-0000-0000-0000000092a1','owner92@test',now());
DO $t$
DECLARE O uuid:='00000000-0000-0000-0000-0000000092a1'; c uuid; r uuid; qid uuid; run jsonb; rid uuid; ok boolean; i int; src text;
 qs jsonb:='[{"kind":"single","text":"2+2?","options":[{"id":"a","text":"4"},{"id":"b","text":"5"}],"correct":["a"],"points":"standard","timeSec":20}]';
BEGIN
 -- L13: no random() left in the start function, the CSPRNG is used
 SELECT prosrc INTO src FROM pg_proc WHERE oid='public.gm_r72_run_start(uuid,uuid,uuid,integer,boolean,jsonb,jsonb,jsonb)'::regprocedure;
 IF src LIKE '%random()%' OR src NOT LIKE '%extensions.gen_random_bytes(6)%' THEN RAISE EXCEPTION 'L13: quiz code still from random()'; END IF;
 c:=public.gm_create_campaign_s39(O,'{"name":"R92 QA","org_kind":"youth","competition":"group","duration_hours":72,"start_mode":"now","groups":[{"name":"A","color":"sky"},{"name":"B","color":"sun"}],"tasks":[{"kind":"custom","title":"Ten","points":10,"repeat":"unlimited"}]}');
 r:=(public.gm_activate_free(O,c)->>'run_id')::uuid;
 -- the valid path still works and the code keeps its format: three runs (the per-campaign maximum), each code valid
 FOR i IN 1..3 LOOP
  qid:=(public.gm_r72_quiz_save(O,c,jsonb_build_object('title','חידון '||i,'settings','{"scoring":"fixed"}'::jsonb,'questions',qs))->>'id')::uuid;
  run:=public.gm_r72_run_start(O,c,qid,1,false,qs,'{"scoring":"fixed","streakBonus":false}','{"name":"מנחה"}');
  IF run->>'code' !~ '^[1-8][0-9]{5}$' THEN RAISE EXCEPTION 'L13: code %',run; END IF;
 END LOOP;
 rid:=(run->>'run_id')::uuid;
 -- L21: a normal public view is stored, an oversized one is refused
 UPDATE public.gm_r72_runs SET public_view=jsonb_build_object('state','LOBBY','title','חידון','lobby','[]'::jsonb) WHERE id=rid;
 ok:=false; BEGIN UPDATE public.gm_r72_runs SET public_view=jsonb_build_object('pad',repeat('x',17000)) WHERE id=rid; EXCEPTION WHEN check_violation THEN ok:=true; END;
 IF NOT ok THEN RAISE EXCEPTION 'L21: 17 KB public view stored'; END IF;
 ok:=false; BEGIN UPDATE public.gm_r72_runs SET settings=jsonb_build_object('pad',repeat('x',9000)) WHERE id=rid; EXCEPTION WHEN check_violation THEN ok:=true; END;
 IF NOT ok THEN RAISE EXCEPTION 'L21: 9 KB settings stored'; END IF;
 ok:=false; BEGIN UPDATE public.gm_r72_runs SET host=jsonb_build_object('name',repeat('x',9000)) WHERE id=rid; EXCEPTION WHEN check_violation THEN ok:=true; END;
 IF NOT ok THEN RAISE EXCEPTION 'L21: 9 KB host stored'; END IF;
 -- browser roles still cannot start a run
 IF has_function_privilege('anon','public.gm_r72_run_start(uuid,uuid,uuid,integer,boolean,jsonb,jsonb,jsonb)','EXECUTE')
  OR has_function_privilege('authenticated','public.gm_r72_run_start(uuid,uuid,uuid,integer,boolean,jsonb,jsonb,jsonb)','EXECUTE') THEN
  RAISE EXCEPTION 'run_start open to browser roles'; END IF;
 RAISE NOTICE 'R92 PASS';
END $t$;
ROLLBACK;
