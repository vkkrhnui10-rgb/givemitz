-- Disposable-PG acceptance for R75 (raffle tickets you can see, participant side; the staff table and who sees names is in r86_test.sql).
-- Prints PASS. Valid path: a student sees their own tickets today and in the run, everyone's tickets today and their chance, counted from
-- the same rows the draw uses. Refusals: a wrong credential, a malformed credential, another run, or another campaign.
-- R75 writes nothing; no R75 function is executable by browser roles.
\set ON_ERROR_STOP 1
BEGIN;
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES ('00000000-0000-0000-0000-0000000075a1','owner75@test',now());
DO $t$
DECLARE O uuid:='00000000-0000-0000-0000-0000000075a1'; c uuid; c2 uuid; r uuid; r2 uuid; grpa uuid; pa uuid; pb uuid; px uuid; j jsonb; ok boolean; d date; n bigint;
 ha text:=repeat('a',64); hb text:=repeat('b',64); hx text:=repeat('c',64);
BEGIN
 c:=public.gm_create_campaign_s39(O,'{"name":"R75 QA","org_kind":"youth","competition":"group","duration_hours":72,"start_mode":"now","groups":[{"name":"A","color":"sky"},{"name":"B","color":"sun"}],"tasks":[{"kind":"custom","title":"Ten","points":10,"repeat":"unlimited"}]}');
 c2:=public.gm_create_campaign_s39(O,'{"name":"R75 QA 2","org_kind":"youth","competition":"group","duration_hours":72,"start_mode":"now","groups":[{"name":"A","color":"sky"},{"name":"B","color":"sun"}],"tasks":[{"kind":"custom","title":"Ten","points":10,"repeat":"unlimited"}]}');
 SELECT id INTO grpa FROM public.campaign_groups WHERE campaign_id=c AND name='A';
 r:=(public.gm_activate_free(O,c)->>'run_id')::uuid; r2:=gen_random_uuid();
 pa:=public.gm_enroll_with_recovery(c,r,'אלפא',grpa,ha,repeat('d',64));
 pb:=public.gm_enroll_with_recovery(c,r,'בטא',grpa,hb,repeat('e',64));
 d:=(now() AT TIME ZONE 'Asia/Jerusalem')::date;
 INSERT INTO public.gm_daily_surprise_claims(campaign_id,run_id,profile_id,campaign_day) VALUES (c,r,pa,d),(c,r,pb,d);
 SELECT count(*) INTO n FROM public.gm_daily_surprise_claims;

 j:=public.gm_r75_my_tickets(c,r,pa,ha);
 IF (j->>'today')::int<>1 OR (j->>'total')::int<>1 OR (j->>'all_today')::int<>2 OR (j->>'chance_today_pct')::int<>50 OR (j->>'day')::date<>d THEN RAISE EXCEPTION 'my tickets %',j; END IF;
 ok:=false; BEGIN PERFORM public.gm_r75_my_tickets(c,r,pa,hb); EXCEPTION WHEN insufficient_privilege THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION 'other student credential read'; END IF;
 ok:=false; BEGIN PERFORM public.gm_r75_my_tickets(c,r,pa,'xyz'); EXCEPTION WHEN invalid_parameter_value THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION 'malformed credential read'; END IF;
 ok:=false; BEGIN PERFORM public.gm_r75_my_tickets(c,r2,pa,ha); EXCEPTION WHEN insufficient_privilege THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION 'read through another run'; END IF;
 ok:=false; BEGIN PERFORM public.gm_r75_my_tickets(c2,r,pa,ha); EXCEPTION WHEN insufficient_privilege THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION 'read through another campaign'; END IF;
 IF (SELECT count(*) FROM public.gm_daily_surprise_claims)<>n THEN RAISE EXCEPTION 'R75 wrote tickets'; END IF;
 IF EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace s ON s.oid=p.pronamespace WHERE s.nspname='public' AND p.proname LIKE 'gm\_r75\_%'
   AND (has_function_privilege('anon',p.oid,'EXECUTE') OR has_function_privilege('authenticated',p.oid,'EXECUTE'))) THEN RAISE EXCEPTION 'R75 functions open to browser roles'; END IF;
 RAISE NOTICE 'R75 PASS';
END $t$;
ROLLBACK;
