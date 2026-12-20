-- Disposable-PG acceptance for R82 (operator raffle inbox + read-only campaign view). Run after the full chain through R82. Prints PASS.
\set ON_ERROR_STOP 1
BEGIN;
INSERT INTO auth.users(id,email) VALUES ('00000000-0000-0000-0000-0000000082a1','owner82@test'),('00000000-0000-0000-0000-0000000082a2','op82@test'),('00000000-0000-0000-0000-0000000082a3','oldop82@test');
INSERT INTO public.gm_platform_operators(user_id,active) VALUES ('00000000-0000-0000-0000-0000000082a2',true),('00000000-0000-0000-0000-0000000082a3',false);
INSERT INTO public.organizations(id,owner_id,display_name) VALUES ('00000000-0000-0000-0000-0000000082b1','00000000-0000-0000-0000-0000000082a1','ארגון 82');
INSERT INTO public.campaigns(id,organization_id,slug,name,org_kind,status) VALUES
 ('00000000-0000-0000-0000-0000000082c1','00000000-0000-0000-0000-0000000082b1','test-r82a','מחכה לאישור','school','DRAFT'),
 ('00000000-0000-0000-0000-0000000082c2','00000000-0000-0000-0000-0000000082b1','test-r82b','בלי הגרלה','school','DRAFT'),
 ('00000000-0000-0000-0000-0000000082c3','00000000-0000-0000-0000-0000000082b1','test-r82c','פעיל','school','FREE_ACTIVE');
INSERT INTO public.gm_campaign_story(campaign_id,rules_text,updated_by) VALUES
 ('00000000-0000-0000-0000-0000000082c1',E'תקנון ההגרלה של הקמפיין.\nFINAL: אופניים | קסדה','00000000-0000-0000-0000-0000000082a1'),
 ('00000000-0000-0000-0000-0000000082c2','סתם חוקים בלי הגרלה','00000000-0000-0000-0000-0000000082a1');
INSERT INTO public.campaign_groups(id,campaign_id,name) VALUES ('00000000-0000-0000-0000-0000000082f1','00000000-0000-0000-0000-0000000082c3','א1');
INSERT INTO public.campaign_runs(id,campaign_id,mode,ends_at,participant_limit) VALUES ('00000000-0000-0000-0000-0000000082d1','00000000-0000-0000-0000-0000000082c3','TRIAL',now()+interval '30 days',100);
INSERT INTO public.participant_profiles(id,campaign_id,alias,group_id) VALUES ('00000000-0000-0000-0000-0000000082e1','00000000-0000-0000-0000-0000000082c3','נועה','00000000-0000-0000-0000-0000000082f1');
INSERT INTO public.participations(run_id,profile_id,campaign_id) VALUES ('00000000-0000-0000-0000-0000000082d1','00000000-0000-0000-0000-0000000082e1','00000000-0000-0000-0000-0000000082c3');
INSERT INTO public.missions(id,campaign_id,title,activity_key,points_per_step) VALUES ('00000000-0000-0000-0000-000000008281','00000000-0000-0000-0000-0000000082c3','קריאה','custom',10);
DO $t$ DECLARE w jsonb; v jsonb; n int; BEGIN
 w:=public.gm_r82_raffle_waiting('00000000-0000-0000-0000-0000000082a2');
 IF NOT (w->'rows') @> '[{"campaign_id":"00000000-0000-0000-0000-0000000082c1"}]' THEN RAISE EXCEPTION 'waiting list misses the raffle draft: %', w; END IF;
 IF (w->'rows') @> '[{"campaign_id":"00000000-0000-0000-0000-0000000082c2"}]' THEN RAISE EXCEPTION 'a campaign without a raffle plan is listed'; END IF;
 BEGIN PERFORM public.gm_r82_raffle_waiting('00000000-0000-0000-0000-0000000082a3'); RAISE EXCEPTION 'inactive operator allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.gm_r82_raffle_waiting('00000000-0000-0000-0000-0000000082a1'); RAISE EXCEPTION 'owner allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.gm_r82_operator_view('00000000-0000-0000-0000-0000000082a2','00000000-0000-0000-0000-0000000082c3','קצר'); RAISE EXCEPTION 'short reason allowed'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN PERFORM public.gm_r82_operator_view('00000000-0000-0000-0000-0000000082a1','00000000-0000-0000-0000-0000000082c3','פנייה של הלקוח'); RAISE EXCEPTION 'non-operator allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 SELECT count(*) INTO n FROM public.gm_operator_audit WHERE action='campaign.viewed';
 IF n<>0 THEN RAISE EXCEPTION 'refused views were audited: %',n; END IF;
 v:=public.gm_r82_operator_view('00000000-0000-0000-0000-0000000082a2','00000000-0000-0000-0000-0000000082c3','פנייה של הלקוח בטלפון');
 IF v->'campaign'->>'name'<>'פעיל' OR (v->'counts'->>'participants')::int<>1 OR jsonb_array_length(v->'tasks')<>1 OR v->'groups'->0->>'name'<>'א1' OR (v->'groups'->0->>'participants')::int<>1 THEN RAISE EXCEPTION 'view: %', v; END IF;
 IF v::text LIKE '%נועה%' OR v::text LIKE '%owner82@test%' THEN RAISE EXCEPTION 'view leaks a participant name or an e-mail'; END IF;
 IF (SELECT metadata->>'reason' FROM public.gm_operator_audit WHERE action='campaign.viewed' AND actor_id='00000000-0000-0000-0000-0000000082a2')<>'פנייה של הלקוח בטלפון' THEN RAISE EXCEPTION 'view not audited'; END IF;
 v:=public.gm_r82_operator_view('00000000-0000-0000-0000-0000000082a2','00000000-0000-0000-0000-0000000082c1','בדיקת תקנון ההגרלה');
 IF v->'run' <> 'null'::jsonb OR (v->'raffle'->>'rules_saved')::boolean IS NOT TRUE OR (v->'raffle'->>'approved')::boolean THEN RAISE EXCEPTION 'draft view: %', v; END IF;
 IF has_function_privilege('authenticated','public.gm_r82_operator_view(uuid,uuid,text)','EXECUTE') OR has_function_privilege('anon','public.gm_r82_raffle_waiting(uuid)','EXECUTE') THEN RAISE EXCEPTION 'client role can execute'; END IF;
 RAISE NOTICE 'R82 PASS';
END $t$;
ROLLBACK;
