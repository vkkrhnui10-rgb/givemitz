-- Disposable-PG acceptance for R79 (raffle approval review). Run after the migrations + candidates through R78 + R79. Last line prints PASS.
\set ON_ERROR_STOP 1
BEGIN;
INSERT INTO auth.users(id,email) VALUES ('00000000-0000-0000-0000-0000000079a1','owner79@test'),('00000000-0000-0000-0000-0000000079a2','stranger79@test'),('00000000-0000-0000-0000-0000000079a3','op79@test');
INSERT INTO public.gm_platform_operators(user_id,active) VALUES ('00000000-0000-0000-0000-0000000079a3',true);
INSERT INTO public.organizations(id,owner_id,display_name) VALUES ('00000000-0000-0000-0000-0000000079b1','00000000-0000-0000-0000-0000000079a1','ארגון 79');
INSERT INTO public.campaigns(id,organization_id,slug,name,org_kind,status) VALUES ('00000000-0000-0000-0000-0000000079c1','00000000-0000-0000-0000-0000000079b1','test-r79','בדיקה 79','school','DRAFT');
DO $t$
DECLARE r jsonb; ok boolean;
 own uuid:='00000000-0000-0000-0000-0000000079a1'; str uuid:='00000000-0000-0000-0000-0000000079a2'; op uuid:='00000000-0000-0000-0000-0000000079a3'; c uuid:='00000000-0000-0000-0000-0000000079c1';
 rules text:=E'הגרלה בין המשתתפים בקמפיין. כל כרטיס הוא סיכוי אחד, ההגרלה נעשית בשרת פעם אחת לכל יום ולכל סוף.\n2027-01-03: ספר תהילים מעוצב | שובר לחנות ספרים\nFINAL: אופניים | קסדה\nFINAL_ENTRIES: TASK_REWARDS_AND_DAILY_BONUS';
BEGIN
 -- before any rules or approval: owner and operator read nulls, stranger refused
 r:=public.gm_r79_raffle_review(own,c);
 IF r->>'status'<>'DRAFT' OR (r->>'has_run')::boolean OR r->'approval'<>'null'::jsonb OR r->'daily'<>'null'::jsonb OR r->'final'<>'null'::jsonb OR r->'rules_text'<>'null'::jsonb THEN RAISE EXCEPTION 'empty review wrong: %',r; END IF;
 IF NOT (r->>'private_progress')::boolean THEN RAISE EXCEPTION 'private progress default should be on'; END IF;
 r:=public.gm_r79_raffle_review(op,c);
 -- I5: the operator's read is audited once; the owner's own reads are not
 IF (SELECT count(*) FROM public.gm_operator_audit WHERE actor_id=op AND action='raffle.reviewed' AND metadata->>'campaign_id'=c::text)<>1 THEN RAISE EXCEPTION 'operator read not audited'; END IF;
 IF EXISTS(SELECT 1 FROM public.gm_operator_audit WHERE actor_id=own) THEN RAISE EXCEPTION 'owner read audited'; END IF;
 ok:=false; BEGIN PERFORM public.gm_r79_raffle_review(str,c); EXCEPTION WHEN SQLSTATE '42501' THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION 'stranger read'; END IF;
 ok:=false; BEGIN PERFORM public.gm_r79_raffle_review(own,NULL); EXCEPTION WHEN SQLSTATE '22023' THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION 'null campaign'; END IF;
 -- the rules as the dashboard writes them, then the three operator approvals in order (the real functions)
 INSERT INTO public.gm_campaign_story(campaign_id,rules_text,updated_by) VALUES (c,rules,own);
 -- the final approval records the rules approval itself (its first prize is the raffle's prize), then the daily plan
 PERFORM public.gm_r36_approve_final(op,c,'["אופניים","קסדה"]'::jsonb,rules);
 PERFORM public.gm_r29_approve_daily(op,c,'{"2027-01-03":["ספר תהילים מעוצב","שובר לחנות ספרים"]}'::jsonb);
 r:=public.gm_r79_raffle_review(own,c);
 IF r->>'rules_text'<>rules OR r->'approval'->>'prize_name'<>'אופניים' OR r->'approval'->>'terms_sha256'<>r->>'rules_sha256' THEN RAISE EXCEPTION 'approval wrong: %',r; END IF;
 IF r->'daily'<>'{"2027-01-03":["ספר תהילים מעוצב","שובר לחנות ספרים"]}'::jsonb OR r->'final'<>'["אופניים","קסדה"]'::jsonb THEN RAISE EXCEPTION 'plans wrong: %',r; END IF;
 IF NOT public.gm_r37_task_final(c) THEN RAISE EXCEPTION 'FINAL_ENTRIES line not honoured'; END IF;
 -- a repeat approval with the same plan is accepted (idempotent), a different one refused
 PERFORM public.gm_r29_approve_daily(op,c,'{"2027-01-03":["ספר תהילים מעוצב","שובר לחנות ספרים"]}'::jsonb);
 ok:=false; BEGIN PERFORM public.gm_r36_approve_final(op,c,'["אופניים","כדור"]'::jsonb,rules); EXCEPTION WHEN SQLSTATE '23514' THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION 'final plan should be immutable'; END IF;
 -- reads only: no grant to client roles
 IF has_function_privilege('anon','public.gm_r79_raffle_review(uuid,uuid)','EXECUTE') OR has_function_privilege('authenticated','public.gm_r79_raffle_review(uuid,uuid)','EXECUTE') THEN RAISE EXCEPTION 'client role can execute'; END IF;
 RAISE NOTICE 'R79 PASS';
END $t$;
ROLLBACK;
