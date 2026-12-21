-- Disposable-PG acceptance for R91 (sequence grants, L18). Run after the full chain through R91. Prints PASS.
\set ON_ERROR_STOP 1
BEGIN;
DO $t$ DECLARE s text; n int; BEGIN
 FOREACH s IN ARRAY ARRAY['public.gm_r66_mcp_calls_id_seq','public.gm_r67_deltas_id_seq'] LOOP
  IF has_sequence_privilege('anon', s, 'USAGE,SELECT,UPDATE') OR has_sequence_privilege('authenticated', s, 'USAGE,SELECT,UPDATE') THEN
   RAISE EXCEPTION '% still open to anon/authenticated', s; END IF;
  IF NOT has_sequence_privilege('service_role', s, 'USAGE') THEN RAISE EXCEPTION '% lost service_role', s; END IF;
 END LOOP;
 -- the catalog audit's check 5: no sequence in public is open to anon or authenticated
 SELECT count(*) INTO n FROM pg_class c JOIN pg_namespace ns ON ns.oid=c.relnamespace
  WHERE ns.nspname='public' AND c.relkind='S'
   AND (has_sequence_privilege('anon', c.oid, 'USAGE,SELECT,UPDATE') OR has_sequence_privilege('authenticated', c.oid, 'USAGE,SELECT,UPDATE'));
 IF n<>0 THEN RAISE EXCEPTION 'sequence-grants: % still open', n; END IF;
 RAISE NOTICE 'R91 PASS';
END $t$;
-- an authenticated caller can no longer move the id forward
SET LOCAL ROLE authenticated;
DO $t$ BEGIN
 PERFORM setval('public.gm_r67_deltas_id_seq', 1000000);
 RAISE EXCEPTION 'setval as authenticated was allowed';
EXCEPTION WHEN insufficient_privilege THEN RAISE NOTICE 'R91 setval refused: PASS';
END $t$;
ROLLBACK;
