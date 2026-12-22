-- Behaviour test for R100 (removing a student replaces only players' names in the live quiz snapshot). Run after the full chain. Prints PASS.
-- Fails without R100: the answer that equals the student's name disappears from the screen.
\set ON_ERROR_STOP 1
BEGIN;
INSERT INTO auth.users(id,email) VALUES ('00000000-0000-0000-0000-00000100a0a1','owner100@test');
INSERT INTO public.organizations(id,owner_id,display_name) VALUES ('00000000-0000-0000-0000-00000100a0b1','00000000-0000-0000-0000-00000100a0a1','ארגון 100');
INSERT INTO public.campaigns(id,organization_id,slug,name,org_kind,status) VALUES ('00000000-0000-0000-0000-00000100a0c1','00000000-0000-0000-0000-00000100a0b1','test-r100','בדיקה 100','school','FREE_ACTIVE');
INSERT INTO public.campaign_runs(id,campaign_id,mode,ends_at,participant_limit) VALUES ('00000000-0000-0000-0000-00000100a0d1','00000000-0000-0000-0000-00000100a0c1','TRIAL',now()+interval '30 days',100);
INSERT INTO public.participant_profiles(id,campaign_id,alias) VALUES
 ('00000000-0000-0000-0000-00000100a0e1','00000000-0000-0000-0000-00000100a0c1','ירושלים'),
 ('00000000-0000-0000-0000-00000100a0e2','00000000-0000-0000-0000-00000100a0c1','דן "דני" \ כהן'),
 ('00000000-0000-0000-0000-00000100a0e3','00000000-0000-0000-0000-00000100a0c1','נועה');
INSERT INTO public.participations(run_id,profile_id,campaign_id) SELECT '00000000-0000-0000-0000-00000100a0d1',id,campaign_id FROM public.participant_profiles WHERE campaign_id='00000000-0000-0000-0000-00000100a0c1';
INSERT INTO public.gm_r72_quizzes(id,campaign_id,title,settings,questions,created_by) VALUES ('00000000-0000-0000-0000-00000100a0f1','00000000-0000-0000-0000-00000100a0c1','ירושלים','{}','[{"q":"?"}]','00000000-0000-0000-0000-00000100a0a1');
-- the shape the engine's publicView really stores, with the student's name in every place a string can sit
INSERT INTO public.gm_r72_runs(id,quiz_id,campaign_id,code,title,settings,questions,state,created_by,public_view) VALUES
 ('00000000-0000-0000-0000-000000010001','00000000-0000-0000-0000-00000100a0f1','00000000-0000-0000-0000-00000100a0c1','210001','ירושלים','{}','[{"q":"?"}]','ANSWER_REVEAL','00000000-0000-0000-0000-00000100a0a1',
  '{"title":"ירושלים","version":7,"locked":false,"teams":null,"host":{"name":"ירושלים","avatar":"star.4.1"},
    "question":{"index":0,"text":"ירושלים","options":[{"id":"o1","text":"תל אביב"},{"id":"o2","text":"ירושלים"}]},
    "reveal":{"correct":["o2"],"explanation":"ירושלים","dist":{"counts":{"o1":1,"o2":2}}},
    "lobby":[],"board":[{"name":"ירושלים","rank":1,"score":900},{"name":"נועה","rank":2,"score":800},{"name":"דן \"דני\" \\ כהן","rank":3,"score":700}],
    "answered":{"n":2,"recent":[{"name":"ירושלים","avatar":"owl.3.4"},{"name":"נועה","avatar":"cat.1.1"}]},
    "reactions":[{"e":"🔥","name":"ירושלים","at":1}],"later":{"deep":[{"name":"ירושלים"}]}}');
INSERT INTO public.gm_r72_players(run_id,profile_id,campaign_run_id,name,avatar) SELECT '00000000-0000-0000-0000-000000010001',id,'00000000-0000-0000-0000-00000100a0d1',alias,'owl.3.4' FROM public.participant_profiles WHERE campaign_id='00000000-0000-0000-0000-00000100a0c1';
DO $t$
DECLARE O uuid:='00000000-0000-0000-0000-00000100a0a1'; C uuid:='00000000-0000-0000-0000-00000100a0c1'; R constant text:='תלמיד/ה שהוסר/ה'; was jsonb; pv jsonb; want jsonb; r_ text;
BEGIN
 SELECT public_view INTO was FROM public.gm_r72_runs WHERE code='210001';
 PERFORM public.gm_r63_admin(O,C,'remove-student',jsonb_build_object('profile_id','00000000-0000-0000-0000-00000100a0e1'));
 SELECT public_view INTO pv FROM public.gm_r72_runs WHERE code='210001';
 -- the whole snapshot equals the old one, except the five places that hold a player's name
 want:=was;
 want:=jsonb_set(want,'{board,0,name}',to_jsonb(R)); want:=jsonb_set(want,'{answered,recent,0,name}',to_jsonb(R));
 want:=jsonb_set(want,'{reactions,0,name}',to_jsonb(R)); want:=jsonb_set(want,'{later,deep,0,name}',to_jsonb(R));
 IF pv->'question'->'options'->1->>'text' IS DISTINCT FROM 'ירושלים' THEN RAISE EXCEPTION 'R100: the answer "ירושלים" left the screen (now: %)',pv->'question'->'options'->1->>'text'; END IF;
 IF pv IS DISTINCT FROM want THEN RAISE EXCEPTION 'R100: unexpected snapshot: %',pv; END IF;
 IF EXISTS(SELECT 1 FROM public.gm_r72_players WHERE profile_id='00000000-0000-0000-0000-00000100a0e1' AND (name<>R OR NOT removed)) THEN RAISE EXCEPTION 'R100: the player row kept the name'; END IF;
 -- a name with a quote and a backslash still goes, and nobody else changes
 PERFORM public.gm_r63_admin(O,C,'remove-student',jsonb_build_object('profile_id','00000000-0000-0000-0000-00000100a0e2'));
 SELECT public_view INTO pv FROM public.gm_r72_runs WHERE code='210001';
 IF pv IS DISTINCT FROM jsonb_set(want,'{board,2,name}',to_jsonb(R)) THEN RAISE EXCEPTION 'R100: a name with a quote and a backslash: %',pv; END IF;
 -- empty containers, numbers and nulls keep their type
 IF public.gm_r100_scrub_name('{"a":[],"b":{},"c":null,"d":1.50,"name":["x"]}','x','y')<>'{"a":[],"b":{},"c":null,"d":1.50,"name":["x"]}'::jsonb THEN RAISE EXCEPTION 'R100: a value without a name changed'; END IF;
 FOREACH r_ IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
  IF has_function_privilege(r_,'public.gm_r100_scrub_name(jsonb,text,text)','EXECUTE') OR has_function_privilege(r_,'public.gm_r63_erase(uuid,uuid,uuid)','EXECUTE') THEN RAISE EXCEPTION 'R100: % can call an internal function',r_; END IF;
 END LOOP;
 RAISE NOTICE 'R100 PASS';
END $t$;
ROLLBACK;
