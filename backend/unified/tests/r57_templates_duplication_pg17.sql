-- R57 (generator plan, owner templates, advanced duplication). DISPOSABLE PG ONLY, after all base migrations and
-- candidates through R57. Rolled back. Checks: owner isolation, no PII / staff / participant / score copy, schedule re-base
-- by days (wall clock kept), idempotent receipts, audit rows, plan double hours through R33, template validation and limits.
\set ON_ERROR_STOP on
BEGIN;
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES ('c5700000-0000-4000-8000-000000000001','r57owner@example.invalid',now()),
 ('c5700000-0000-4000-8000-000000000002','r57stranger@example.invalid',now()),('c5700000-0000-4000-8000-000000000003','r57staff@example.invalid',now());
SET LOCAL ROLE service_role;
DO $qa$ DECLARE o uuid:='c5700000-0000-4000-8000-000000000001'; x uuid:='c5700000-0000-4000-8000-000000000002'; st uuid:='c5700000-0000-4000-8000-000000000003';
 c uuid; n uuid; n2 uuid; r uuid; ms uuid; mq uuid; mf uuid; ma uuid; pa uuid; pb uuid; s uuid; j jsonb; k jsonb; v int; tz text; today date; tpl uuid:=gen_random_uuid(); tpl2 uuid:=gen_random_uuid();
 req uuid:=gen_random_uuid(); req2 uuid:=gen_random_uuid(); sched timestamptz; fs timestamptz; fe timestamptz; w1s timestamptz; w1e timestamptz; t text; i int;
 bp jsonb:='{"schema":1,"source":"rules","name":"מבצע חנוכה","days":8,"tasks":[{"key":"t1","kind":"torah","title":"חצי שעה לימוד","points":20,"repeat":"daily","dailyLimit":2,"approval":"auto"}],"groups":[{"name":"שבט יהודה","color":"spark"}],"rules":"תקנון קצר"}';
 plan jsonb; fullc jsonb:='{"tasks":true,"groups":true,"points":true,"rules":true,"levels":true,"goals":true,"gamification":true,"prizes":true,"shop":true,"design":true,"flyers":true,"messages":true,"boxes":true}';
BEGIN
 -- ---------- source campaign (DRAFT): tasks, groups, levels, story, modules, quiz, scheduled task, double hours, shop, brand, plan
 c:=public.gm_create_campaign_s39(o,'{"name":"R57 מקור","org_kind":"youth","competition":"both","theme_key":"night","duration_hours":72,"start_mode":"now","goal":{"label":"נרות של טוב","target":2000},"groups":[{"name":"שבט יהודה","color":"spark"},{"name":"שבט לוי","color":"sky"},{"name":"שבט דן","color":"coral"}],"tasks":[{"kind":"torah","title":"חצי שעה לימוד","points":20,"repeat":"daily","daily_limit":2,"approval":"AUTO"},{"kind":"custom","title":"האתגר של היום","points":40,"repeat":"daily","daily_limit":1,"special":true},{"kind":"quiz","title":"חידון חנוכה","points":30,"repeat":"once"},{"kind":"custom","title":"משימת בזק","points":50,"repeat":"once"},{"kind":"good-deed","title":"מעשה טוב מתוזמן","points":15,"repeat":"unlimited"}],"description":"מבצע חנוכה לסניף"}');
 SELECT timezone INTO tz FROM public.campaigns WHERE id=c; today:=(clock_timestamp() AT TIME ZONE tz)::date;
 SELECT id INTO ms FROM public.missions WHERE campaign_id=c AND title='מעשה טוב מתוזמן'; SELECT id INTO mq FROM public.missions WHERE campaign_id=c AND title='חידון חנוכה';
 SELECT id INTO mf FROM public.missions WHERE campaign_id=c AND title='משימת בזק'; SELECT id INTO ma FROM public.missions WHERE campaign_id=c AND title='חצי שעה לימוד';
 sched:=((today+2)::timestamp+interval '9 hours') AT TIME ZONE tz;
 SELECT version INTO v FROM public.missions WHERE id=ms; PERFORM public.gm_save_mission_s39(o,c,ms,v,jsonb_build_object('scheduled_from',to_char(sched AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')));
 SELECT version INTO v FROM public.missions WHERE id=mq; PERFORM public.gm_r54_quiz(o,c,'save',mq,v,'["א","ב","ג"]','ב');
 fs:=date_trunc('minute',clock_timestamp())+interval '1 hour'; fe:=fs+interval '2 hours';
 SELECT version INTO v FROM public.missions WHERE id=mf; PERFORM public.gm_r54_flash_window(o,c,mf,v,fs,fe);
 PERFORM public.gm_set_campaign_levels(o,c,'[{"name":"ניצוץ","icon":"✨","at":0},{"name":"נר","icon":"🕯️","at":100},{"name":"אבוקה","icon":"🔥","at":300}]');
 PERFORM public.gm_set_campaign_story(o,c,'{"rules":"מדווחים בכנות. המדריך מאשר.","prizes":[{"title":"פרס לשבט המנצח","description":"מסיבת חנוכה"}]}');
 PERFORM public.gm_set_campaign_modules(o,c,'{"big_screen_mode":true,"campaign_rules":true,"leader_change_alert":true}');
 PERFORM public.gm_r54_set_daily_challenge(o,c,true);
 PERFORM public.gm_set_campaign_personal_goal(o,c,false);
 PERFORM public.gm_r30_owner(o,c,'toggle','{"enabled":true,"version":0}');
 PERFORM public.gm_r30_owner(o,c,'save-item',jsonb_build_object('id',gen_random_uuid(),'version',0,'name','מחזיק מפתחות','description','מהסניף','points',100,'stock',5,'active',true));
 PERFORM public.gm_s48_brand(o,c,'save',0,'{"schema":1,"theme":"night","palette":{"bg":"#0B1E4B","accent":"#F5B82E"},"fontId":null,"numberFontId":null,"logo":null,"background":null}');

 -- plan: owner only, plain text only, versioned; double hours go through R33 while DRAFT
 w1s:=((today+1)::timestamp+interval '18 hours') AT TIME ZONE tz; w1e:=w1s+interval '1 hour';
 plan:=jsonb_build_object('schema',1,'source','rules','occasion','hanukkah','boxes',jsonb_build_object('schema',1,'unlockBy','level','items','[{"level":1,"title":"תיבה"}]'::jsonb),
  'messages',jsonb_build_object('opening','יוצאים לדרך! [קישור לקמפיין]','daily','[{"day":1,"text":"יום ראשון"}]'::jsonb),'flyers','[{"kind":"opening","headline":"אור השבטים"}]'::jsonb,
  'certificate',jsonb_build_object('title','תעודת השתתפות'),'double_hours',jsonb_build_array(jsonb_build_object('starts_at',to_char(w1s AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),'ends_at',to_char(w1e AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))));
 BEGIN PERFORM public.gm_r57_plan(x,c,'save',0,plan); RAISE EXCEPTION 'stranger saved plan' USING errcode='55000'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.gm_r57_plan(x,c,'read',0,NULL); RAISE EXCEPTION 'stranger read plan' USING errcode='55000'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 FOREACH t IN ARRAY ARRAY['{"schema":1,"messages":{"opening":"https://evil.example"}}','{"schema":1,"messages":{"opening":"<b>x</b>"}}','{"schema":1,"notes":["write to a@b.co"]}','{"schema":2}','{"schema":1,"secret":1}'] LOOP
  BEGIN PERFORM public.gm_r57_plan(o,c,'save',0,t::jsonb); RAISE EXCEPTION 'invalid plan accepted: %',t USING errcode='55000'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 END LOOP;
 j:=public.gm_r57_plan(o,c,'save',0,plan);
 IF j->>'version'<>'1' OR j->>'double_hours'<>'applied' THEN RAISE EXCEPTION 'plan save: %',j; END IF;
 IF (SELECT windows FROM public.gm_r33_bonus_windows WHERE campaign_id=c)<>plan->'double_hours' THEN RAISE EXCEPTION 'double hours not applied through R33'; END IF;
 IF public.gm_r57_plan(o,c,'save',0,plan)->>'changed'<>'false' THEN RAISE EXCEPTION 'plan replay wrote'; END IF;
 BEGIN PERFORM public.gm_r57_plan(o,c,'save',0,plan||'{"notes":["x"]}'); RAISE EXCEPTION 'stale plan version accepted' USING errcode='55000'; EXCEPTION WHEN unique_violation THEN NULL; END;
 IF public.gm_r57_plan(o,c,'read',0,NULL)->'plan'<>plan THEN RAISE EXCEPTION 'plan read back'; END IF;
 IF (SELECT count(*) FROM public.audit_events WHERE campaign_id=c AND action='campaign.plan.saved')<>1 THEN RAISE EXCEPTION 'plan audit'; END IF;

 -- ---------- activity on the source: run, participants, approved reports, staff, an invite
 r:=(public.gm_activate_free(o,c)->>'run_id')::uuid;
 pa:=public.gm_enroll_with_recovery(c,r,'ילד פרטי אלפא',(SELECT id FROM public.campaign_groups WHERE campaign_id=c AND name='שבט יהודה'),repeat('a',64),repeat('d',64));
 pb:=public.gm_enroll_with_recovery(c,r,'ילדה פרטית בטא',(SELECT id FROM public.campaign_groups WHERE campaign_id=c AND name='שבט לוי'),repeat('b',64),repeat('e',64));
 s:=public.gm_submit(c,r,ma,pa,repeat('a',64),gen_random_uuid(),1,'{"quantity":1}'); PERFORM public.gm_approve(o,s);
 INSERT INTO public.gm_campaign_staff(campaign_id,user_id,role,permissions) VALUES(c,st,'manager',ARRAY['read']);
 INSERT INTO public.gm_staff_invites(campaign_id,email,token_hash,role,permissions) VALUES(c,'invitee-private@example.invalid',repeat('9',64),'viewer',ARRAY['read']);
 IF (SELECT count(*) FROM public.score_ledger WHERE campaign_id=c)=0 THEN RAISE EXCEPTION 'fixture has no score'; END IF;
 -- after activation the plan can still change, but double hours are frozen (R33 rule)
 IF public.gm_r57_plan(o,c,'save',1,plan||'{"double_hours":[]}')->>'double_hours'<>'frozen' THEN RAISE EXCEPTION 'double hours must be frozen once running'; END IF;
 PERFORM public.gm_r57_plan(o,c,'save',2,plan);

 -- ---------- duplicate preview: owner only, reports only present components
 BEGIN PERFORM public.gm_r57_duplicate_preview(x,c); RAISE EXCEPTION 'stranger preview' USING errcode='55000'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.gm_r57_duplicate_preview(st,c); RAISE EXCEPTION 'staff preview' USING errcode='55000'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 j:=public.gm_r57_duplicate_preview(o,c);
 IF (j->'components'->'tasks'->>'count')::int<>5 OR (j->'components'->'tasks'->>'quiz')::int<>1 OR (j->'components'->'tasks'->>'flash')::int<>1 OR (j->'components'->'tasks'->>'scheduled')::int<2
  OR (j->'components'->'groups'->>'count')::int<>3 OR (j->'components'->'levels'->>'count')::int<>3 OR (j->'components'->'shop'->>'count')::int<>1
  OR (j->'components'->'automations'->>'present')::boolean OR NOT (j->'components'->'boxes'->>'present')::boolean OR NOT (j->'never_copied') ? 'staff' THEN RAISE EXCEPTION 'preview: %',j; END IF;

 -- ---------- duplication refusals
 BEGIN PERFORM public.gm_r57_duplicate_campaign(x,c,gen_random_uuid(),'{}'); RAISE EXCEPTION 'stranger duplicated' USING errcode='55000'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.gm_r57_duplicate_campaign(st,c,gen_random_uuid(),'{}'); RAISE EXCEPTION 'staff duplicated' USING errcode='55000'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.gm_r57_duplicate_campaign(o,c,gen_random_uuid(),'{"staff":true}'); RAISE EXCEPTION 'staff copy accepted' USING errcode='55000'; EXCEPTION WHEN feature_not_supported THEN NULL; END;
 BEGIN PERFORM public.gm_r57_duplicate_campaign(o,c,gen_random_uuid(),'{"participants":true}'); RAISE EXCEPTION 'participant copy accepted' USING errcode='55000'; EXCEPTION WHEN feature_not_supported THEN NULL; END;
 BEGIN PERFORM public.gm_r57_duplicate_campaign(o,c,gen_random_uuid(),'{"components":{"staff":true}}'); RAISE EXCEPTION 'unknown component accepted' USING errcode='55000'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN PERFORM public.gm_r57_duplicate_campaign(o,c,gen_random_uuid(),jsonb_build_object('start',(today-1)::text)); RAISE EXCEPTION 'past start accepted' USING errcode='55000'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN PERFORM public.gm_r57_duplicate_campaign(o,c,gen_random_uuid(),'{"name":"<b>x</b>"}'); RAISE EXCEPTION 'markup name accepted' USING errcode='55000'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;

 -- ---------- full duplicate, new start in 10 days
 j:=public.gm_r57_duplicate_campaign(o,c,req,jsonb_build_object('name','R57 עותק','start',(today+10)::text,'components',fullc));
 n:=(j->>'campaign_id')::uuid;
 IF n IS NULL OR n=c OR (j->>'replayed')::boolean THEN RAISE EXCEPTION 'duplicate: %',j; END IF;
 IF (SELECT status FROM public.campaigns WHERE id=n)<>'DRAFT' OR (SELECT organization_id FROM public.campaigns WHERE id=n)<>(SELECT organization_id FROM public.campaigns WHERE id=c)
  OR (SELECT plan_code FROM public.campaigns WHERE id=n) IS NOT NULL OR (SELECT requested_start_date FROM public.campaigns WHERE id=n)<>today+10 THEN RAISE EXCEPTION 'new campaign state'; END IF;
 -- nothing personal and no activity: participants, reports, scores, runs, entitlements, staff, invites
 IF EXISTS(SELECT 1 FROM public.participant_profiles WHERE campaign_id=n) OR EXISTS(SELECT 1 FROM public.participations WHERE campaign_id=n)
  OR EXISTS(SELECT 1 FROM public.submissions WHERE campaign_id=n) OR EXISTS(SELECT 1 FROM public.score_ledger WHERE campaign_id=n)
  OR EXISTS(SELECT 1 FROM public.impact_ledger WHERE campaign_id=n) OR EXISTS(SELECT 1 FROM public.reward_ledger WHERE campaign_id=n)
  OR EXISTS(SELECT 1 FROM public.campaign_runs WHERE campaign_id=n) OR EXISTS(SELECT 1 FROM public.gm_campaign_staff WHERE campaign_id=n)
  OR EXISTS(SELECT 1 FROM public.gm_staff_invites WHERE campaign_id=n) OR EXISTS(SELECT 1 FROM public.payment_orders WHERE campaign_id=n)
  OR EXISTS(SELECT 1 FROM public.gm_r30_orders WHERE campaign_id=n) OR EXISTS(SELECT 1 FROM public.gm_personal_goals g JOIN public.participant_profiles p ON p.id=g.profile_id WHERE p.campaign_id=n) THEN
  RAISE EXCEPTION 'personal data or activity copied'; END IF;
 -- no participant alias or staff address anywhere in the copied configuration
 t:=(SELECT string_agg(q.doc::text,' ') FROM (SELECT to_jsonb(m) doc FROM public.missions m WHERE campaign_id=n UNION ALL SELECT to_jsonb(g) FROM public.campaign_groups g WHERE campaign_id=n
   UNION ALL SELECT to_jsonb(s2) FROM public.gm_campaign_story s2 WHERE campaign_id=n UNION ALL SELECT p3.plan FROM public.gm_r57_campaign_plans p3 WHERE p3.campaign_id=n
   UNION ALL SELECT a3.metadata FROM public.audit_events a3 WHERE a3.campaign_id=n) q);
 IF t ~ '(אלפא|בטא|invitee-private|r57staff)' THEN RAISE EXCEPTION 'PII in copy'; END IF;
 -- tasks with points, approval mode, special flag; quiz key; schedule re-based by 10 days at the same local time
 IF (SELECT count(*) FROM public.missions WHERE campaign_id=n)<>5 OR (SELECT points_per_step FROM public.missions WHERE campaign_id=n AND title='חצי שעה לימוד')<>20
  OR (SELECT verify_mode FROM public.missions WHERE campaign_id=n AND title='חצי שעה לימוד')<>'AUTO_TRUSTED' OR NOT (SELECT is_special FROM public.missions WHERE campaign_id=n AND title='האתגר של היום')
  OR (SELECT daily_limit FROM public.missions WHERE campaign_id=n AND title='חצי שעה לימוד')<>2 THEN RAISE EXCEPTION 'tasks not copied'; END IF;
 IF (SELECT k2.correct FROM public.gm_r54_quiz_keys k2 JOIN public.missions m ON m.id=k2.mission_id WHERE m.campaign_id=n)<>'ב' THEN RAISE EXCEPTION 'quiz key'; END IF;
 IF (SELECT scheduled_from FROM public.missions WHERE campaign_id=n AND title='מעשה טוב מתוזמן')<>(((today+12)::timestamp+interval '9 hours') AT TIME ZONE tz) THEN RAISE EXCEPTION 'schedule not re-based: %',(SELECT scheduled_from FROM public.missions WHERE campaign_id=n AND title='מעשה טוב מתוזמן'); END IF;
 IF (SELECT available_until FROM public.missions WHERE campaign_id=n AND title='משימת בזק')<>public.gm_r57_rebase(fe,today,today+10,tz)
  OR (SELECT scheduled_from FROM public.missions WHERE campaign_id=n AND title='משימת בזק')<>public.gm_r57_rebase(fs,today,today+10,tz) THEN RAISE EXCEPTION 'flash not re-based'; END IF;
 IF (SELECT windows->0->>'starts_at' FROM public.gm_r33_bonus_windows WHERE campaign_id=n)<>to_char((w1s+interval '10 days') AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') THEN RAISE EXCEPTION 'double hour not re-based'; END IF;
 -- groups, goal, levels, story, modules (raffles never), daily challenge, personal goal, shop, brand, plan
 IF (SELECT string_agg(name||':'||color,',' ORDER BY name) FROM public.campaign_groups WHERE campaign_id=n)<>(SELECT string_agg(name||':'||color,',' ORDER BY name) FROM public.campaign_groups WHERE campaign_id=c) OR (SELECT competition_mode FROM public.campaigns WHERE id=n)<>'both'
  OR (SELECT goal_amount FROM public.campaigns WHERE id=n)<>2000 OR (SELECT theme_key FROM public.campaigns WHERE id=n)<>'night'
  OR (SELECT levels FROM public.campaigns WHERE id=n)<>(SELECT levels FROM public.campaigns WHERE id=c) OR (SELECT rules_text FROM public.gm_campaign_story WHERE campaign_id=n)<>'מדווחים בכנות. המדריך מאשר.'
  OR (SELECT prizes FROM public.gm_campaign_story WHERE campaign_id=n)<>(SELECT prizes FROM public.gm_campaign_story WHERE campaign_id=c)
  OR (SELECT overrides FROM public.gm_campaign_modules WHERE campaign_id=n)<>'{"big_screen_mode":true,"campaign_rules":true,"leader_change_alert":true}'::jsonb
  OR NOT (SELECT daily_challenge_enabled FROM public.campaigns WHERE id=n) OR (SELECT personal_goal_enabled FROM public.campaigns WHERE id=n)
  OR (SELECT count(*) FROM public.gm_r30_items WHERE campaign_id=n)<>1 OR NOT (SELECT enabled FROM public.gm_r30_shops WHERE campaign_id=n)
  OR (SELECT brand->'palette'->>'accent' FROM public.gm_campaign_brand WHERE campaign_id=n)<>'#F5B82E' THEN RAISE EXCEPTION 'components not copied'; END IF;
 k:=(SELECT p4.plan FROM public.gm_r57_campaign_plans p4 WHERE p4.campaign_id=n);
 IF k IS NULL OR k->>'source'<>'clone' OR NOT k ? 'boxes' OR NOT k ? 'messages' OR NOT k ? 'flyers' OR NOT k ? 'certificate' OR k ? 'double_hours' THEN RAISE EXCEPTION 'plan copy: %',k; END IF;
 -- audit on both campaigns
 IF NOT EXISTS(SELECT 1 FROM public.audit_events WHERE campaign_id=n AND action='campaign.duplicated' AND metadata->>'source_campaign_id'=c::text AND actor_id=o)
  OR NOT EXISTS(SELECT 1 FROM public.audit_events WHERE campaign_id=c AND action='campaign.duplicated_to' AND subject_id=n) THEN RAISE EXCEPTION 'duplicate audit'; END IF;
 -- the source is untouched
 IF (SELECT count(*) FROM public.participant_profiles WHERE campaign_id=c)<>2 OR (SELECT count(*) FROM public.gm_campaign_staff WHERE campaign_id=c)<>1 THEN RAISE EXCEPTION 'source changed'; END IF;
 -- idempotent receipt: same request + same options = same campaign; same request + other options = conflict
 j:=public.gm_r57_duplicate_campaign(o,c,req,jsonb_build_object('name','R57 עותק','start',(today+10)::text,'components',fullc));
 IF (j->>'campaign_id')::uuid<>n OR NOT (j->>'replayed')::boolean THEN RAISE EXCEPTION 'replay: %',j; END IF;
 BEGIN PERFORM public.gm_r57_duplicate_campaign(o,c,req,'{"name":"אחר"}'); RAISE EXCEPTION 'receipt reused' USING errcode='55000'; EXCEPTION WHEN unique_violation THEN NULL; END;
 IF (SELECT count(*) FROM public.campaigns c2 JOIN public.organizations og ON og.id=c2.organization_id WHERE og.owner_id=o)<>2 THEN RAISE EXCEPTION 'replay created a campaign'; END IF;

 -- ---------- partial duplicate, starting now: no tasks/groups/levels/gamification/shop/design → safe defaults
 j:=public.gm_r57_duplicate_campaign(o,c,req2,'{"components":{"tasks":false,"groups":false,"levels":false,"gamification":false,"shop":false,"design":false,"rules":false,"prizes":false,"messages":false,"flyers":false,"boxes":false,"goals":false}}');
 n2:=(j->>'campaign_id')::uuid;
 IF (SELECT count(*) FROM public.missions WHERE campaign_id=n2)<>1 OR EXISTS(SELECT 1 FROM public.campaign_groups WHERE campaign_id=n2)
  OR (SELECT competition_mode FROM public.campaigns WHERE id=n2)<>'personal' OR (SELECT levels FROM public.campaigns WHERE id=n2)<>'[]'::jsonb
  OR EXISTS(SELECT 1 FROM public.gm_campaign_story WHERE campaign_id=n2 AND (rules_text<>'' OR prizes<>'[]'::jsonb)) OR EXISTS(SELECT 1 FROM public.gm_r30_items WHERE campaign_id=n2)
  OR EXISTS(SELECT 1 FROM public.gm_r33_bonus_windows WHERE campaign_id=n2 AND windows<>'[]'::jsonb) OR (SELECT daily_challenge_enabled FROM public.campaigns WHERE id=n2)
  OR (SELECT goal_amount FROM public.campaigns WHERE id=n2) IS NOT NULL OR (SELECT theme_key FROM public.campaigns WHERE id=n2)<>'branch'
  OR EXISTS(SELECT 1 FROM public.gm_campaign_brand WHERE campaign_id=n2) OR (SELECT name FROM public.campaigns WHERE id=n2)<>'R57 מקור (עותק)'
  OR (SELECT p5.plan ? 'boxes' OR p5.plan ? 'messages' FROM public.gm_r57_campaign_plans p5 WHERE p5.campaign_id=n2) THEN RAISE EXCEPTION 'partial duplicate'; END IF;

 -- ---------- templates: validation, isolation, versions, limit, from campaign without PII
 FOREACH t IN ARRAY ARRAY['{"schema":1,"name":"x","rules":"https://x.example"}','{"schema":1,"name":"x","rules":"<script>"}','{"schema":1,"name":"x","rules":"mail me@x.co"}',
   '{"schema":1,"name":"x","startDate":"2027-01-01"}','{"schema":1}','{"schema":1,"name":"x","participants":[]}'] LOOP
  BEGIN PERFORM public.gm_r57_template_save(o,gen_random_uuid(),0,'תבנית',NULL,t::jsonb); RAISE EXCEPTION 'invalid template accepted: %',t USING errcode='55000'; EXCEPTION WHEN invalid_parameter_value OR check_violation THEN NULL; END;
 END LOOP;
 j:=public.gm_r57_template_save(o,tpl,0,'מבצע חנוכה שלי','לסניף',bp);
 IF j->>'version'<>'1' OR NOT (j->>'changed')::boolean THEN RAISE EXCEPTION 'template create: %',j; END IF;
 IF NOT (public.gm_r57_template_save(o,tpl,0,'מבצע חנוכה שלי','לסניף',bp)->>'replayed')::boolean THEN RAISE EXCEPTION 'template replay'; END IF;
 BEGIN PERFORM public.gm_r57_template_save(o,tpl,0,'שם אחר','',bp); RAISE EXCEPTION 'template id reuse' USING errcode='55000'; EXCEPTION WHEN unique_violation THEN NULL; END;
 BEGIN PERFORM public.gm_r57_template_get(x,tpl); RAISE EXCEPTION 'stranger read template' USING errcode='55000'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.gm_r57_template_save(x,tpl,1,'גניבה','',bp); RAISE EXCEPTION 'stranger updated template' USING errcode='55000'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 IF (public.gm_r57_template_delete(x,tpl,1)->>'deleted')::boolean OR NOT EXISTS(SELECT 1 FROM public.gm_r57_campaign_templates WHERE id=tpl) THEN RAISE EXCEPTION 'stranger deleted template'; END IF;
 IF jsonb_array_length(public.gm_r57_template_list(x)->'templates')<>0 OR jsonb_array_length(public.gm_r57_template_list(o)->'templates')<>1 THEN RAISE EXCEPTION 'template list isolation'; END IF;
 IF public.gm_r57_template_get(o,tpl)->'blueprint'<>bp THEN RAISE EXCEPTION 'template read back'; END IF;
 IF public.gm_r57_template_save(o,tpl,1,'מבצע חנוכה מעודכן','',bp)->>'version'<>'2' THEN RAISE EXCEPTION 'template update'; END IF;
 BEGIN PERFORM public.gm_r57_template_save(o,tpl,1,'ישן','',bp); RAISE EXCEPTION 'stale template version' USING errcode='55000'; EXCEPTION WHEN unique_violation THEN NULL; END;
 -- from a campaign: configuration only
 j:=public.gm_r57_template_from_campaign(o,c,tpl2,'מקור כתבנית');
 k:=public.gm_r57_template_get(o,tpl2)->'blueprint';
 IF jsonb_array_length(k->'tasks')<>5 OR jsonb_array_length(k->'groups')<>3 OR k->>'source'<>'clone' OR NOT k ? 'boxes' OR k ? 'startDate'
  OR k::text ~ '(אלפא|בטא|invitee-private|r57staff|r57owner|g-[0-9a-f]{32})' OR (SELECT (x2->>'dayOffset')::int FROM jsonb_array_elements(k->'tasks') x2 WHERE x2->>'title'='מעשה טוב מתוזמן')<>2 THEN
  RAISE EXCEPTION 'template from campaign: %',k; END IF;
 BEGIN PERFORM public.gm_r57_template_from_campaign(x,c,gen_random_uuid(),'גניבה'); RAISE EXCEPTION 'stranger template from campaign' USING errcode='55000'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 FOR i IN 1..48 LOOP PERFORM public.gm_r57_template_save(o,gen_random_uuid(),0,'תבנית '||i,'',bp); END LOOP;
 BEGIN PERFORM public.gm_r57_template_save(o,gen_random_uuid(),0,'אחת יותר מדי','',bp); RAISE EXCEPTION 'template limit' USING errcode='55000'; EXCEPTION WHEN check_violation THEN NULL; END;
 IF jsonb_array_length(public.gm_r57_template_list(o)->'templates')<>50 OR public.gm_r57_template_list(o)->'templates'->0 ? 'blueprint' THEN RAISE EXCEPTION 'template list'; END IF;
 IF NOT (public.gm_r57_template_delete(o,tpl,2)->>'deleted')::boolean THEN RAISE EXCEPTION 'template delete'; END IF;
 IF (SELECT count(*) FROM public.audit_events WHERE subject_id=tpl AND action IN ('template.created','template.updated','template.deleted'))<>3 THEN RAISE EXCEPTION 'template audit'; END IF;

 -- ---------- grants: nothing reachable by anon/authenticated
 IF has_function_privilege('anon','public.gm_r57_duplicate_campaign(uuid,uuid,uuid,jsonb)','EXECUTE') OR has_function_privilege('authenticated','public.gm_r57_plan(uuid,uuid,text,integer,jsonb)','EXECUTE')
  OR has_function_privilege('authenticated','public.gm_r57_template_get(uuid,uuid)','EXECUTE') OR has_function_privilege('anon','public.gm_r57_campaign_blueprint(uuid)','EXECUTE')
  OR has_table_privilege('authenticated','public.gm_r57_campaign_templates','SELECT') OR has_table_privilege('anon','public.gm_r57_campaign_plans','SELECT') THEN RAISE EXCEPTION 'exposed'; END IF;
 IF public.gm_r57_capabilities()->>'duplicate'<>'true' THEN RAISE EXCEPTION 'capabilities'; END IF;
END $qa$;
RESET ROLE;
SELECT 'R57_DB_QA_PASS';
ROLLBACK;
