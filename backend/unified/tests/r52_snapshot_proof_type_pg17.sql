-- R52 (proof type + task points in public snapshot v2). DISPOSABLE PG ONLY, after candidates through R52. Rolled back.
-- Every mission carries proof_mode = missions.proof_mode and points_per_step = missions.points_per_step; no other proof key.
\set ON_ERROR_STOP on
BEGIN;
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES ('c5200000-0000-4000-8000-000000000001','r52owner@example.invalid',now());
SET LOCAL ROLE service_role;
DO $qa$ DECLARE o uuid:='c5200000-0000-4000-8000-000000000001'; c uuid; m uuid; v int; snap jsonb; x jsonb;
BEGIN
 c:=public.gm_create_campaign_s39(o,'{"name":"R52 QA","org_kind":"youth","competition":"none","duration_hours":24,"start_mode":"now","tasks":[{"kind":"custom","title":"Photo task","points":12,"repeat":"unlimited"},{"kind":"good-deed","title":"Plain task","points":4,"repeat":"daily"}]}');
 SELECT id,version INTO m,v FROM public.missions WHERE campaign_id=c AND title='Photo task';
 PERFORM public.gm_save_mission_s39(o,c,m,v,'{"proof_mode":"OPTIONAL"}');
 PERFORM public.gm_activate_free(o,c);
 snap:=public.gm_public_snapshot_payload_v2(c);
 IF jsonb_array_length(snap->'missions')<>2 THEN RAISE EXCEPTION 'missions'; END IF;
 FOR x IN SELECT value FROM jsonb_array_elements(snap->'missions') LOOP
  IF x->>'proof_mode' IS DISTINCT FROM (SELECT proof_mode FROM public.missions WHERE id=(x->>'id')::uuid)
   OR (x->>'points_per_step')::int IS DISTINCT FROM (SELECT points_per_step FROM public.missions WHERE id=(x->>'id')::uuid) THEN RAISE EXCEPTION 'mission fields: %',x; END IF;
  IF EXISTS(SELECT 1 FROM jsonb_object_keys(x) k WHERE k ~ 'proof' AND k<>'proof_mode') THEN RAISE EXCEPTION 'extra proof key: %',x; END IF;
 END LOOP;
 IF (SELECT y->>'proof_mode' FROM jsonb_array_elements(snap->'missions') y WHERE y->>'id'=m::text)<>'OPTIONAL'
  OR (SELECT y->>'points_per_step' FROM jsonb_array_elements(snap->'missions') y WHERE y->>'id'=m::text)<>'12' THEN RAISE EXCEPTION 'values'; END IF;
END $qa$;
RESET ROLE;
SELECT 'R52_DB_QA_PASS' AS result;
ROLLBACK;
