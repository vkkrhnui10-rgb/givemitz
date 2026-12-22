-- Behaviour test for R89 (removing a student clears the live quiz copies of the name; applied on staging). Run after the full chain.
-- Prints PASS.
-- Positive: a name with a quote and a backslash (שירה "בת-אל" \ לוי) is removed from the players list and from the snapshot of a quiz
--   that is live right now (a question on the screen), and from the projector page.
-- Refused: a stranger cannot remove the student (through gm_r63_admin, the only caller; gm_r63_erase itself is open to no API role); the same name in another campaign's quiz (another child) is not touched.
-- Boundary: the snapshot is matched by whole JSON strings, so any string in it that equals the name is replaced, also a question's
--   answer. This test records it (notice "R89 finding") without failing, so it is visible in the log: a child named like an answer.
\set ON_ERROR_STOP 1
BEGIN;
INSERT INTO auth.users(id,email) VALUES ('00000000-0000-0000-0000-00000089b0a1','owner89b@test'),('00000000-0000-0000-0000-00000089b0a2','stranger89b@test'),('00000000-0000-0000-0000-00000089b0a3','owner89c@test');
INSERT INTO public.organizations(id,owner_id,display_name) VALUES ('00000000-0000-0000-0000-00000089b0b1','00000000-0000-0000-0000-00000089b0a1','ארגון 89ב'),('00000000-0000-0000-0000-00000089b0b2','00000000-0000-0000-0000-00000089b0a3','ארגון 89ג');
INSERT INTO public.campaigns(id,organization_id,slug,name,org_kind,status) VALUES
 ('00000000-0000-0000-0000-00000089b0c1','00000000-0000-0000-0000-00000089b0b1','test-r89b','בדיקה 89ב','school','FREE_ACTIVE'),
 ('00000000-0000-0000-0000-00000089b0c2','00000000-0000-0000-0000-00000089b0b2','test-r89c','בדיקה 89ג','school','FREE_ACTIVE');
INSERT INTO public.campaign_runs(id,campaign_id,mode,ends_at,participant_limit) VALUES
 ('00000000-0000-0000-0000-00000089b0d1','00000000-0000-0000-0000-00000089b0c1','TRIAL',now()+interval '30 days',100),
 ('00000000-0000-0000-0000-00000089b0d2','00000000-0000-0000-0000-00000089b0c2','TRIAL',now()+interval '30 days',100);
INSERT INTO public.participant_profiles(id,campaign_id,alias) VALUES
 ('00000000-0000-0000-0000-00000089b0e1','00000000-0000-0000-0000-00000089b0c1','שירה "בת-אל" \ לוי'),
 ('00000000-0000-0000-0000-00000089b0e2','00000000-0000-0000-0000-00000089b0c1','ירושלים'),
 ('00000000-0000-0000-0000-00000089b0e3','00000000-0000-0000-0000-00000089b0c2','שירה "בת-אל" \ לוי');
INSERT INTO public.participations(run_id,profile_id,campaign_id) VALUES
 ('00000000-0000-0000-0000-00000089b0d1','00000000-0000-0000-0000-00000089b0e1','00000000-0000-0000-0000-00000089b0c1'),
 ('00000000-0000-0000-0000-00000089b0d1','00000000-0000-0000-0000-00000089b0e2','00000000-0000-0000-0000-00000089b0c1'),
 ('00000000-0000-0000-0000-00000089b0d2','00000000-0000-0000-0000-00000089b0e3','00000000-0000-0000-0000-00000089b0c2');
INSERT INTO public.gm_r72_quizzes(id,campaign_id,title,settings,questions,created_by) VALUES
 ('00000000-0000-0000-0000-00000089b0f1','00000000-0000-0000-0000-00000089b0c1','חידון','{}','[{"q":"?"}]','00000000-0000-0000-0000-00000089b0a1'),
 ('00000000-0000-0000-0000-00000089b0f2','00000000-0000-0000-0000-00000089b0c2','חידון','{}','[{"q":"?"}]','00000000-0000-0000-0000-00000089b0a3');
INSERT INTO public.gm_r72_runs(id,quiz_id,campaign_id,code,title,settings,questions,state,created_by,public_view) VALUES
 ('00000000-0000-0000-0000-0000000089b1','00000000-0000-0000-0000-00000089b0f1','00000000-0000-0000-0000-00000089b0c1','289001','חידון','{}','[{"q":"?"}]','QUESTION_OPEN','00000000-0000-0000-0000-00000089b0a1',
  jsonb_build_object('question',jsonb_build_object('text','מה בירת ישראל?','answers',jsonb_build_array('תל אביב','ירושלים')),
   'answered',jsonb_build_object('n',1,'recent',jsonb_build_array(jsonb_build_object('name','שירה "בת-אל" \ לוי','avatar','fox.1.2'))),
   'standings',jsonb_build_array(jsonb_build_object('name','שירה "בת-אל" \ לוי','rank',1),jsonb_build_object('name','ירושלים','rank',2)))),
 ('00000000-0000-0000-0000-0000000089b2','00000000-0000-0000-0000-00000089b0f2','00000000-0000-0000-0000-00000089b0c2','289002','חידון','{}','[{"q":"?"}]','LOBBY','00000000-0000-0000-0000-00000089b0a3',
  jsonb_build_object('standings',jsonb_build_array(jsonb_build_object('name','שירה "בת-אל" \ לוי','rank',1))));
INSERT INTO public.gm_r72_players(run_id,profile_id,campaign_run_id,name,avatar) VALUES
 ('00000000-0000-0000-0000-0000000089b1','00000000-0000-0000-0000-00000089b0e1','00000000-0000-0000-0000-00000089b0d1','שירה "בת-אל" \ לוי','fox.1.2'),
 ('00000000-0000-0000-0000-0000000089b1','00000000-0000-0000-0000-00000089b0e2','00000000-0000-0000-0000-00000089b0d1','ירושלים','owl.3.4'),
 ('00000000-0000-0000-0000-0000000089b2','00000000-0000-0000-0000-00000089b0e3','00000000-0000-0000-0000-00000089b0d2','שירה "בת-אל" \ לוי','cat.1.1');
DO $t$
DECLARE C uuid:='00000000-0000-0000-0000-00000089b0c1'; O uuid:='00000000-0000-0000-0000-00000089b0a1'; S uuid:='00000000-0000-0000-0000-00000089b0a2';
 P1 uuid:='00000000-0000-0000-0000-00000089b0e1'; P2 uuid:='00000000-0000-0000-0000-00000089b0e2'; nm text:='שירה "בת-אל" \ לוי'; pv jsonb; ok boolean;
BEGIN
 -- refused: a stranger
 ok:=false; BEGIN PERFORM public.gm_r63_admin(S,C,'remove-student',jsonb_build_object('profile_id',P1)); EXCEPTION WHEN insufficient_privilege THEN ok:=true; END;
 IF NOT ok THEN RAISE EXCEPTION 'R89 behaviour: a stranger removed a student'; END IF;
 IF (SELECT name FROM public.gm_r72_players WHERE profile_id=P1)<>nm THEN RAISE EXCEPTION 'R89 behaviour: a refused call changed the name'; END IF;
 IF has_function_privilege('service_role','public.gm_r63_erase(uuid,uuid,uuid)','EXECUTE') OR has_function_privilege('authenticated','public.gm_r63_erase(uuid,uuid,uuid)','EXECUTE') THEN
  RAISE EXCEPTION 'R89 behaviour: gm_r63_erase can be called directly'; END IF;
 -- positive: the name with a quote and a backslash, during a live question
 PERFORM public.gm_r63_admin(O,C,'remove-student',jsonb_build_object('profile_id',P1));
 IF EXISTS(SELECT 1 FROM public.gm_r72_players WHERE profile_id=P1 AND (name=nm OR NOT removed)) THEN RAISE EXCEPTION 'R89 behaviour: the player name stayed'; END IF;
 SELECT public_view INTO pv FROM public.gm_r72_runs WHERE code='289001';
 IF pv::text LIKE '%'||replace(to_jsonb(nm)::text,'\','\\')||'%' OR pv->'standings'->0->>'name'<>'תלמיד/ה שהוסר/ה' OR pv->'answered'->'recent'->0->>'name'<>'תלמיד/ה שהוסר/ה' THEN
  RAISE EXCEPTION 'R89 behaviour: the live snapshot kept the name: %',pv; END IF;
 IF public.gm_r72_public('289001')::text LIKE '%בת-אל%' THEN RAISE EXCEPTION 'R89 behaviour: the projector still shows the name'; END IF;
 IF (pv->'standings'->1->>'name')<>'ירושלים' THEN RAISE EXCEPTION 'R89 behaviour: another child changed'; END IF;
 -- refused: the same name in another campaign (another child) is untouched
 IF (SELECT name FROM public.gm_r72_players WHERE profile_id='00000000-0000-0000-0000-00000089b0e3')<>nm
  OR (SELECT public_view->'standings'->0->>'name' FROM public.gm_r72_runs WHERE code='289002')<>nm THEN RAISE EXCEPTION 'R89 behaviour: another campaign was changed'; END IF;
 -- boundary: removing "ירושלים" also replaces the answer "ירושלים" on the screen (whole-string match). Recorded, not failed.
 PERFORM public.gm_r63_erase(O,C,P2);
 SELECT public_view INTO pv FROM public.gm_r72_runs WHERE code='289001';
 IF pv->'question'->'answers'->>1<>'ירושלים' THEN
  RAISE NOTICE 'R89 finding: removing a child whose name equals an answer also replaced the answer on the screen (now: %)',pv->'question'->'answers'->>1; END IF;
 IF pv->'question'->>'text'<>'מה בירת ישראל?' THEN RAISE EXCEPTION 'R89 behaviour: the question text changed'; END IF;
 RAISE NOTICE 'R89 behaviour PASS';
END $t$;
ROLLBACK;
