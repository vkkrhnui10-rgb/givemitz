-- Disposable-PG acceptance for R89 (M8: "remove a student" also clears the live quiz copies of the name). Run after the full chain. Prints PASS.
-- Attack that must fail: after a student is removed, their full name stays in the quiz players list and in the public snapshot,
-- and the projector page (gm_r72_public, by the 6-digit game code) keeps showing it.
\set ON_ERROR_STOP 1
BEGIN;
INSERT INTO auth.users(id,email) VALUES ('00000000-0000-0000-0000-0000000089a1','owner89@test');
INSERT INTO public.organizations(id,owner_id,display_name) VALUES ('00000000-0000-0000-0000-0000000089b1','00000000-0000-0000-0000-0000000089a1','ארגון 89');
INSERT INTO public.campaigns(id,organization_id,slug,name,org_kind,status) VALUES ('00000000-0000-0000-0000-0000000089c1','00000000-0000-0000-0000-0000000089b1','test-r89','בדיקה 89','school','FREE_ACTIVE');
INSERT INTO public.campaign_runs(id,campaign_id,mode,ends_at,participant_limit) VALUES ('00000000-0000-0000-0000-0000000089d1','00000000-0000-0000-0000-0000000089c1','TRIAL',now()+interval '30 days',100);
INSERT INTO public.participant_profiles(id,campaign_id,alias) VALUES
 ('00000000-0000-0000-0000-0000000089e1','00000000-0000-0000-0000-0000000089c1','יעל כהן'),
 ('00000000-0000-0000-0000-0000000089e2','00000000-0000-0000-0000-0000000089c1','יעל');
INSERT INTO public.participations(run_id,profile_id,campaign_id) SELECT '00000000-0000-0000-0000-0000000089d1', id, campaign_id FROM public.participant_profiles WHERE campaign_id='00000000-0000-0000-0000-0000000089c1';
INSERT INTO public.gm_r72_quizzes(id,campaign_id,title,settings,questions,created_by) VALUES
 ('00000000-0000-0000-0000-0000000089f1','00000000-0000-0000-0000-0000000089c1','חידון','{}','[{"q":"?"}]','00000000-0000-0000-0000-0000000089a1');
-- a finished run (the projector shows it for 2 hours) and a run in the lobby
INSERT INTO public.gm_r72_runs(id,quiz_id,campaign_id,code,title,settings,questions,state,created_by,public_view) VALUES
 ('00000000-0000-0000-0000-000000008901','00000000-0000-0000-0000-0000000089f1','00000000-0000-0000-0000-0000000089c1','189001','חידון','{}','[{"q":"?"}]','COMPLETED','00000000-0000-0000-0000-0000000089a1',
  '{"podium":[{"name":"יעל כהן","score":900},{"name":"יעל","score":800}],"answered":{"n":2,"recent":[{"name":"יעל כהן","avatar":"fox.1.2"}]}}'),
 ('00000000-0000-0000-0000-000000008902','00000000-0000-0000-0000-0000000089f1','00000000-0000-0000-0000-0000000089c1','189002','חידון','{}','[{"q":"?"}]','LOBBY','00000000-0000-0000-0000-0000000089a1',
  '{"standings":[{"name":"יעל כהן","rank":1}]}');
INSERT INTO public.gm_r72_players(run_id,profile_id,campaign_run_id,name,avatar) VALUES
 ('00000000-0000-0000-0000-000000008901','00000000-0000-0000-0000-0000000089e1','00000000-0000-0000-0000-0000000089d1','יעל כהן','fox.1.2'),
 ('00000000-0000-0000-0000-000000008901','00000000-0000-0000-0000-0000000089e2','00000000-0000-0000-0000-0000000089d1','יעל','owl.3.4'),
 ('00000000-0000-0000-0000-000000008902','00000000-0000-0000-0000-0000000089e1','00000000-0000-0000-0000-0000000089d1','יעל כהן','fox.1.2');
COMMIT;

DO $t$
DECLARE C uuid:='00000000-0000-0000-0000-0000000089c1'; O uuid:='00000000-0000-0000-0000-0000000089a1';
 P1 uuid:='00000000-0000-0000-0000-0000000089e1'; P2 uuid:='00000000-0000-0000-0000-0000000089e2'; j jsonb; ok boolean;
BEGIN
 -- before: the projector shows the name in both runs
 IF public.gm_r72_public('189002')::text NOT LIKE '%יעל כהן%' OR public.gm_r72_public('189001')::text NOT LIKE '%יעל כהן%' THEN RAISE EXCEPTION 'fixture: name not shown'; END IF;
 j:=public.gm_r63_erase(O,C,P1);
 IF NOT (j->>'removed')::boolean THEN RAISE EXCEPTION 'erase: %',j; END IF;
 -- no copy of the name is left in the quiz tables
 IF EXISTS(SELECT 1 FROM public.gm_r72_players WHERE profile_id=P1 AND (name<>'תלמיד/ה שהוסר/ה' OR NOT removed)) THEN RAISE EXCEPTION 'player name kept'; END IF;
 IF EXISTS(SELECT 1 FROM public.gm_r72_runs WHERE campaign_id=C AND public_view::text LIKE '%"יעל כהן"%') THEN RAISE EXCEPTION 'public_view kept the name'; END IF;
 -- and the projector page shows none (lobby list and snapshot)
 IF public.gm_r72_public('189002')::text LIKE '%"יעל כהן"%' OR public.gm_r72_public('189001')::text LIKE '%"יעל כהן"%' THEN RAISE EXCEPTION 'projector still shows the name'; END IF;
 IF jsonb_array_length(public.gm_r72_public('189002')->'lobby')<>0 THEN RAISE EXCEPTION 'removed player still in the lobby'; END IF;
 -- another student with a name that is only part of it is untouched, and so are the scores
 IF (SELECT name FROM public.gm_r72_players WHERE profile_id=P2)<>'יעל' THEN RAISE EXCEPTION 'other player renamed'; END IF;
 IF (SELECT public_view->'podium'->1->>'name' FROM public.gm_r72_runs WHERE code='189001')<>'יעל' OR (SELECT public_view->'podium'->0->>'score' FROM public.gm_r72_runs WHERE code='189001')<>'900' THEN
  RAISE EXCEPTION 'other podium data changed: %',(SELECT public_view FROM public.gm_r72_runs WHERE code='189001'); END IF;
 -- (public_view keeps names only as whole "name" values: board, reactions, answered; see src/features/quiz/engine.ts publicView)
 -- removing again is harmless; an unknown student is refused (as before)
 PERFORM public.gm_r63_erase(O,C,P1);
 ok:=false; BEGIN PERFORM public.gm_r63_erase(O,C,gen_random_uuid()); EXCEPTION WHEN insufficient_privilege THEN ok:=true; END;
 IF NOT ok THEN RAISE EXCEPTION 'unknown student not refused'; END IF;
 RAISE NOTICE 'R89 PASS';
END $t$;
