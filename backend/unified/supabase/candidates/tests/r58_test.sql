-- R58 acceptance on the full chain (finish 2, A2). Runs the existing backend/unified/tests/r58_automations_analytics_pg17.sql, which was written for R58 and
-- covers: automations, analytics and transfers: owner/operator only, bad input refused. It passed only as an optional extra (SQL_CHAIN_EXTRA) before; here it is part of the required chain.
-- Then: no R58 function is executable by the browser roles (anon, authenticated). Prints PASS.
\set ON_ERROR_STOP 1
\ir ../../../tests/r58_automations_analytics_pg17.sql
DO $t$ DECLARE bad text; BEGIN
 SELECT string_agg(p.oid::regprocedure::text,', ') INTO bad FROM pg_proc p JOIN pg_namespace s ON s.oid=p.pronamespace
  WHERE s.nspname='public' AND p.proname LIKE 'gm\_r58\_%' AND (has_function_privilege('anon',p.oid,'EXECUTE') OR has_function_privilege('authenticated',p.oid,'EXECUTE'));
 IF bad IS NOT NULL THEN RAISE EXCEPTION 'R58 functions open to browser roles: %',bad; END IF;
 RAISE NOTICE 'R58 PASS';
END $t$;
