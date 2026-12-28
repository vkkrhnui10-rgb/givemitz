-- R117: only a published campaign has a public search page (also on a database that kept the first text of R44).
\set ON_ERROR_STOP 1
BEGIN;
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES ('00000000-0000-0000-0000-00000000a171','owner117@test',now());
DO $t$
DECLARE O uuid:='00000000-0000-0000-0000-00000000a171'; c uuid; s text; st text;
BEGIN
 c:=public.gm_create_campaign_s39(O,'{"name":"R117 QA","org_kind":"youth","competition":"none","duration_hours":72,"start_mode":"now","tasks":[{"kind":"custom","title":"Ten","points":10,"repeat":"unlimited"}]}');
 SELECT slug INTO s FROM public.campaigns WHERE id=c;
 IF public.gm_public_search_page(s) IS NOT NULL THEN RAISE EXCEPTION 'a draft has a public page'; END IF;
 FOREACH st IN ARRAY ARRAY['TRIAL','TRIAL_ENDED','PAID_READY','CANCELLED'] LOOP
  BEGIN UPDATE public.campaigns SET status=st WHERE id=c; EXCEPTION WHEN check_violation THEN CONTINUE; END;
  IF public.gm_public_search_page(s) IS NOT NULL THEN RAISE EXCEPTION '% has a public page',st; END IF;
 END LOOP;
 FOREACH st IN ARRAY ARRAY['FREE_ACTIVE','LIVE','ENDED'] LOOP
  UPDATE public.campaigns SET status=st WHERE id=c;
  IF public.gm_public_search_page(s)->>'name' IS DISTINCT FROM 'R117 QA' THEN RAISE EXCEPTION '% has no public page',st; END IF;
 END LOOP;
 IF has_function_privilege('anon','public.gm_public_search_page(text)','execute') OR has_function_privilege('authenticated','public.gm_public_search_page(text)','execute') THEN RAISE EXCEPTION 'open to clients'; END IF;
 RAISE NOTICE 'R117 PASS';
END $t$;
ROLLBACK;
\echo PASS
