-- Disposable-PG acceptance for R77 (performance only: foreign-key indexes; Realtime policy wording is checked in r90_test.sql).
-- Run after the full chain. Prints PASS. Checks: the five indexes exist, are valid and cover the right columns; the planner can use
-- the profile index for the delete-cascade lookup; nothing about who may read the tables changed (no grants to browser roles).
\set ON_ERROR_STOP 1
BEGIN;
DO $t$
DECLARE i record; n int:=0; plan text:=''; l text;
BEGIN
 FOR i IN SELECT * FROM (VALUES ('gm_r77_players_profile','gm_r72_players','profile_id'),('gm_r77_chapters_holder_fk','gm_r73_chapters','holder'),
   ('gm_r77_spins_profile','gm_r74_spins','profile_id'),('gm_r77_spins_run','gm_r74_spins','run_id, campaign_id'),('gm_r77_book_run','gm_r73_book_requests','run_id, campaign_id')) v(ix,tb,cols) LOOP
  IF NOT EXISTS(SELECT 1 FROM pg_index x JOIN pg_class c ON c.oid=x.indexrelid JOIN pg_class t ON t.oid=x.indrelid
     WHERE c.relname=i.ix AND t.relname=i.tb AND x.indisvalid AND pg_get_indexdef(x.indexrelid) LIKE '%('||i.cols||')%') THEN
   RAISE EXCEPTION 'index % on %(%) missing or invalid',i.ix,i.tb,i.cols; END IF;
  n:=n+1;
 END LOOP;
 IF pg_get_indexdef('public.gm_r77_chapters_holder_fk'::regclass) NOT LIKE '%WHERE (holder IS NOT NULL)%' THEN RAISE EXCEPTION 'holder index not partial'; END IF;
 SET LOCAL enable_seqscan=off;
 FOR l IN EXECUTE 'EXPLAIN SELECT 1 FROM public.gm_r72_players WHERE profile_id=''00000000-0000-0000-0000-000000000001''' LOOP plan:=plan||l||' '; END LOOP;
 IF plan NOT LIKE '%gm_r77_players_profile%' THEN RAISE EXCEPTION 'planner does not use the profile index: %',plan; END IF;
 IF has_table_privilege('authenticated','public.gm_r74_spins','SELECT') OR has_table_privilege('anon','public.gm_r73_chapters','SELECT') THEN RAISE EXCEPTION 'tables opened'; END IF;
 RAISE NOTICE 'R77 PASS (% indexes)',n;
END $t$;
ROLLBACK;
