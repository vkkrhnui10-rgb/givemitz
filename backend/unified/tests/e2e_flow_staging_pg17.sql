-- End-to-end server flow on givemitz-staging, ONE transaction, ROLLBACK at the end (no data kept).
-- Covers, through the same RPCs the Edge API calls (as service_role): signup (auth user fixture), wizard,
-- free campaign, participant join, report, manual approval, automatic approval (R39), public page/TV snapshot,
-- ranks (R46), personal goal (R48), double hour (R49, synthetic clock fixture like the R49 staging variant),
-- studio save/history (S47/R28, schema-1 history needs R53), team & permissions (S42). Not covered here: HTTP/Edge layer, UI, Turnstile, MFA.
BEGIN;
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES ('ce2e0000-0000-4000-8000-000000000001','e2e-owner@example.invalid',now()),('ce2e0000-0000-4000-8000-000000000002','e2e-guide@example.invalid',now()),('ce2e0000-0000-4000-8000-000000000003','e2e-stranger@example.invalid',now());
CREATE TEMP TABLE e2e(k text PRIMARY KEY, v uuid);
GRANT ALL ON e2e TO service_role;
SET ROLE service_role;
DO $$ DECLARE o uuid:='ce2e0000-0000-4000-8000-000000000001'; g uuid:='ce2e0000-0000-4000-8000-000000000002'; x uuid:='ce2e0000-0000-4000-8000-000000000003';
 c uuid; run uuid; ga uuid; gb uuid; mm uuid; ma uuid; pa uuid; pb uuid; s1 uuid; s2 uuid; j jsonb; snap jsonb; lv jsonb:='[{"name":"מתחיל","icon":"🌱","at":0},{"name":"אלוף","icon":"🏆","at":20}]';
 ta text:=repeat('a',64); tb text:=repeat('c',64); doc jsonb; did uuid:=gen_random_uuid();
BEGIN
 -- wizard: two groups, one manual task, one automatic task
 c:=public.gm_create_campaign_s39(o,'{"name":"E2E flow","org_kind":"youth","competition":"group","duration_hours":72,"start_mode":"now","theme_key":"happy","groups":[{"name":"A","color":"sky"},{"name":"B","color":"sun"}],"tasks":[{"kind":"good-deed","title":"Manual task","points":10,"repeat":"unlimited","approval":"MANUAL"},{"kind":"custom","title":"Auto task","points":5,"repeat":"unlimited","approval":"AUTO"}]}');
 SELECT id INTO ga FROM public.campaign_groups WHERE campaign_id=c AND name='A'; SELECT id INTO gb FROM public.campaign_groups WHERE campaign_id=c AND name='B';
 SELECT id INTO mm FROM public.missions WHERE campaign_id=c AND title='Manual task'; SELECT id INTO ma FROM public.missions WHERE campaign_id=c AND title='Auto task';
 IF (SELECT verify_mode FROM public.missions WHERE id=ma)<>'AUTO_TRUSTED' OR (SELECT verify_mode FROM public.missions WHERE id=mm)<>'MANUAL' THEN RAISE EXCEPTION 'wizard approval modes'; END IF;
 BEGIN PERFORM public.gm_admin_campaign_record(x,c); RAISE EXCEPTION 'stranger read campaign'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM public.gm_set_campaign_levels(o,c,lv);
 -- team: guide for group A with review permission
 PERFORM public.gm_s42_team(o,'invite',c,jsonb_build_object('email','e2e-guide@example.invalid','role','guide','group_id',ga,'permissions',jsonb_build_array('read','review','studio'),'token_hash',repeat('e',64)));
 PERFORM public.gm_s42_team(g,'accept',NULL,jsonb_build_object('token_hash',repeat('e',64)));
 -- free campaign starts (10 participants)
 run:=(public.gm_activate_free(o,c)->>'run_id')::uuid;
 IF (SELECT participant_limit FROM public.campaign_runs WHERE id=run)<>10 THEN RAISE EXCEPTION 'free limit'; END IF;
 -- participants join
 pa:=public.gm_enroll_with_recovery(c,run,'E2E Alpha',ga,ta,repeat('b',64));
 pb:=public.gm_enroll_with_recovery(c,run,'E2E Beta',gb,tb,repeat('d',64));
 -- automatic approval: scored at once through the same engine
 s2:=public.gm_submit(c,run,ma,pa,ta,gen_random_uuid(),1,'{"quantity":1}');
 IF (SELECT status FROM public.submissions WHERE id=s2)<>'APPROVED' OR (SELECT count(*) FROM public.score_ledger WHERE submission_id=s2)<>1 THEN RAISE EXCEPTION 'auto approval'; END IF;
 -- manual report: guide of group A sees and approves group A only
 s1:=public.gm_submit(c,run,mm,pa,ta,gen_random_uuid(),1,'{"quantity":1}');
 IF (SELECT status FROM public.submissions WHERE id=s1)<>'PENDING' THEN RAISE EXCEPTION 'manual stays pending'; END IF;
 j:=public.gm_s42_queue(g,c,NULL,NULL); IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(j) q WHERE q->>'id'=s1::text) THEN RAISE EXCEPTION 'guide queue'; END IF;
 PERFORM public.gm_approve(g,s1);
 IF (SELECT sum(amount) FROM public.gm_effective_score_ledger WHERE run_id=run AND profile_id=pa)<>15 THEN RAISE EXCEPTION 'score total'; END IF;
 -- personal goal (private)
 PERFORM public.gm_set_personal_goal(run,pa,ta,30);
 IF (public.gm_participant_progress(run,pa,ta)->>'goal')::int<>30 THEN RAISE EXCEPTION 'personal goal'; END IF;
 -- public page / TV snapshot: ranks, no aliases while hidden, no private goal
 snap:=public.gm_public_snapshot_payload_v2(c);
 IF snap->>'version'<>'2' OR snap->'campaign'->'levels'<>lv OR snap::text LIKE '%E2E Alpha%' OR snap->'totals'->>'points'<>'15' THEN RAISE EXCEPTION 'snapshot: %', snap->'totals'; END IF;
 -- studio: guide saves a flyer, history keeps versions, stranger refused
 doc:=$d${"schema":1,"type":"achievement","theme":"youth","format":"square","content":{"title":"E2E","headline":"E2E","footer":"כל מעשה נחשב","badge":""},"palette":{"bg":"#1427a5","accent":"#00d1e8"},"fontId":null,"numberFontId":null,"background":null,"logo":null,"layers":[{"id":"title","x":0.5,"y":0.12,"w":0.82,"h":0.075,"size":54,"color":"#ffffff","align":"center","weight":700,"visible":true},{"id":"headline","x":0.5,"y":0.26,"w":0.86,"h":0.13,"size":100,"color":"#ffffff","align":"center","weight":900,"visible":true},{"id":"value","x":0.5,"y":0.48,"w":0.88,"h":0.25,"size":240,"color":"#00d1e8","align":"center","weight":900,"visible":true},{"id":"unit","x":0.5,"y":0.65,"w":0.85,"h":0.085,"size":65,"color":"#ffffff","align":"center","weight":900,"visible":true},{"id":"second","x":0.5,"y":0.755,"w":0.82,"h":0.065,"size":49,"color":"#ffffff","align":"center","weight":900,"visible":true},{"id":"third","x":0.5,"y":0.83,"w":0.82,"h":0.065,"size":49,"color":"#ffffff","align":"center","weight":900,"visible":true},{"id":"footer","x":0.5,"y":0.93,"w":0.88,"h":0.07,"size":46,"color":"#ffffff","align":"center","weight":700,"visible":true},{"id":"badge","x":0.83,"y":0.07,"w":0.24,"h":0.055,"size":35,"color":"#00d1e8","align":"center","weight":900,"visible":true},{"id":"logo","x":0.14,"y":0.075,"w":0.17,"h":0.1,"size":40,"color":"#ffffff","align":"center","weight":900,"visible":true}]}$d$::jsonb;
 PERFORM public.gm_s47_document(g,c,'save',did,0,'E2E flyer',doc);
 PERFORM public.gm_s47_document(g,c,'save',did,1,'E2E flyer 2',doc);
 IF public.gm_s47_document(g,c,'get',did,NULL,NULL,NULL)->>'version'<>'2' THEN RAISE EXCEPTION 'studio save/readback'; END IF;
 -- Studio history for schema 1 (R53; was the KNOWN GAP of e2e_staging_2026-12-10): the UI's schema-1 flyer keeps its previous version.
 j:=public.gm_r28_studio_history_read(g,c,did,NULL);
 IF j->>'current_version'<>'2' OR jsonb_array_length(j->'revisions')<>1 OR j->'revisions'->0->>'version'<>'1' OR j->'revisions'->0->>'name'<>'E2E flyer' THEN RAISE EXCEPTION 'schema-1 history list: %', j; END IF;
 j:=public.gm_r28_studio_history_read(g,c,did,1);
 IF j->>'version'<>'1' OR j->'document'<>doc OR j->'document'->>'schema'<>'1' THEN RAISE EXCEPTION 'schema-1 history get'; END IF;
 BEGIN PERFORM public.gm_r28_studio_history_read(x,c,did,NULL); RAISE EXCEPTION 'stranger read flyer history'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.gm_r28_studio_history_read(g,c,did,2); RAISE EXCEPTION 'current version served as history'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN PERFORM public.gm_s47_document(x,c,'get',did,NULL,NULL,NULL); RAISE EXCEPTION 'stranger read flyer'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 -- double hour opens
 j:=public.gm_r49_double_hour(o,c,'start'); IF j->>'active'<>'true' THEN RAISE EXCEPTION 'double hour'; END IF;
 INSERT INTO e2e VALUES('c',c),('run',run),('mm',mm),('pb',pb);
 -- permissions revoked
 PERFORM public.gm_s42_team(o,'revoke',c,jsonb_build_object('user_id',g));
 BEGIN PERFORM public.gm_s42_queue(g,c,NULL,NULL); RAISE EXCEPTION 'revoked guide kept access'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
DO $$ BEGIN INSERT INTO e2e VALUES('s3',public.gm_submit((SELECT v FROM e2e WHERE k='c'),(SELECT v FROM e2e WHERE k='run'),(SELECT v FROM e2e WHERE k='mm'),(SELECT v FROM e2e WHERE k='pb'),repeat('c',64),gen_random_uuid(),1,'{"quantity":1}')); END $$;
RESET ROLE;
-- synthetic clock fixture (as in r49_double_hour_staging_pg17.sql): move the report into the open window
UPDATE public.submissions SET created_at=clock_timestamp() WHERE id=(SELECT v FROM e2e WHERE k='s3');
SET ROLE service_role;
DO $$ BEGIN
 PERFORM public.gm_approve('ce2e0000-0000-4000-8000-000000000001',(SELECT v FROM e2e WHERE k='s3'));
 IF (SELECT amount FROM public.score_ledger WHERE submission_id=(SELECT v FROM e2e WHERE k='s3'))<>20 THEN RAISE EXCEPTION 'double hour scoring'; END IF;
END $$;
RESET ROLE;
ROLLBACK;
SELECT 'e2e_flow_staging_pg17' AS file, (SELECT count(*) FROM auth.users) AS users_after, (SELECT count(*) FROM public.campaigns) AS campaigns_after;
