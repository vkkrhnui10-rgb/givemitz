-- Disposable-PG acceptance for R73 (Tehillim), R74 (wheel), R75 (tickets view), R76 (quiz extras).
-- Run after the migrations + R72 + R73..R76 on a throwaway database. Every check raises on failure; the last line prints PASS.
\set ON_ERROR_STOP 1
BEGIN;
-- fixtures: one owner, one campaign (FREE_ACTIVE), one active run, three participants with live credentials
INSERT INTO auth.users(id,email) VALUES ('00000000-0000-0000-0000-0000000000a1','owner@test'),('00000000-0000-0000-0000-0000000000a2','stranger@test');
INSERT INTO public.organizations(id,owner_id,display_name) VALUES ('00000000-0000-0000-0000-0000000000b1','00000000-0000-0000-0000-0000000000a1','ארגון בדיקה');
INSERT INTO public.campaigns(id,organization_id,slug,name,org_kind,status) VALUES ('00000000-0000-0000-0000-0000000000c1','00000000-0000-0000-0000-0000000000b1','test-r73','בדיקה','school','FREE_ACTIVE');
INSERT INTO public.campaign_runs(id,campaign_id,mode,ends_at,participant_limit) VALUES ('00000000-0000-0000-0000-0000000000d1','00000000-0000-0000-0000-0000000000c1','TRIAL',now()+interval '30 days',1000);
INSERT INTO public.participant_profiles(id,campaign_id,alias) VALUES
 ('00000000-0000-0000-0000-0000000000e1','00000000-0000-0000-0000-0000000000c1','נועה'),
 ('00000000-0000-0000-0000-0000000000e2','00000000-0000-0000-0000-0000000000c1','דוד'),
 ('00000000-0000-0000-0000-0000000000e3','00000000-0000-0000-0000-0000000000c1','שירה');
INSERT INTO public.profile_credentials(profile_id,token_hash,expires_at) SELECT id, repeat(right(id::text,1),64), now()+interval '1 day' FROM public.participant_profiles WHERE campaign_id='00000000-0000-0000-0000-0000000000c1';
INSERT INTO public.participations(run_id,profile_id,campaign_id) SELECT '00000000-0000-0000-0000-0000000000d1', id, campaign_id FROM public.participant_profiles WHERE campaign_id='00000000-0000-0000-0000-0000000000c1';
COMMIT;

DO $t$
DECLARE C uuid:='00000000-0000-0000-0000-0000000000c1'; R uuid:='00000000-0000-0000-0000-0000000000d1'; O uuid:='00000000-0000-0000-0000-0000000000a1';
 P1 uuid:='00000000-0000-0000-0000-0000000000e1'; P2 uuid:='00000000-0000-0000-0000-0000000000e2'; P3 uuid:='00000000-0000-0000-0000-0000000000e3';
 H1 text:=repeat('1',64); H2 text:=repeat('2',64); H3 text:=repeat('3',64);
 j jsonb; k jsonb; ch int; ch2 int; req uuid; i int; ok boolean;
BEGIN
 -- ======================= R73 Tehillim
 -- a stranger cannot configure, a participant cannot read the owner view
 BEGIN PERFORM public.gm_r73_save('00000000-0000-0000-0000-0000000000a2',C,'{"enabled":true,"mode":"both"}'); RAISE EXCEPTION 'stranger saved'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.gm_r73_claim(C,R,P1,H2); RAISE EXCEPTION 'wrong credential accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 j:=public.gm_r73_claim(C,R,P1,H1); IF j->>'state'<>'off' THEN RAISE EXCEPTION 'claim before enable: %',j; END IF;
 j:=public.gm_r73_save(O,C,'{"enabled":true,"mode":"both"}');
 IF (j->>'free')::int<>150 OR (j->>'books_done')::int<>0 THEN RAISE EXCEPTION 'save: %',j; END IF;
 -- claim is stable (same chapter again), two people never get the same chapter
 j:=public.gm_r73_claim(C,R,P1,H1); ch:=(j->>'chapter')::int;
 k:=public.gm_r73_claim(C,R,P1,H1); IF (k->>'chapter')::int<>ch THEN RAISE EXCEPTION 'claim not stable'; END IF;
 k:=public.gm_r73_claim(C,R,P2,H2); ch2:=(k->>'chapter')::int; IF ch2=ch THEN RAISE EXCEPTION 'same chapter to two people'; END IF;
 -- done counts once; someone else's chapter is not counted
 j:=public.gm_r73_done(C,R,P2,H2,ch); IF (j->>'counted')::boolean THEN RAISE EXCEPTION 'counted a chapter I do not hold'; END IF;
 j:=public.gm_r73_done(C,R,P1,H1,ch); IF NOT (j->>'counted')::boolean OR (j->>'read')::int<>1 THEN RAISE EXCEPTION 'done: %',j; END IF;
 j:=public.gm_r73_done(C,R,P1,H1,ch); IF (j->>'counted')::boolean THEN RAISE EXCEPTION 'counted twice'; END IF;
 -- release gives the chapter back
 j:=public.gm_r73_release(C,R,P2,H2,ch2); IF (j->>'reading')::int<>0 THEN RAISE EXCEPTION 'release: %',j; END IF;
 -- stale claim (30 min) returns to the pool
 k:=public.gm_r73_claim(C,R,P3,H3); UPDATE public.gm_r73_chapters SET held_at=now()-interval '31 minutes' WHERE campaign_id=C AND holder=P3 AND status='claimed';
 k:=public.gm_r73_claim(C,R,P2,H2);
 IF EXISTS(SELECT 1 FROM public.gm_r73_chapters WHERE campaign_id=C AND holder=P3 AND status='claimed') THEN RAISE EXCEPTION 'stale claim kept'; END IF;
 PERFORM public.gm_r73_release(C,R,P2,H2,(k->>'chapter')::int);
 -- book reading: invalid input, all-or-nothing, pending blocks others, reject frees, approve counts
 BEGIN PERFORM public.gm_r73_book(C,R,P3,H3,ARRAY[1,1]); RAISE EXCEPTION 'duplicate chapters accepted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN PERFORM public.gm_r73_book(C,R,P3,H3,ARRAY[ch,ch2]); RAISE EXCEPTION 'read chapter accepted'; EXCEPTION WHEN serialization_failure THEN NULL; END;
 IF EXISTS(SELECT 1 FROM public.gm_r73_chapters WHERE campaign_id=C AND chapter=ch2 AND status='pending') THEN RAISE EXCEPTION 'partial book request kept'; END IF;
 j:=public.gm_r73_book(C,R,P3,H3,ARRAY[ch2]); req:=(j->>'request_id')::uuid;
 IF (SELECT status FROM public.gm_r73_chapters WHERE campaign_id=C AND chapter=ch2 AND round=1)<>'pending' THEN RAISE EXCEPTION 'not pending'; END IF;
 j:=public.gm_r73_decide(O,C,req,false);
 IF (SELECT status FROM public.gm_r73_chapters WHERE campaign_id=C AND chapter=ch2 AND round=1)<>'free' THEN RAISE EXCEPTION 'reject did not free'; END IF;
 j:=public.gm_r73_decide(O,C,req,true);   -- already decided: no change
 IF (SELECT status FROM public.gm_r73_chapters WHERE campaign_id=C AND chapter=ch2 AND round=1)<>'free' THEN RAISE EXCEPTION 'second decision applied'; END IF;
 -- finishing a whole book: approve all remaining 149 chapters in one book request -> books_done=1, round 2 with 150 free
 j:=public.gm_r73_book(C,R,P3,H3,(SELECT array_agg(chapter) FROM public.gm_r73_chapters WHERE campaign_id=C AND round=1 AND status='free'));
 j:=public.gm_r73_decide(O,C,(j->>'request_id')::uuid,true);
 IF (j->>'books_done')::int<>1 OR (j->>'round')::int<>2 OR (j->>'free')::int<>150 OR (j->>'read')::int<>0 THEN RAISE EXCEPTION 'book completion: %',j; END IF;
 -- pending limit (3 per person)
 FOR i IN 1..3 LOOP PERFORM public.gm_r73_book(C,R,P3,H3,ARRAY[i]); END LOOP;
 BEGIN PERFORM public.gm_r73_book(C,R,P3,H3,ARRAY[10]); RAISE EXCEPTION '4th pending accepted'; EXCEPTION WHEN SQLSTATE 'P2601' THEN NULL; END;
 -- site-only mode refuses book requests; book-only mode refuses site claims
 PERFORM public.gm_r73_save(O,C,'{"enabled":true,"mode":"site"}');
 BEGIN PERFORM public.gm_r73_book(C,R,P1,H1,ARRAY[20]); RAISE EXCEPTION 'book in site mode'; EXCEPTION WHEN check_violation THEN NULL; END;
 PERFORM public.gm_r73_save(O,C,'{"enabled":true,"mode":"book"}');
 IF public.gm_r73_claim(C,R,P1,H1)->>'state'<>'off' THEN RAISE EXCEPTION 'site claim in book mode'; END IF;
 IF (public.gm_r73_state(C,R,P3,H3)->>'my_pending')::int<>3 THEN RAISE EXCEPTION 'state my_pending'; END IF;
 IF public.gm_r73_public(C) ? 'pending' THEN RAISE EXCEPTION 'public view leaks the pending list'; END IF;

 -- ======================= R74 wheel
 BEGIN PERFORM public.gm_r74_save(O,C,'{"enabled":true,"slices":[{"label":"x","points":5}]}'); RAISE EXCEPTION 'one slice accepted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN PERFORM public.gm_r74_save(O,C,'{"enabled":true,"slices":[{"label":"x","points":500},{"label":"y","points":1}]}'); RAISE EXCEPTION '500 points accepted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN PERFORM public.gm_r74_save(O,C,'{"enabled":true,"slices":[{"label":"x","points":5,"evil":1},{"label":"y","points":1}]}'); RAISE EXCEPTION 'extra key accepted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN PERFORM public.gm_r74_spin(C,R,P1,H1); RAISE EXCEPTION 'spin while off'; EXCEPTION WHEN check_violation THEN NULL; END;
 j:=public.gm_r74_save(O,C,'{"enabled":true,"slices":[{"label":"עשר","points":10},{"label":"עשר","points":10},{"label":"עשר","points":10}]}');
 j:=public.gm_r74_spin(C,R,P1,H1); IF (j->>'points')::int<>10 OR (j->>'again')::boolean THEN RAISE EXCEPTION 'spin: %',j; END IF;
 k:=public.gm_r74_spin(C,R,P1,H1); IF NOT (k->>'again')::boolean OR k->>'slice'<>j->>'slice' THEN RAISE EXCEPTION 'second spin: %',k; END IF;
 IF (SELECT count(*) FROM public.gm_score_adjustments WHERE profile_id=P1 AND reason LIKE 'גלגל מזל:%')<>1 THEN RAISE EXCEPTION 'paid % times',(SELECT count(*) FROM public.gm_score_adjustments WHERE profile_id=P1); END IF;
 j:=public.gm_r74_save(O,C,'{"enabled":true,"slices":[{"label":"מילה טובה","points":0},{"label":"נסו מחר","points":0}]}');
 j:=public.gm_r74_spin(C,R,P2,H2); IF (SELECT count(*) FROM public.gm_score_adjustments WHERE profile_id=P2)<>0 THEN RAISE EXCEPTION 'zero slice wrote a score row'; END IF;
 j:=public.gm_r74_state(C,R,P2,H2); IF j->'mine' IS NULL OR jsonb_array_length(j->'recent')<>2 THEN RAISE EXCEPTION 'wheel state: %',j; END IF;
 IF (public.gm_r74_get(O,C)->>'spun_today')::int<>2 THEN RAISE EXCEPTION 'spun_today'; END IF;

 -- ======================= R75 tickets view
 INSERT INTO public.gm_daily_surprise_claims(campaign_id,run_id,profile_id,campaign_day) VALUES
  (C,R,P1,(now() AT TIME ZONE 'Asia/Jerusalem')::date),(C,R,P2,(now() AT TIME ZONE 'Asia/Jerusalem')::date),(C,R,P1,(now() AT TIME ZONE 'Asia/Jerusalem')::date-1);
 j:=public.gm_r75_my_tickets(C,R,P1,H1);
 IF (j->>'today')::int<>1 OR (j->>'total')::int<>2 OR (j->>'all_today')::int<>2 OR (j->>'chance_today_pct')::int<>50 THEN RAISE EXCEPTION 'my tickets: %',j; END IF;
 j:=public.gm_r75_ticket_table(O,C,R,NULL);
 IF (j->>'tickets')::int<>3 OR (j->>'people')::int<>2 OR j->'rows'->0->>'name'<>'נועה' THEN RAISE EXCEPTION 'ticket table: %',j; END IF;
 BEGIN PERFORM public.gm_r75_ticket_table('00000000-0000-0000-0000-0000000000a2',C,R,NULL); RAISE EXCEPTION 'stranger read tickets'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 RAISE NOTICE 'R73-R75 logic PASS';
END $t$;

-- ======================= privileges: browser roles cannot call any of it
DO $p$ DECLARE f record; BEGIN
 FOR f IN SELECT p.oid::regprocedure AS sig FROM pg_proc p WHERE p.proname ~ '^gm_r7[3-5]_' LOOP
  IF has_function_privilege('anon',f.sig,'EXECUTE') OR has_function_privilege('authenticated',f.sig,'EXECUTE') THEN RAISE EXCEPTION 'browser role can execute %',f.sig; END IF;
 END LOOP;
 FOR f IN SELECT c.oid::regclass AS t FROM pg_class c WHERE c.relname ~ '^gm_r7[3-4]_' AND c.relkind='r' LOOP
  IF has_table_privilege('anon',f.t,'SELECT') OR has_table_privilege('authenticated',f.t,'SELECT') THEN RAISE EXCEPTION 'browser role can read %',f.t; END IF;
 END LOOP;
 RAISE NOTICE 'privileges PASS';
END $p$;

-- ======================= R76: the commit keeps shown and fx, and leaves them alone when not sent
DO $q$ DECLARE run_ uuid; v bigint; BEGIN
 INSERT INTO public.gm_r72_quizzes(id,campaign_id,title,settings,questions,created_by)
  SELECT gen_random_uuid(),'00000000-0000-0000-0000-0000000000c1','ח','{}'::jsonb,'[{"id":"q1"},{"id":"q2"}]'::jsonb,'00000000-0000-0000-0000-0000000000a1' RETURNING id INTO run_;
 INSERT INTO public.gm_r72_runs(quiz_id,campaign_id,code,title,settings,questions,created_by)
  SELECT run_,'00000000-0000-0000-0000-0000000000c1','123456','ח','{}'::jsonb,'[{"id":"q1"},{"id":"q2"}]'::jsonb,'00000000-0000-0000-0000-0000000000a1' RETURNING id INTO run_;
 v:=public.gm_r72_commit('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-0000000000c1',run_,1,gen_random_uuid(),
   '{"state":"QUESTION_INTRO","q":0,"shown":2,"fx":{"k":"clap","at":1700000000000}}','{}','{}');
 IF (SELECT shown FROM public.gm_r72_runs WHERE id=run_)<>2 OR (SELECT fx->>'k' FROM public.gm_r72_runs WHERE id=run_)<>'clap' THEN RAISE EXCEPTION 'R76 not saved'; END IF;
 v:=public.gm_r72_commit('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-0000000000c1',run_,v,gen_random_uuid(),'{"state":"QUESTION_INTRO","q":0}','{}','{}');
 IF (SELECT shown FROM public.gm_r72_runs WHERE id=run_)<>2 THEN RAISE EXCEPTION 'R76 shown lost when not sent'; END IF;
 BEGIN v:=public.gm_r72_commit('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-0000000000c1',run_,v,gen_random_uuid(),'{"state":"QUESTION_INTRO","q":0,"fx":{"k":"boom","at":1}}','{}','{}');
  RAISE EXCEPTION 'unknown fx accepted'; EXCEPTION WHEN check_violation THEN NULL; END;
 RAISE NOTICE 'R76 PASS';
END $q$;
SELECT 'PASS' AS result;
