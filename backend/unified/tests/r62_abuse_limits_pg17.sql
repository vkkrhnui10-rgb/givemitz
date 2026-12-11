-- R62 abuse limits: DB behaviour on a DISPOSABLE cluster (local PG16 harness / PG17), always rolled back.
-- Prints R62_DB_QA_PASS. Run: psql -v ON_ERROR_STOP=1 -d <copy of gm_tpl> -f tests/r62_abuse_limits_pg17.sql
BEGIN;
DO $t$
DECLARE r jsonb; i integer; ip text:=repeat('a',32); ip2 text:=repeat('b',32); cr text:=repeat('c',32); n integer; refused boolean;
BEGIN
 -- privileges: service role only; the browser roles can neither call nor read
 IF has_function_privilege('anon','public.gm_r62_rate_take(text,text,text)','EXECUTE')
  OR has_function_privilege('authenticated','public.gm_r62_rate_take(text,text,text)','EXECUTE')
  OR NOT has_function_privilege('service_role','public.gm_r62_rate_take(text,text,text)','EXECUTE')
  OR has_table_privilege('service_role','public.gm_r62_rate_buckets','SELECT')
  OR has_table_privilege('anon','public.gm_r62_rate_rules','SELECT') THEN RAISE EXCEPTION 'R62 acl'; END IF;

 -- burst: 'recover' cred capacity 10 → 10 allowed, the 11th refused with a retry hint, the network bucket untouched by that refusal
 FOR i IN 1..10 LOOP
  r:=public.gm_r62_rate_take('recover',NULL,cr);
  IF (r->>'allowed')::boolean IS NOT TRUE THEN RAISE EXCEPTION 'R62 burst % refused: %',i,r; END IF;
 END LOOP;
 r:=public.gm_r62_rate_take('recover',NULL,cr);
 IF (r->>'allowed')::boolean OR r->>'scope'<>'cred' OR (r->>'retry_after')::int NOT BETWEEN 1 AND 60 THEN RAISE EXCEPTION 'R62 11th: %',r; END IF;
 -- a refused request does not consume (repeat refusals keep the same short wait, no lock-out spiral)
 FOR i IN 1..50 LOOP r:=public.gm_r62_rate_take('recover',NULL,cr); END LOOP;
 IF (r->>'retry_after')::int>60 THEN RAISE EXCEPTION 'R62 spiral: %',r; END IF;
 -- refill: one minute later one token is back (refill 1/min)
 UPDATE public.gm_r62_rate_buckets SET updated_at=updated_at-interval '61 seconds' WHERE route='recover' AND kind='cred';
 r:=public.gm_r62_rate_take('recover',NULL,cr);
 IF (r->>'allowed')::boolean IS NOT TRUE THEN RAISE EXCEPTION 'R62 refill: %',r; END IF;
 r:=public.gm_r62_rate_take('recover',NULL,cr);
 IF (r->>'allowed')::boolean THEN RAISE EXCEPTION 'R62 refill took more than one token'; END IF;

 -- network bucket refuses first and then the credential bucket is not touched
 FOR i IN 1..30 LOOP r:=public.gm_r62_rate_take('recover',ip,NULL); END LOOP;
 IF (r->>'allowed')::boolean IS NOT TRUE THEN RAISE EXCEPTION 'R62 ip burst: %',r; END IF;
 SELECT count(*) INTO n FROM public.gm_r62_rate_buckets WHERE route='recover' AND kind='cred' AND key_hash=repeat('d',32);
 r:=public.gm_r62_rate_take('recover',ip,repeat('d',32));
 IF (r->>'allowed')::boolean OR r->>'scope'<>'ip' OR EXISTS(SELECT 1 FROM public.gm_r62_rate_buckets WHERE key_hash=repeat('d',32)) THEN
  RAISE EXCEPTION 'R62 ip first: %',r; END IF;
 -- another network is independent
 r:=public.gm_r62_rate_take('recover',ip2,repeat('d',32));
 IF (r->>'allowed')::boolean IS NOT TRUE THEN RAISE EXCEPTION 'R62 independence: %',r; END IF;

 -- kill switch: a disabled rule (or an unknown route) never refuses and stores nothing
 UPDATE public.gm_r62_rate_rules SET enabled=false WHERE route='recover';
 FOR i IN 1..40 LOOP r:=public.gm_r62_rate_take('recover',ip,cr); END LOOP;
 IF (r->>'allowed')::boolean IS NOT TRUE THEN RAISE EXCEPTION 'R62 kill switch: %',r; END IF;
 UPDATE public.gm_r62_rate_rules SET enabled=true WHERE route='recover';
 r:=public.gm_r62_rate_take('no_such_route',ip,cr);
 IF (r->>'allowed')::boolean IS NOT TRUE OR EXISTS(SELECT 1 FROM public.gm_r62_rate_buckets WHERE route='no_such_route') THEN RAISE EXCEPTION 'R62 unknown route'; END IF;

 -- only HMAC-shaped keys are stored: an IP address or a raw token is refused
 refused:=false; BEGIN PERFORM public.gm_r62_rate_take('join','203.0.113.7',NULL); EXCEPTION WHEN sqlstate '22023' THEN refused:=true; END;
 IF NOT refused THEN RAISE EXCEPTION 'R62 raw ip stored'; END IF;
 refused:=false; BEGIN PERFORM public.gm_r62_rate_take('report',NULL,repeat('f',64)); EXCEPTION WHEN sqlstate '22023' THEN refused:=true; END;
 IF NOT refused THEN RAISE EXCEPTION 'R62 raw token stored'; END IF;
 refused:=false; BEGIN INSERT INTO public.gm_r62_rate_rules(route,kind,capacity,refill_per_min) VALUES ('slow','ip',100,1); EXCEPTION WHEN check_violation THEN refused:=true; END;
 IF NOT refused THEN RAISE EXCEPTION 'R62 rule that keeps state over an hour accepted'; END IF;

 -- cleanup: idle rows (full again) go, fresh rows stay; the opportunistic pass runs at most every 5 minutes
 UPDATE public.gm_r62_rate_buckets SET updated_at=clock_timestamp()-interval '2 hours' WHERE key_hash=ip2;
 UPDATE public.gm_r62_rate_meta SET last_cleanup='-infinity';
 r:=public.gm_r62_rate_take('join',repeat('e',32),NULL);
 IF EXISTS(SELECT 1 FROM public.gm_r62_rate_buckets WHERE key_hash=ip2) OR NOT EXISTS(SELECT 1 FROM public.gm_r62_rate_buckets WHERE key_hash=ip)
  OR (SELECT last_cleanup FROM public.gm_r62_rate_meta)<clock_timestamp()-interval '1 minute' THEN RAISE EXCEPTION 'R62 cleanup'; END IF;
 IF (public.gm_r62_rate_stats()->>'rows')::int<1 THEN RAISE EXCEPTION 'R62 stats'; END IF;

 -- the credential bucket of a report: 60 burst, refused on the 61st, independent per credential
 FOR i IN 1..60 LOOP r:=public.gm_r62_rate_take('report',NULL,repeat('1',32)); END LOOP;
 IF (r->>'allowed')::boolean IS NOT TRUE THEN RAISE EXCEPTION 'R62 report burst'; END IF;
 IF (public.gm_r62_rate_take('report',NULL,repeat('1',32))->>'allowed')::boolean THEN RAISE EXCEPTION 'R62 report 61st'; END IF;
 IF (public.gm_r62_rate_take('report',NULL,repeat('2',32))->>'allowed')::boolean IS NOT TRUE THEN RAISE EXCEPTION 'R62 report other cred'; END IF;
 IF (public.gm_r62_rate_stats()->'by_route'->>'report:cred')::int<>1 THEN RAISE EXCEPTION 'R62 stats by route'; END IF;
 -- performance: the R58 analytics screen plans per call (generic plans scan every profile of the platform)
 IF to_regprocedure('public.gm_r58_analytics(uuid,uuid,integer)') IS NOT NULL AND NOT EXISTS(SELECT 1 FROM pg_proc
    WHERE oid='public.gm_r58_analytics(uuid,uuid,integer)'::regprocedure AND 'plan_cache_mode=force_custom_plan'=ANY(proconfig)) THEN
  RAISE EXCEPTION 'R62 analytics plan mode'; END IF;
 RAISE NOTICE 'R62 checks done';
END $t$;
-- Re-applying the candidate is refused by its drift guard: checked by psql -f in the evidence (it raises R62_VERSION_DRIFT).
SELECT 'R62_DB_QA_PASS';
ROLLBACK;
