-- Disposable-PG acceptance for R47 (approval queue index). Run after the full chain. Prints PASS.
-- Valid path: the index exists, is valid, has the queue's order, and the planner uses it for one campaign's newest reports.
-- Refusals (the queue the index serves): a stranger is refused; a bad status, limit or half a cursor is refused.
\set ON_ERROR_STOP 1
BEGIN;
INSERT INTO auth.users(id,email) VALUES ('00000000-0000-0000-0000-0000000047a1','owner47q@test'),('00000000-0000-0000-0000-0000000047a2','stranger47q@test');
INSERT INTO public.organizations(id,owner_id,display_name) VALUES ('00000000-0000-0000-0000-0000000047b1','00000000-0000-0000-0000-0000000047a1','ארגון 47');
INSERT INTO public.campaigns(id,organization_id,slug,name,org_kind,status) VALUES ('00000000-0000-0000-0000-0000000047c1','00000000-0000-0000-0000-0000000047b1','test-r47','בדיקה 47','school','FREE_ACTIVE');
DO $t$
DECLARE O uuid:='00000000-0000-0000-0000-0000000047a1'; X uuid:='00000000-0000-0000-0000-0000000047a2'; C uuid:='00000000-0000-0000-0000-0000000047c1';
 j jsonb; ok boolean; plan text; k text;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid WHERE c.relname='gm_r47_submissions_queue_idx' AND i.indisvalid AND i.indrelid='public.submissions'::regclass) THEN
  RAISE EXCEPTION 'index missing or invalid'; END IF;
 IF pg_get_indexdef('public.gm_r47_submissions_queue_idx'::regclass) NOT LIKE '%(campaign_id, created_at DESC, id DESC)%' THEN
  RAISE EXCEPTION 'index order: %',pg_get_indexdef('public.gm_r47_submissions_queue_idx'::regclass); END IF;
 -- the planner reads one campaign's newest rows through the index (no sort of the whole table)
 PERFORM set_config('enable_seqscan','off',true); PERFORM set_config('enable_bitmapscan','off',true);
 plan:='';
 FOR k IN EXECUTE format('EXPLAIN SELECT id FROM public.submissions WHERE campaign_id=%L ORDER BY created_at DESC, id DESC LIMIT 20',C) LOOP plan:=plan||k||' '; END LOOP;
 IF plan NOT LIKE '%gm_r47_submissions_queue_idx%' OR plan LIKE '%Sort%' THEN RAISE EXCEPTION 'plan does not use the index: %',plan; END IF;
 -- the owner reads the queue (empty is fine); a stranger is refused
 j:=public.gm_admin_submission_queue(O,C,'ALL',NULL,NULL,20);
 IF j IS NULL THEN RAISE EXCEPTION 'owner queue null'; END IF;
 ok:=false; BEGIN PERFORM public.gm_admin_submission_queue(X,C,'ALL',NULL,NULL,20); EXCEPTION WHEN insufficient_privilege THEN ok:=true; END;
 IF NOT ok THEN RAISE EXCEPTION 'stranger read the queue'; END IF;
 -- bad input
 ok:=false; BEGIN PERFORM public.gm_admin_submission_queue(O,C,'MAYBE',NULL,NULL,20); EXCEPTION WHEN invalid_parameter_value THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION 'bad status'; END IF;
 ok:=false; BEGIN PERFORM public.gm_admin_submission_queue(O,C,'ALL',NULL,NULL,51); EXCEPTION WHEN invalid_parameter_value THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION 'limit 51'; END IF;
 ok:=false; BEGIN PERFORM public.gm_admin_submission_queue(O,C,'ALL',now(),NULL,20); EXCEPTION WHEN invalid_parameter_value THEN ok:=true; END; IF NOT ok THEN RAISE EXCEPTION 'half cursor'; END IF;
 IF has_function_privilege('anon','public.gm_admin_submission_queue(uuid,uuid,text,timestamp with time zone,uuid,integer)','EXECUTE')
  OR has_function_privilege('authenticated','public.gm_admin_submission_queue(uuid,uuid,text,timestamp with time zone,uuid,integer)','EXECUTE') THEN RAISE EXCEPTION 'queue open to browser roles'; END IF;
 RAISE NOTICE 'R47 PASS';
END $t$;
ROLLBACK;
