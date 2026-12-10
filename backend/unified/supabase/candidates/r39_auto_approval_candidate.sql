-- R39 candidate (local acceptance only; not deployed). 2026-12-04, Claude (product/architecture owner).
-- Approved requirement: the campaign manager chooses automatic or manual review PER MISSION (or for all missions).
-- Design, with ONE scoring engine:
--  * missions.verify_mode already allows 'AUTO_TRUSTED' (core) and R3 already forbids it together with proof
--    (CHECK proof_mode='NONE' OR verify_mode='MANUAL'). Nothing new in the table.
--  * Saving/creating a mission may now store AUTO_TRUSTED (two function bodies patched with drift guards).
--  * The submission keeps its frozen rules_snapshot (verify_mode included by gm_submit since core). An AFTER INSERT
--    trigger approves a PENDING submission whose snapshot says AUTO_TRUSTED and whose mission has no proof, by calling
--    the EXISTING public.gm_approve in the SAME transaction: same ledgers (impact/score/reward), same reviewer check,
--    same exactly-once guard. Idempotent replays insert nothing, so they never approve twice.
--  * Limits (daily, once, capacity, rate, schedule) are enforced before the insert, as today. Switching a mission's
--    mode affects new reports only; nothing is re-scored retroactively.
--  * Audit: gm_approve writes 'submission.approved' (actor = campaign owner, the accountable party); the trigger adds
--    'submission.auto_approved' so automatic decisions are distinguishable.
-- Requires R3 (proof_mode) and R38. No grant widening. No cron, no service, no client-side scoring.
BEGIN;

DO $patch$
DECLARE src text; n integer; rec record;
BEGIN
 -- 1) Mission save: accept AUTO_TRUSTED and persist the chosen mode (was hard-coded MANUAL).
 src := pg_get_functiondef('public.gm_save_mission_s39(uuid,uuid,uuid,integer,jsonb)'::regprocedure);
 IF position('AUTO_TRUSTED' IN src) > 0 THEN RAISE EXCEPTION 'R39_SAVE_MISSION_VERSION_DRIFT: already patched' USING errcode='55000'; END IF;
 FOR rec IN SELECT * FROM (VALUES
   ($a$coalesce(p_spec->>'verify_mode','')<>'MANUAL'$a$, $b$coalesce(p_spec->>'verify_mode','') NOT IN ('MANUAL','AUTO_TRUSTED')$b$),
   ($a$v_existing.verify_mode='MANUAL'$a$, $b$v_existing.verify_mode=(p_spec->>'verify_mode')$b$),
   ($a$field_schema=v_schema,verify_mode='MANUAL',is_active$a$, $b$field_schema=v_schema,verify_mode=(p_spec->>'verify_mode'),is_active$b$),
   ($a$v_schema,'MANUAL',v_active$a$, $b$v_schema,(p_spec->>'verify_mode'),v_active$b$)
 ) AS v(old_text,new_text) LOOP
  n := (length(src) - length(replace(src, rec.old_text, ''))) / length(rec.old_text);
  IF n <> 1 THEN RAISE EXCEPTION 'R39_SAVE_MISSION_VERSION_DRIFT: % (found %)', rec.old_text, n USING errcode='55000'; END IF;
  src := replace(src, rec.old_text, rec.new_text);
 END LOOP;
 EXECUTE src;

 -- 2) Wizard creation (R35 calls this inside its receipt transaction): approval MANUAL|AUTO per task.
 src := pg_get_functiondef('public.gm_create_campaign_s39(uuid,jsonb)'::regprocedure);
 IF position('AUTO_TRUSTED' IN src) > 0 THEN RAISE EXCEPTION 'R39_CREATE_VERSION_DRIFT: already patched' USING errcode='55000'; END IF;
 FOR rec IN SELECT * FROM (VALUES
   ($a$upper(coalesce(t->>'approval','MANUAL'))<>'MANUAL'$a$, $b$upper(coalesce(t->>'approval','MANUAL')) NOT IN ('MANUAL','AUTO')$b$),
   ($a$'scheduled_from',t->'scheduled_from'))$a$, $b$'scheduled_from',t->'scheduled_from','verify_mode',CASE upper(coalesce(t->>'approval','MANUAL')) WHEN 'AUTO' THEN 'AUTO_TRUSTED' ELSE 'MANUAL' END))$b$)
 ) AS v(old_text,new_text) LOOP
  n := (length(src) - length(replace(src, rec.old_text, ''))) / length(rec.old_text);
  IF n <> 1 THEN RAISE EXCEPTION 'R39_CREATE_VERSION_DRIFT: % (found %)', rec.old_text, n USING errcode='55000'; END IF;
  src := replace(src, rec.old_text, rec.new_text);
 END LOOP;
 EXECUTE src;
END $patch$;
REVOKE ALL ON FUNCTION public.gm_save_mission_s39(uuid,uuid,uuid,integer,jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.gm_create_campaign_s39(uuid,jsonb) FROM PUBLIC, anon, authenticated;

-- 3) Automatic approval through the existing approval function, in the same transaction as the report.
CREATE FUNCTION public.gm_r39_auto_approve() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $f$
DECLARE v_owner uuid; v_org uuid; v_proof text; v_result text;
BEGIN
 -- Frozen rule at report time decides, never the current mission row (no retroactive change).
 IF NEW.status <> 'PENDING' OR coalesce(NEW.rules_snapshot->>'verify_mode','MANUAL') <> 'AUTO_TRUSTED' THEN RETURN NULL; END IF;
 SELECT m.proof_mode INTO v_proof FROM public.missions m WHERE m.id = NEW.mission_id AND m.campaign_id = NEW.campaign_id;
 IF coalesce(v_proof,'NONE') <> 'NONE' THEN RETURN NULL; END IF; -- defence in depth; R3 CHECK already forbids it
 SELECT c.organization_id, o.owner_id INTO v_org, v_owner
   FROM public.campaigns c JOIN public.organizations o ON o.id = c.organization_id WHERE c.id = NEW.campaign_id;
 IF v_owner IS NULL THEN RETURN NULL; END IF; -- stays PENDING for a person: never fails the report
 v_result := public.gm_approve(v_owner, NEW.id);
 IF v_result = 'APPROVED' THEN
  INSERT INTO public.audit_events(organization_id, campaign_id, actor_id, action, subject_id)
  VALUES (v_org, NEW.campaign_id, NULL, 'submission.auto_approved', NEW.id);
 END IF;
 RETURN NULL;
END $f$;
REVOKE ALL ON FUNCTION public.gm_r39_auto_approve() FROM PUBLIC, anon, authenticated;
-- Fires after gm_private_proof_attach (alphabetical order), only for snapshot-AUTO reports.
CREATE TRIGGER gm_r39_auto_approve AFTER INSERT ON public.submissions
 FOR EACH ROW WHEN (NEW.status = 'PENDING' AND NEW.rules_snapshot->>'verify_mode' = 'AUTO_TRUSTED')
 EXECUTE FUNCTION public.gm_r39_auto_approve();

COMMIT;
