-- Disposable-PG acceptance for R83 (join limit per network). Run after the full chain through R83. Prints PASS.
\set ON_ERROR_STOP 1
BEGIN;
DO $t$ DECLARE r record; i int; ok int:=0; v jsonb; k text:=repeat('a',32); BEGIN
 SELECT * INTO r FROM public.gm_r62_rate_rules WHERE route='join' AND kind='ip';
 IF r.capacity<>1000 OR r.refill_per_min<>500 OR NOT r.enabled THEN RAISE EXCEPTION 'join/ip: %', r; END IF;
 -- 400 joins from one network in a burst all pass (was 120)
 FOR i IN 1..400 LOOP v:=public.gm_r62_rate_take('join',k,NULL); IF (v->>'allowed')::boolean THEN ok:=ok+1; END IF; END LOOP;
 IF ok<>400 THEN RAISE EXCEPTION 'burst of 400 allowed only %', ok; END IF;
 -- the other rows are unchanged
 IF (SELECT count(*) FROM public.gm_r62_rate_rules)<>19 OR (SELECT capacity FROM public.gm_r62_rate_rules WHERE route='recover' AND kind='ip')<>30 THEN RAISE EXCEPTION 'other rules changed'; END IF;
 RAISE NOTICE 'R83 PASS';
END $t$;
ROLLBACK;
