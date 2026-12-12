-- R66 MCP tools: synthetic QA on a disposable cluster. BEGIN ... ROLLBACK. Prints R66_DB_QA_PASS.
BEGIN;
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES
 ('c66a0000-0000-4000-8000-000000000001','owner66@example.invalid',now()),('c66a0000-0000-4000-8000-000000000002','guide66@example.invalid',now()),
 ('c66a0000-0000-4000-8000-000000000003','other66@example.invalid',now()),('c66a0000-0000-4000-8000-000000000004','mgr66@example.invalid',now());
INSERT INTO auth.oauth_clients(id,registration_type,redirect_uris,grant_types,client_name,client_type,token_endpoint_auth_method)
 VALUES('c66b0000-0000-4000-8000-000000000001','manual','https://example.invalid/callback','authorization_code','R66 synthetic','public','none');
INSERT INTO auth.sessions(id,user_id,oauth_client_id,not_after) VALUES
 ('c66c0000-0000-4000-8000-000000000001','c66a0000-0000-4000-8000-000000000001','c66b0000-0000-4000-8000-000000000001',now()+interval '1 hour'),
 ('c66c0000-0000-4000-8000-000000000002','c66a0000-0000-4000-8000-000000000002','c66b0000-0000-4000-8000-000000000001',now()+interval '1 hour'),
 ('c66c0000-0000-4000-8000-000000000003','c66a0000-0000-4000-8000-000000000003','c66b0000-0000-4000-8000-000000000001',now()+interval '1 hour'),
 ('c66c0000-0000-4000-8000-000000000004','c66a0000-0000-4000-8000-000000000004','c66b0000-0000-4000-8000-000000000001',now()+interval '1 hour');
INSERT INTO auth.oauth_consents(id,user_id,client_id,scopes) SELECT gen_random_uuid(),u,'c66b0000-0000-4000-8000-000000000001','openid' FROM unnest(ARRAY[
 'c66a0000-0000-4000-8000-000000000001','c66a0000-0000-4000-8000-000000000002','c66a0000-0000-4000-8000-000000000003','c66a0000-0000-4000-8000-000000000004']::uuid[]) u;
CREATE TEMP TABLE r66(k text PRIMARY KEY, v uuid) ON COMMIT DROP;
GRANT ALL ON r66 TO service_role;

-- fixtures (as the platform): campaign with two groups, a guide (group A, read), a campaign-wide manager (read+missions)
DO $$ DECLARE o uuid:='c66a0000-0000-4000-8000-000000000001'; g uuid:='c66a0000-0000-4000-8000-000000000002'; f uuid:='c66a0000-0000-4000-8000-000000000003';
 mg uuid:='c66a0000-0000-4000-8000-000000000004'; c uuid; other uuid; r uuid; ga uuid; gb uuid; m uuid; pa uuid; pb uuid; sa uuid;
BEGIN
 c:=public.gm_create_campaign_s39(o,'{"name":"R66 QA","org_kind":"youth","competition":"group","duration_hours":48,"start_mode":"now","groups":[{"name":"A","color":"sky"},{"name":"B","color":"sun"}],"tasks":[{"kind":"custom","title":"QA task","points":2,"repeat":"unlimited"}]}');
 other:=public.gm_create_campaign_s39(f,'{"name":"Foreign R66","org_kind":"school","competition":"none","duration_hours":24,"start_mode":"now","tasks":[{"kind":"custom","title":"QA task","points":1,"repeat":"unlimited"}]}');
 SELECT id INTO ga FROM public.campaign_groups WHERE campaign_id=c AND name='A'; SELECT id INTO gb FROM public.campaign_groups WHERE campaign_id=c AND name='B'; SELECT id INTO m FROM public.missions WHERE campaign_id=c;
 INSERT INTO public.gm_campaign_staff(campaign_id,user_id,role,group_id,permissions,active) VALUES (c,g,'guide',ga,ARRAY['read','review'],true),(c,mg,'manager',NULL,ARRAY['read','missions'],true);
 UPDATE public.campaigns SET levels='[{"name":"מתחיל","icon":"🌱","at":0},{"name":"פעיל","icon":"⭐","at":10},{"name":"אלוף","icon":"🏆","at":30}]'::jsonb WHERE id=c;
 r:=(public.gm_activate_free(o,c)->>'run_id')::uuid;
 pa:=public.gm_enroll_with_recovery(c,r,'Private Alice',ga,repeat('b',64),repeat('c',64)); pb:=public.gm_enroll_with_recovery(c,r,'Private Bob',gb,repeat('d',64),repeat('e',64));
 sa:=public.gm_submit(c,r,m,pa,repeat('b',64),gen_random_uuid(),1,'{"quantity":1}'); PERFORM public.gm_approve(o,sa);
 PERFORM public.gm_submit(c,r,m,pb,repeat('d',64),gen_random_uuid(),2,'{"quantity":2}'); -- stays PENDING (group B)
 PERFORM public.gm_r56_box_save(o,c,NULL,NULL,'{"design":"gift","title":"QA box","rewards":[{"kind":"text","text":"SECRET-BOX-TEXT"}],"trigger":{"kind":"level","value":1}}');
 INSERT INTO r66 VALUES ('c',c),('other',other);
END $$;

SET LOCAL ROLE service_role;
DO $$ DECLARE o uuid:='c66a0000-0000-4000-8000-000000000001'; g uuid:='c66a0000-0000-4000-8000-000000000002'; f uuid:='c66a0000-0000-4000-8000-000000000003';
 mg uuid:='c66a0000-0000-4000-8000-000000000004'; cl uuid:='c66b0000-0000-4000-8000-000000000001';
 os uuid:='c66c0000-0000-4000-8000-000000000001'; gs uuid:='c66c0000-0000-4000-8000-000000000002'; fs uuid:='c66c0000-0000-4000-8000-000000000003'; ms uuid:='c66c0000-0000-4000-8000-000000000004';
 c uuid:=(SELECT v FROM r66 WHERE k='c'); other uuid:=(SELECT v FROM r66 WHERE k='other'); q jsonb; t text; rq uuid:=gen_random_uuid(); d1 uuid; d2 uuid;
BEGIN
 -- reads: owner / guide (group-pinned) / foreign / swapped session
 q:=public.gm_r66_mcp_call(o,cl,os,'capabilities',NULL,'{}',NULL); IF q->>'ok'<>'true' OR q->'data'->>'boxes'<>'true' THEN RAISE EXCEPTION 'caps %',q; END IF;
 q:=public.gm_r66_mcp_call(o,cl,os,'list_campaigns',NULL,'{}',NULL); IF q->>'ok'<>'true' OR jsonb_array_length(q->'data')<>1 THEN RAISE EXCEPTION 'legacy list %',q; END IF;
 q:=public.gm_r66_mcp_call(o,cl,os,'campaign_analytics',c,'{"days":14}',NULL);
 IF q->>'ok'<>'true' OR q->'data'->'totals'->>'participants'<>'2' OR q->'data' ? 'ranking_trend' THEN RAISE EXCEPTION 'owner analytics %',q; END IF;
 q:=public.gm_r66_mcp_call(g,cl,gs,'campaign_analytics',c,'{}',NULL);
 IF q->>'ok'<>'true' OR q->'data'->'totals'->>'participants'<>'1' OR q->'data'->'scope'->>'group_id' IS NULL THEN RAISE EXCEPTION 'guide analytics not pinned %',q; END IF;
 q:=public.gm_r66_mcp_call(o,cl,os,'pending_reviews_count',c,'{}',NULL); IF q->'data'->>'pending'<>'1' THEN RAISE EXCEPTION 'owner pending %',q; END IF;
 q:=public.gm_r66_mcp_call(g,cl,gs,'pending_reviews_count',c,'{}',NULL); IF q->'data'->>'pending'<>'0' THEN RAISE EXCEPTION 'guide sees other group pending %',q; END IF;
 FOREACH t IN ARRAY ARRAY['campaign_rules','campaign_tasks','campaign_levels','shop_orders_pending','boxes_overview','campaign_summary','draft_message'] LOOP
  q:=public.gm_r66_mcp_call(o,cl,os,t,c,'{}',NULL); IF q->>'ok'<>'true' THEN RAISE EXCEPTION 'owner % %',t,q; END IF;
  IF q::text ~ '(Private|SECRET-BOX-TEXT|bbbbbbbbbbbb|cccccccccccc)' THEN RAISE EXCEPTION 'leak in %: %',t,q; END IF;
 END LOOP;
 q:=public.gm_r66_mcp_call(o,cl,os,'campaign_levels',c,'{}',NULL); IF jsonb_array_length(q->'data'->'levels')<>3 THEN RAISE EXCEPTION 'levels %',q; END IF;
 q:=public.gm_r66_mcp_call(o,cl,os,'boxes_overview',c,'{}',NULL); IF q->'data'->>'total'<>'1' OR q->'data'->'boxes'->0->'reward_kinds'<>'["text"]'::jsonb OR q::text LIKE '%codes%' THEN RAISE EXCEPTION 'boxes %',q; END IF;
 q:=public.gm_r66_mcp_call(o,cl,os,'automation_rules',c,'{}',NULL); IF q->>'ok'<>'true' OR q->'data'->>'external_send'<>'false' THEN RAISE EXCEPTION 'automations %',q; END IF;
 q:=public.gm_r66_mcp_call(g,cl,gs,'automation_rules',c,'{}',NULL); IF q->>'code'<>'forbidden' THEN RAISE EXCEPTION 'guide automations %',q; END IF;
 q:=public.gm_r66_mcp_call(o,cl,os,'campaign_analytics',other,'{}',NULL); IF q->>'code'<>'forbidden' THEN RAISE EXCEPTION 'foreign read %',q; END IF;
 q:=public.gm_r66_mcp_call(g,cl,os,'list_campaigns',NULL,'{}',NULL); IF q->>'code'<>'unauthorized' THEN RAISE EXCEPTION 'swapped session %',q; END IF;
 q:=public.gm_r66_mcp_call(o,cl,os,'delete_campaign',c,'{}',NULL); IF q->>'code'<>'invalid' THEN RAISE EXCEPTION 'unknown tool %',q; END IF;
 q:=public.gm_r66_mcp_call(o,cl,os,'campaign_analytics',c,'{"days":3}',NULL); IF q->>'code'<>'invalid' THEN RAISE EXCEPTION 'days %',q; END IF;

 -- draft context: edit right of the app screen
 q:=public.gm_r66_mcp_call(o,cl,os,'suggest_automations',c,'{}',NULL); IF q->>'ok'<>'true' OR q->'data'->'blueprint'->>'name'<>'R66 QA' THEN RAISE EXCEPTION 'ctx %',q; END IF;
 q:=public.gm_r66_mcp_call(o,cl,os,'draft_whatsapp_pack',c,'{}',NULL); IF q->'data'->'message_facts'->>'name'<>'R66 QA' THEN RAISE EXCEPTION 'ctx facts %',q; END IF;
 q:=public.gm_r66_mcp_call(g,cl,gs,'suggest_automations',c,'{}',NULL); IF q->>'code'<>'forbidden' THEN RAISE EXCEPTION 'guide ctx %',q; END IF;
 q:=public.gm_r66_mcp_call(mg,cl,ms,'suggest_automations',c,'{}',NULL); IF q->>'ok'<>'true' THEN RAISE EXCEPTION 'manager ctx %',q; END IF;
 q:=public.gm_r66_mcp_call(mg,cl,ms,'suggest_boxes',c,'{}',NULL); IF q->>'code'<>'forbidden' THEN RAISE EXCEPTION 'manager boxes ctx %',q; END IF;
 q:=public.gm_r66_mcp_call(o,cl,os,'generate_campaign_draft',NULL,'{}',NULL); IF q->>'code'<>'invalid' THEN RAISE EXCEPTION 'campaign ctx %',q; END IF;

 -- draft save: idempotent, kind-checked, no granting/publishing actions
 q:=public.gm_r66_mcp_draft_save(o,cl,os,'suggest_automations',c,rq,'אוטומציות מוצעות','4 כללים',
   '{"rules":[{"key":"opening","title":"באנר","why":"x","rule":{"name":"באנר פתיחה","trigger":"campaign_start","triggerParams":{"after_minutes":0},"action":"show_banner","actionParams":{"text":"התחלנו","hours":24}}}]}','');
 IF q->>'ok'<>'true' OR q->'data'->>'replayed'<>'false' THEN RAISE EXCEPTION 'save %',q; END IF; d1:=(q->'data'->>'draft_id')::uuid;
 q:=public.gm_r66_mcp_draft_save(o,cl,os,'suggest_automations',c,rq,'אחר','',
   '{"rules":[{"rule":{"trigger":"campaign_start","action":"show_banner"}}]}','');
 IF q->'data'->>'replayed'<>'true' OR (q->'data'->>'draft_id')::uuid<>d1 THEN RAISE EXCEPTION 'replay %',q; END IF;
 q:=public.gm_r66_mcp_draft_save(o,cl,os,'suggest_automations',c,gen_random_uuid(),'x','','{"rules":[{"rule":{"trigger":"participant_joined","action":"grant_bonus"}}]}','');
 IF q->>'code'<>'invalid' THEN RAISE EXCEPTION 'grant allowed %',q; END IF;
 q:=public.gm_r66_mcp_draft_save(o,cl,os,'suggest_automations',c,gen_random_uuid(),'x','','{"rules":[{"rule":{"trigger":"campaign_start","action":"publish_message"}}]}','');
 IF q->>'code'<>'invalid' THEN RAISE EXCEPTION 'publish allowed %',q; END IF;
 q:=public.gm_r66_mcp_draft_save(o,cl,os,'draft_flyer_brief',c,gen_random_uuid(),'פלייר','','{"briefs":[{"headline":"see https://evil.example"}]}','');
 IF q->>'code'<>'invalid' THEN RAISE EXCEPTION 'link allowed %',q; END IF;
 q:=public.gm_r66_mcp_draft_save(g,cl,gs,'suggest_boxes',c,gen_random_uuid(),'x','','{"plan":{"items":[{"level":1,"reveal":"message"}]}}','');
 IF q->>'code'<>'forbidden' THEN RAISE EXCEPTION 'guide boxes save %',q; END IF;
 q:=public.gm_r66_mcp_draft_save(o,cl,os,'suggest_boxes',c,gen_random_uuid(),'קופסאות','','{"plan":{"schema":1,"applied":false,"unlockBy":"level","items":[{"level":1,"levelName":"פעיל","title":"תיבה","reveal":"badge","content":"תג"}]}}','');
 IF q->>'ok'<>'true' THEN RAISE EXCEPTION 'boxes save %',q; END IF; d2:=(q->'data'->>'draft_id')::uuid;
 q:=public.gm_r66_mcp_draft_save(o,cl,os,'generate_campaign_draft',NULL,gen_random_uuid(),'מבצע חנוכה','','{"blueprint":{"schema":1,"name":"מבצע חנוכה","tasks":[{"title":"מעשה"}]}}','מבצע חנוכה לסניף');
 IF q->>'ok'<>'true' THEN RAISE EXCEPTION 'campaign save %',q; END IF; INSERT INTO r66 VALUES ('cd',(q->'data'->>'draft_id')::uuid);
 q:=public.gm_r66_mcp_draft_save(o,cl,os,'generate_campaign_draft',c,gen_random_uuid(),'x','','{"blueprint":{"schema":1,"name":"x","tasks":[{}]}}','');
 IF q->>'code'<>'invalid' THEN RAISE EXCEPTION 'campaign draft bound to campaign %',q; END IF;
 q:=public.gm_r66_mcp_draft_save(f,cl,fs,'suggest_automations',c,gen_random_uuid(),'x','','{"rules":[{"rule":{"trigger":"campaign_start","action":"show_banner"}}]}','');
 IF q->>'code'<>'forbidden' THEN RAISE EXCEPTION 'foreign save %',q; END IF;
 INSERT INTO r66 VALUES ('d1',d1),('d2',d2);

 -- app inbox
 q:=public.gm_r66_drafts_list(o,c); IF jsonb_array_length(q->'drafts')<>2 THEN RAISE EXCEPTION 'owner inbox %',q; END IF;
 q:=public.gm_r66_drafts_list(mg,c); IF jsonb_array_length(q->'drafts')<>1 OR q->'drafts'->0->>'kind'<>'automations' THEN RAISE EXCEPTION 'manager inbox (boxes are owner only) %',q; END IF;
 BEGIN PERFORM public.gm_r66_drafts_list(g,c); RAISE EXCEPTION 'guide inbox' USING errcode='55000'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 q:=public.gm_r66_drafts_list(o,NULL); IF jsonb_array_length(q->'drafts')<>1 OR q->'drafts'->0->>'kind'<>'campaign' THEN RAISE EXCEPTION 'account inbox %',q; END IF;
 q:=public.gm_r66_drafts_list(f,NULL); IF jsonb_array_length(q->'drafts')<>0 THEN RAISE EXCEPTION 'foreign account inbox %',q; END IF;
 q:=public.gm_r66_draft_decide(mg,d1,'applied',NULL); IF q->>'status'<>'applied' OR q->>'changed'<>'true' THEN RAISE EXCEPTION 'decide %',q; END IF;
 q:=public.gm_r66_draft_decide(o,d1,'applied',NULL); IF q->>'changed'<>'false' THEN RAISE EXCEPTION 'decide twice %',q; END IF;
 BEGIN PERFORM public.gm_r66_draft_decide(o,d1,'dismissed',NULL); RAISE EXCEPTION 'reopened' USING errcode='55000'; EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN PERFORM public.gm_r66_draft_decide(mg,d2,'dismissed',NULL); RAISE EXCEPTION 'manager decided boxes' USING errcode='55000'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.gm_r66_draft_decide(f,d2,'dismissed',NULL); RAISE EXCEPTION 'foreign decide' USING errcode='55000'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.gm_r66_draft_decide(o,(SELECT v FROM r66 WHERE k='cd'),'applied',other); RAISE EXCEPTION 'foreign ref' USING errcode='55000'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 q:=public.gm_r66_draft_decide(o,d2,'dismissed',NULL); IF q->>'status'<>'dismissed' THEN RAISE EXCEPTION 'dismiss %',q; END IF;
END $$;
RESET ROLE;

-- audit: every call above is in gm_r66_mcp_calls (including refusals); drafts in audit_events; nothing granted/sent
DO $$ DECLARE c uuid:=(SELECT v FROM r66 WHERE k='c'); n int; BEGIN
 SELECT count(*) INTO n FROM public.gm_r66_mcp_calls; IF n<35 THEN RAISE EXCEPTION 'audit rows %',n; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.gm_r66_mcp_calls WHERE outcome='forbidden' AND tool='automation_rules')
  OR NOT EXISTS(SELECT 1 FROM public.gm_r66_mcp_calls WHERE outcome='unauthorized') OR NOT EXISTS(SELECT 1 FROM public.gm_r66_mcp_calls WHERE outcome='invalid' AND phase='save') THEN
  RAISE EXCEPTION 'refusals not audited'; END IF;
 IF (SELECT count(*) FROM public.audit_events WHERE campaign_id=c AND action='mcp.draft.created')<>2 OR NOT EXISTS(SELECT 1 FROM public.audit_events WHERE action='mcp.draft.applied') THEN
  RAISE EXCEPTION 'audit_events'; END IF;
 IF EXISTS(SELECT 1 FROM public.gm_r58_rules WHERE campaign_id=c) OR (SELECT count(*) FROM public.gm_r56_boxes WHERE campaign_id=c)<>1 THEN RAISE EXCEPTION 'a draft acted'; END IF;
 -- rate limit: 60 calls / 5 min per user (refused calls do not count); 10 drafts / 10 min
 INSERT INTO public.gm_r66_mcp_calls(actor_id,client_id,session_id,tool,phase,outcome,created_at)
  SELECT 'c66a0000-0000-4000-8000-000000000004','c66b0000-0000-4000-8000-000000000001','c66c0000-0000-4000-8000-000000000004','campaign_rules','call','ok',clock_timestamp()-interval '1 minute' FROM generate_series(1,60);
 INSERT INTO public.gm_r66_mcp_calls(actor_id,client_id,session_id,tool,phase,outcome,created_at)
  SELECT 'c66a0000-0000-4000-8000-000000000001','c66b0000-0000-4000-8000-000000000001','c66c0000-0000-4000-8000-000000000001','suggest_automations','save','ok',clock_timestamp()-interval '2 minutes' FROM generate_series(1,10);
END $$;
SET LOCAL ROLE service_role;
DO $$ DECLARE c uuid:=(SELECT v FROM r66 WHERE k='c'); q jsonb; BEGIN
 q:=public.gm_r66_mcp_call('c66a0000-0000-4000-8000-000000000004','c66b0000-0000-4000-8000-000000000001','c66c0000-0000-4000-8000-000000000004','campaign_rules',c,'{}',NULL);
 IF q->>'code'<>'limited' OR (q->>'retry_after')::int NOT BETWEEN 1 AND 300 THEN RAISE EXCEPTION 'call limit %',q; END IF;
 q:=public.gm_r66_mcp_call('c66a0000-0000-4000-8000-000000000001','c66b0000-0000-4000-8000-000000000001','c66c0000-0000-4000-8000-000000000001','campaign_rules',c,'{}',NULL);
 IF q->>'ok'<>'true' THEN RAISE EXCEPTION 'other user limited %',q; END IF;
 q:=public.gm_r66_mcp_draft_save('c66a0000-0000-4000-8000-000000000001','c66b0000-0000-4000-8000-000000000001','c66c0000-0000-4000-8000-000000000001','draft_flyer_brief',c,gen_random_uuid(),'פלייר','','{"briefs":[{"headline":"x"}]}','');
 IF q->>'code'<>'limited' OR (q->>'retry_after')::int NOT BETWEEN 1 AND 600 THEN RAISE EXCEPTION 'draft limit %',q; END IF;
 -- a replay of an existing request is still answered while limited? no: replay is checked first (idempotent answers never spend a slot)
 q:=public.gm_r66_mcp_draft_save('c66a0000-0000-4000-8000-000000000001','c66b0000-0000-4000-8000-000000000001','c66c0000-0000-4000-8000-000000000001','suggest_boxes',c,
   (SELECT request_id FROM public.gm_r66_mcp_drafts WHERE id=(SELECT v FROM r66 WHERE k='d2')),'x','','{"plan":{"items":[{"level":1,"reveal":"message"}]}}','');
 IF q->'data'->>'replayed'<>'true' THEN RAISE EXCEPTION 'replay while limited %',q; END IF;
 IF has_function_privilege('authenticated','public.gm_r66_mcp_call(uuid,uuid,uuid,text,uuid,jsonb,uuid)','EXECUTE')
  OR has_function_privilege('anon','public.gm_r66_draft_decide(uuid,uuid,text,uuid)','EXECUTE')
  OR has_function_privilege('service_role','public.gm_r66_context(uuid,uuid,uuid,text,uuid)','EXECUTE') THEN RAISE EXCEPTION 'grants'; END IF;
END $$;
RESET ROLE;
-- revoked consent: every entry refuses
UPDATE auth.oauth_consents SET revoked_at=clock_timestamp() WHERE user_id='c66a0000-0000-4000-8000-000000000001';
SET LOCAL ROLE service_role;
DO $$ DECLARE q jsonb; BEGIN
 q:=public.gm_r66_mcp_call('c66a0000-0000-4000-8000-000000000001','c66b0000-0000-4000-8000-000000000001','c66c0000-0000-4000-8000-000000000001','list_campaigns',NULL,'{}',NULL);
 IF q->>'code'<>'unauthorized' THEN RAISE EXCEPTION 'revoked consent read %',q; END IF;
 q:=public.gm_r66_mcp_draft_save('c66a0000-0000-4000-8000-000000000001','c66b0000-0000-4000-8000-000000000001','c66c0000-0000-4000-8000-000000000001','generate_campaign_draft',NULL,gen_random_uuid(),'x','','{"blueprint":{"schema":1,"name":"x","tasks":[{}]}}','');
 IF q->>'code'<>'unauthorized' THEN RAISE EXCEPTION 'revoked consent save %',q; END IF;
END $$;
RESET ROLE;
SELECT 'R66_DB_QA_PASS';
ROLLBACK;
