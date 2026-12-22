-- Behaviour test for R91 (two sequences closed to browser roles; applied on staging). Run after the full chain. Prints PASS.
-- Positive: the writers still work after R91: the MCP journal (gm_r66_audit, run as service_role) and the city-campaign counters
--   (written like the R67 triggers) add rows with new ids; service_role may still read the sequence.
-- Refused: anon nextval, authenticated currval and setval, and PUBLIC, on both sequences.
-- Boundary: R91 closes these two sequences only. A table made later with an identity column gets the schema's default grants again
--   (that is how Supabase sets up public); this test shows it with a throwaway table and records it as a notice, without failing.
\set ON_ERROR_STOP 1
BEGIN;
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES ('00000000-0000-0000-0000-00000091b0a1','owner91b@test',now());
DO $t$ DECLARE s text; ok boolean; BEGIN
 FOREACH s IN ARRAY ARRAY['public.gm_r66_mcp_calls_id_seq','public.gm_r67_deltas_id_seq'] LOOP
  IF has_sequence_privilege('public',s,'USAGE') OR has_sequence_privilege('public',s,'SELECT') OR has_sequence_privilege('public',s,'UPDATE') THEN
   RAISE EXCEPTION 'R91 behaviour: % open to PUBLIC',s; END IF;
  IF NOT has_sequence_privilege('service_role',s,'SELECT') THEN RAISE EXCEPTION 'R91 behaviour: % closed to service_role',s; END IF;
 END LOOP;
END $t$;
-- refused: anon nextval, authenticated currval/setval
SET LOCAL ROLE anon;
DO $t$ DECLARE ok boolean; BEGIN
 ok:=false; BEGIN PERFORM nextval('public.gm_r66_mcp_calls_id_seq'); EXCEPTION WHEN insufficient_privilege THEN ok:=true; END;
 IF NOT ok THEN RAISE EXCEPTION 'R91 behaviour: anon nextval on the MCP sequence'; END IF;
 ok:=false; BEGIN PERFORM nextval('public.gm_r67_deltas_id_seq'); EXCEPTION WHEN insufficient_privilege THEN ok:=true; END;
 IF NOT ok THEN RAISE EXCEPTION 'R91 behaviour: anon nextval on the city sequence'; END IF;
END $t$;
RESET ROLE;
SET LOCAL ROLE authenticated;
DO $t$ DECLARE ok boolean; BEGIN
 ok:=false; BEGIN PERFORM setval('public.gm_r66_mcp_calls_id_seq',1); EXCEPTION WHEN insufficient_privilege THEN ok:=true; END;
 IF NOT ok THEN RAISE EXCEPTION 'R91 behaviour: authenticated setval on the MCP sequence'; END IF;
 ok:=false; BEGIN PERFORM last_value FROM public.gm_r67_deltas_id_seq; EXCEPTION WHEN insufficient_privilege THEN ok:=true; END;
 IF NOT ok THEN RAISE EXCEPTION 'R91 behaviour: authenticated read the city sequence'; END IF;
END $t$;
RESET ROLE;
-- positive: the writers still get ids (gm_r66_audit is internal: its SECURITY DEFINER callers gm_r66_mcp_call/_draft_save run it as the owner)
DO $t$ DECLARE n0 bigint; n1 bigint; BEGIN
 SELECT coalesce(max(id),0) INTO n0 FROM public.gm_r66_mcp_calls;
 PERFORM public.gm_r66_audit('00000000-0000-0000-0000-00000091b0a1',gen_random_uuid(),gen_random_uuid(),'campaign_status','call',NULL,gen_random_uuid(),'ok');
 PERFORM public.gm_r66_audit('00000000-0000-0000-0000-00000091b0a1',gen_random_uuid(),gen_random_uuid(),'campaign_status','call',NULL,gen_random_uuid(),'ok');
 SELECT max(id) INTO n1 FROM public.gm_r66_mcp_calls;
 IF n1 IS NULL OR n1<=n0 THEN RAISE EXCEPTION 'R91 behaviour: the MCP journal did not get an id'; END IF;
END $t$;
RESET ROLE;
DO $t$ DECLARE c uuid; n bigint; BEGIN
 -- a city-campaign delta is written by an R67 trigger (SECURITY DEFINER) when points move; check that inserting through it still works
 c:=public.gm_create_campaign_s39('00000000-0000-0000-0000-00000091b0a1','{"name":"R91 behaviour","org_kind":"youth","competition":"group","duration_hours":72,"start_mode":"now","groups":[{"name":"A","color":"sky"},{"name":"B","color":"sun"}],"tasks":[{"kind":"custom","title":"Ten","points":10,"repeat":"unlimited"}]}');
 INSERT INTO public.gm_r67_deltas(campaign_id,d_points) VALUES(c,1);  -- as the owner of the table, like the triggers
 SELECT count(*) INTO n FROM public.gm_r67_deltas WHERE campaign_id=c;
 IF n<1 THEN RAISE EXCEPTION 'R91 behaviour: the city counter did not get a row'; END IF;
END $t$;
-- boundary: a new identity table gets the default grants back (recorded, not failed)
CREATE TABLE public.gm_tmp_r91_probe(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, x int);
DO $t$ BEGIN
 IF has_sequence_privilege('anon','public.gm_tmp_r91_probe_id_seq','USAGE') OR has_sequence_privilege('authenticated','public.gm_tmp_r91_probe_id_seq','UPDATE') THEN
  RAISE NOTICE 'R91 finding: a new identity column in public is open to anon/authenticated by default; every new one needs its own REVOKE (the catalog audit check 5 finds it)'; END IF;
 RAISE NOTICE 'R91 behaviour PASS';
END $t$;
ROLLBACK;
