-- R59 candidate: mission rules (multi-step tasks, tasks unlocked by other tasks, group tasks, campaign-wide shared
-- challenges) and photo-proof retention. NOT APPLIED. Disposable PG first. 2026-12-11, Claude (worker E, participant).
-- Needs R3 (private proof) and R54 (game modules). Never edits applied migration history. Redefines NO existing function.
-- One engine: every report still goes gm_submit -> submissions -> gm_approve -> score_ledger. No new points table.
--  * gm_r59_mission_rules: one optional row per mission. SOLO (steps 1..10), GROUP (the participant's group reaches
--    `target` approved reports together) or SHARED (the whole campaign reaches `target`). `requires`: up to 3 missions that
--    must be COMPLETE for this participant first (SOLO: own approved >= steps; GROUP: own group reached target; SHARED:
--    campaign reached target). No cycles. Owner only (gm_r59_save_mission_rules), optimistic version, audited.
--  * BEFORE INSERT trigger on submissions (after the schedule trigger, alphabetical): refuses a locked task (P2103
--    'Mission locked') and a finished one (P2101 'Mission complete'). Both codes already map in gm_submit_batch
--    (CAMPAIGN_NOT_ACTIVE / DAILY_LIMIT_REACHED); the client knows the lock from gm_r59_participant_missions and shows its own
--    text. Counts use APPROVED reports only (pending never counts), so an overshoot past a target is possible and harmless.
--  * Reads: gm_r59_participant_missions (credential, own + own group + campaign totals, no names), gm_r59_admin_mission_rules
--    (owner, per-group totals). Nothing is added to the public snapshot.
--  * Photo proof retention (R3 left it to policy): proofs are deleted 30 days after the run ends; a campaign may also choose
--    delete-on-reject; unattached uploads after the existing 1 hour grace. gm_r59_proof_retention_claim marks DELETING
--    (service role, SKIP LOCKED, bounded) and returns object keys; the campaign-proof Edge deletes the object, verifies 404,
--    then gm_r59_proof_retention_finish marks DELETED. A DELETING proof is never readable (gm_proof_read reads ATTACHED only).
BEGIN;
DO $guard$ BEGIN
 IF to_regclass('public.gm_private_proofs') IS NULL OR to_regclass('public.gm_r54_quiz_keys') IS NULL
  OR NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgname='gm_mission_schedule_before_insert' AND tgrelid='public.submissions'::regclass)
  OR NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgname='gm_private_proof_attach' AND tgrelid='public.submissions'::regclass) THEN
  RAISE EXCEPTION 'R59_VERSION_DRIFT: R3/R54 not applied' USING errcode='55000'; END IF;
 IF to_regclass('public.gm_r59_mission_rules') IS NOT NULL OR to_regclass('public.gm_r59_proof_settings') IS NOT NULL
  OR to_regprocedure('public.gm_r59_rules_check()') IS NOT NULL THEN
  RAISE EXCEPTION 'R59_VERSION_DRIFT: already applied' USING errcode='55000'; END IF;
 -- The codes this candidate relies on must still map as described above (read-only check, no redefinition).
 IF position('''P2101'',''P2102''' IN pg_get_functiondef('public.gm_submit_batch(jsonb)'::regprocedure))=0
  OR position('v_state=''P2103''' IN pg_get_functiondef('public.gm_submit_batch(jsonb)'::regprocedure))=0 THEN
  RAISE EXCEPTION 'R59_VERSION_DRIFT: gm_submit_batch error mapping changed' USING errcode='55000'; END IF;
 IF NOT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='campaign_runs' AND column_name='ends_at') THEN
  RAISE EXCEPTION 'R59_VERSION_DRIFT: campaign_runs.ends_at missing' USING errcode='55000'; END IF;
END $guard$;

CREATE TABLE public.gm_r59_mission_rules (
 mission_id uuid PRIMARY KEY,
 campaign_id uuid NOT NULL,
 kind text NOT NULL DEFAULT 'SOLO' CHECK (kind IN ('SOLO','GROUP','SHARED')),
 steps smallint NOT NULL DEFAULT 1 CHECK (steps BETWEEN 1 AND 10),
 target integer CHECK (target BETWEEN 1 AND 1000000),
 requires uuid[] NOT NULL DEFAULT '{}' CHECK (cardinality(requires)<=3 AND array_position(requires,NULL) IS NULL),
 version integer NOT NULL DEFAULT 1 CHECK (version BETWEEN 1 AND 2147483646),
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 FOREIGN KEY (mission_id,campaign_id) REFERENCES public.missions(id,campaign_id) ON DELETE CASCADE,
 CHECK ((kind='SOLO')=(target IS NULL)),
 CHECK (kind='SOLO' OR steps=1),
 CHECK (NOT (mission_id=ANY(requires))),
 CHECK (kind<>'SOLO' OR steps>1 OR cardinality(requires)>0)
);
CREATE INDEX gm_r59_mission_rules_campaign ON public.gm_r59_mission_rules(campaign_id);
-- Approved totals per mission (group/shared progress, unlock checks). Partial: only approved rows.
CREATE INDEX gm_r59_submissions_mission_approved ON public.submissions(mission_id,run_id) WHERE status='APPROVED';
ALTER TABLE public.gm_r59_mission_rules ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.gm_r59_mission_rules FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.gm_r59_mission_rules TO service_role;

CREATE TABLE public.gm_r59_proof_settings (
 campaign_id uuid PRIMARY KEY REFERENCES public.campaigns(id) ON DELETE CASCADE,
 delete_on_reject boolean NOT NULL DEFAULT false,
 version integer NOT NULL DEFAULT 1 CHECK (version BETWEEN 1 AND 2147483646),
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE public.gm_r59_proof_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.gm_r59_proof_settings FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE ON public.gm_r59_proof_settings TO service_role;
CREATE INDEX gm_r59_private_proofs_live ON public.gm_private_proofs(created_at,id) WHERE state<>'DELETED';

-- The retention policy as data (one place; the app shows the same numbers).
CREATE FUNCTION public.gm_r59_proof_policy() RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 SELECT '{"retention_days_after_end":30,"unattached_grace_hours":1,"delete_on_reject_default":false}'::jsonb
$$;

-- Is a mission COMPLETE for this participant (approved reports only)? No rule row = one approved report.
CREATE FUNCTION public.gm_r59_complete(p_run uuid,p_profile uuid,p_group uuid,p_mission uuid) RETURNS boolean
LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE r public.gm_r59_mission_rules%ROWTYPE;
BEGIN
 SELECT * INTO r FROM public.gm_r59_mission_rules WHERE mission_id=p_mission;
 IF NOT FOUND OR r.kind='SOLO' THEN
  RETURN (SELECT count(*) FROM public.submissions s WHERE s.run_id=p_run AND s.profile_id=p_profile AND s.mission_id=p_mission AND s.status='APPROVED')>=coalesce(r.steps,1);
 ELSIF r.kind='GROUP' THEN
  RETURN p_group IS NOT NULL AND (SELECT count(*) FROM public.submissions s JOIN public.participant_profiles p ON p.id=s.profile_id AND p.campaign_id=s.campaign_id
   WHERE s.mission_id=p_mission AND s.run_id=p_run AND s.status='APPROVED' AND p.group_id=p_group)>=r.target;
 END IF;
 RETURN (SELECT count(*) FROM public.submissions s WHERE s.mission_id=p_mission AND s.run_id=p_run AND s.status='APPROVED')>=r.target;
END $$;

CREATE FUNCTION public.gm_r59_rules_check() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r public.gm_r59_mission_rules%ROWTYPE; g uuid; req uuid;
BEGIN
 SELECT * INTO r FROM public.gm_r59_mission_rules WHERE mission_id=NEW.mission_id AND campaign_id=NEW.campaign_id;
 IF NOT FOUND THEN RETURN NEW; END IF;
 SELECT group_id INTO g FROM public.participant_profiles WHERE id=NEW.profile_id AND campaign_id=NEW.campaign_id;
 FOREACH req IN ARRAY r.requires LOOP
  IF NOT public.gm_r59_complete(NEW.run_id,NEW.profile_id,g,req) THEN RAISE EXCEPTION 'Mission locked' USING errcode='P2103'; END IF;
 END LOOP;
 IF r.kind='GROUP' AND g IS NULL THEN RAISE EXCEPTION 'Mission locked' USING errcode='P2103'; END IF;
 IF r.kind='SOLO' AND r.steps>1 AND (SELECT count(*) FROM public.submissions s WHERE s.run_id=NEW.run_id AND s.profile_id=NEW.profile_id AND s.mission_id=NEW.mission_id AND s.status<>'REJECTED')>=r.steps
  THEN RAISE EXCEPTION 'Mission complete' USING errcode='P2101'; END IF;
 IF r.kind<>'SOLO' AND public.gm_r59_complete(NEW.run_id,NEW.profile_id,g,NEW.mission_id) THEN RAISE EXCEPTION 'Mission complete' USING errcode='P2101'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER gm_r59_mission_rules_before_insert BEFORE INSERT ON public.submissions FOR EACH ROW EXECUTE FUNCTION public.gm_r59_rules_check();

CREATE FUNCTION public.gm_r59_rule_json(r public.gm_r59_mission_rules) RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 SELECT jsonb_build_object('mission_id',r.mission_id,'kind',r.kind,'steps',r.steps,'target',r.target,'requires',to_jsonb(r.requires),'version',r.version)
$$;

-- Owner: set or clear the rules of one mission. p_version = the rule version read (0 when there is none).
-- p_rules = {"kind":"SOLO|GROUP|SHARED","steps":1..10,"target":int|null,"requires":[uuid,...]}; a plain rule (SOLO, 1 step,
-- nothing required) deletes the row.
CREATE FUNCTION public.gm_r59_save_mission_rules(p_owner uuid,p_campaign uuid,p_mission uuid,p_version integer,p_rules jsonb)
RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE c public.campaigns%ROWTYPE; m public.missions%ROWTYPE; cur public.gm_r59_mission_rules%ROWTYPE; v_kind text; v_steps int; v_target int;
 v_req uuid[]; v_has boolean; v_plain boolean; x jsonb; v_out public.gm_r59_mission_rules%ROWTYPE;
BEGIN
 IF p_owner IS NULL OR p_campaign IS NULL OR p_mission IS NULL OR p_version IS NULL OR p_version<0 OR jsonb_typeof(p_rules) IS DISTINCT FROM 'object'
  OR EXISTS(SELECT 1 FROM jsonb_object_keys(p_rules) k WHERE k NOT IN ('kind','steps','target','requires')) THEN
  RAISE EXCEPTION 'Invalid mission rules' USING errcode='22023'; END IF;
 IF NOT public.gm_s46_actor_allowed(p_owner) OR NOT public.gm_s42_owner(p_owner,p_campaign) THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 SELECT * INTO c FROM public.campaigns WHERE id=p_campaign FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 IF c.status NOT IN ('DRAFT','FREE_ACTIVE','LIVE') THEN RAISE EXCEPTION 'Campaign settings are read-only' USING errcode='23514'; END IF;
 SELECT * INTO m FROM public.missions WHERE id=p_mission AND campaign_id=p_campaign FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 SELECT * INTO cur FROM public.gm_r59_mission_rules WHERE mission_id=p_mission FOR UPDATE;
 v_has:=FOUND;
 IF p_version<>(CASE WHEN v_has THEN cur.version ELSE 0 END) THEN RAISE EXCEPTION 'Version conflict' USING errcode='23505'; END IF;
 v_kind:=coalesce(p_rules->>'kind','SOLO');
 IF v_kind NOT IN ('SOLO','GROUP','SHARED') OR (p_rules ? 'steps' AND jsonb_typeof(p_rules->'steps')<>'number')
  OR (p_rules ? 'target' AND jsonb_typeof(p_rules->'target') NOT IN ('number','null'))
  OR (p_rules ? 'requires' AND jsonb_typeof(p_rules->'requires')<>'array') THEN RAISE EXCEPTION 'Invalid mission rules' USING errcode='22023'; END IF;
 v_steps:=coalesce((p_rules->>'steps')::numeric,1); v_target:=(p_rules->>'target')::numeric;
 IF v_steps NOT BETWEEN 1 AND 10 OR (p_rules->>'steps')::numeric<>trunc((p_rules->>'steps')::numeric) OR (p_rules->>'target')::numeric<>trunc((p_rules->>'target')::numeric)
  OR (v_kind='SOLO' AND v_target IS NOT NULL) OR (v_kind<>'SOLO' AND (v_target IS NULL OR v_target NOT BETWEEN 1 AND (CASE v_kind WHEN 'GROUP' THEN 100000 ELSE 1000000 END) OR v_steps<>1))
  OR jsonb_array_length(coalesce(p_rules->'requires','[]'))>3 THEN RAISE EXCEPTION 'Invalid mission rules' USING errcode='22023'; END IF;
 v_req:='{}';
 FOR x IN SELECT value FROM jsonb_array_elements(coalesce(p_rules->'requires','[]')) LOOP
  IF jsonb_typeof(x)<>'string' OR x#>>'{}' !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' THEN RAISE EXCEPTION 'Invalid mission rules' USING errcode='22023'; END IF;
  IF (x#>>'{}')::uuid=p_mission OR (x#>>'{}')::uuid=ANY(v_req) OR NOT EXISTS(SELECT 1 FROM public.missions WHERE id=(x#>>'{}')::uuid AND campaign_id=p_campaign) THEN
   RAISE EXCEPTION 'Invalid required mission' USING errcode='22023'; END IF;
  v_req:=v_req||(x#>>'{}')::uuid;
 END LOOP;
 -- A quiz is one answer: never multi-step or shared.
 IF EXISTS(SELECT 1 FROM public.gm_r54_quiz_keys k WHERE k.mission_id=p_mission) AND (v_kind<>'SOLO' OR v_steps>1) THEN RAISE EXCEPTION 'Invalid mission rules' USING errcode='22023'; END IF;
 IF v_steps>1 AND m.repeat_mode='ONCE' THEN RAISE EXCEPTION 'A multi-step task cannot be once-only' USING errcode='22023'; END IF;
 IF v_kind='GROUP' AND NOT EXISTS(SELECT 1 FROM public.campaign_groups WHERE campaign_id=p_campaign) THEN RAISE EXCEPTION 'Campaign has no groups' USING errcode='22023'; END IF;
 -- No cycle: nothing this mission requires may (transitively, via saved rules) require this mission.
 IF cardinality(v_req)>0 AND EXISTS(
  WITH RECURSIVE walk(id,depth) AS (SELECT unnest(v_req),1 UNION SELECT unnest(r.requires),w.depth+1 FROM walk w JOIN public.gm_r59_mission_rules r ON r.mission_id=w.id WHERE w.depth<20)
  SELECT 1 FROM walk WHERE id=p_mission) THEN RAISE EXCEPTION 'Required missions form a cycle' USING errcode='22023'; END IF;
 v_plain:=v_kind='SOLO' AND v_steps=1 AND cardinality(v_req)=0;
 IF v_plain THEN
  IF v_has THEN
   DELETE FROM public.gm_r59_mission_rules WHERE mission_id=p_mission;
   INSERT INTO public.audit_events(organization_id,campaign_id,actor_id,action,subject_id,metadata) VALUES(c.organization_id,c.id,p_owner,'mission.rules.cleared',p_mission,'{}'::jsonb);
  END IF;
  RETURN jsonb_build_object('mission_id',p_mission,'configured',false,'version',0,'changed',v_has);
 END IF;
 IF v_has AND cur.kind=v_kind AND cur.steps=v_steps AND cur.target IS NOT DISTINCT FROM v_target AND cur.requires=v_req THEN
  RETURN public.gm_r59_rule_json(cur)||jsonb_build_object('configured',true,'changed',false); END IF;
 INSERT INTO public.gm_r59_mission_rules(mission_id,campaign_id,kind,steps,target,requires) VALUES(p_mission,p_campaign,v_kind,v_steps,v_target,v_req)
 ON CONFLICT (mission_id) DO UPDATE SET kind=EXCLUDED.kind,steps=EXCLUDED.steps,target=EXCLUDED.target,requires=EXCLUDED.requires,
  version=public.gm_r59_mission_rules.version+1,updated_at=clock_timestamp()
 RETURNING * INTO v_out;
 INSERT INTO public.audit_events(organization_id,campaign_id,actor_id,action,subject_id,metadata)
  VALUES(c.organization_id,c.id,p_owner,'mission.rules.updated',p_mission,jsonb_build_object('kind',v_kind,'steps',v_steps,'target',v_target,'requires',to_jsonb(v_req)));
 RETURN public.gm_r59_rule_json(v_out)||jsonb_build_object('configured',true,'changed',true);
END $$;

-- Owner read: every rule of the campaign with its progress (current run; per group for GROUP, total for SHARED). No names.
CREATE FUNCTION public.gm_r59_admin_mission_rules(p_owner uuid,p_campaign uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE v_run uuid;
BEGIN
 IF p_owner IS NULL OR p_campaign IS NULL THEN RAISE EXCEPTION 'Invalid request' USING errcode='22023'; END IF;
 IF NOT public.gm_s46_actor_allowed(p_owner) OR NOT public.gm_s42_owner(p_owner,p_campaign) THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 SELECT r.id INTO v_run FROM public.campaign_runs r WHERE r.campaign_id=p_campaign ORDER BY r.starts_at DESC NULLS LAST,r.id LIMIT 1;
 RETURN jsonb_build_object('policy',public.gm_r59_proof_policy(),'rules',coalesce((SELECT jsonb_agg(public.gm_r59_rule_json(r)||jsonb_build_object(
   'done',CASE WHEN r.kind='SOLO' OR v_run IS NULL THEN NULL ELSE (SELECT count(*) FROM public.submissions s WHERE s.mission_id=r.mission_id AND s.run_id=v_run AND s.status='APPROVED') END,
   'groups',CASE WHEN r.kind<>'GROUP' OR v_run IS NULL THEN '[]'::jsonb ELSE coalesce((SELECT jsonb_agg(jsonb_build_object('group_id',g.id,'done',
     (SELECT count(*) FROM public.submissions s JOIN public.participant_profiles p ON p.id=s.profile_id AND p.campaign_id=s.campaign_id WHERE s.mission_id=r.mission_id AND s.run_id=v_run AND s.status='APPROVED' AND p.group_id=g.id)) ORDER BY g.id)
     FROM public.campaign_groups g WHERE g.campaign_id=p_campaign),'[]'::jsonb) END) ORDER BY r.mission_id)
  FROM public.gm_r59_mission_rules r WHERE r.campaign_id=p_campaign),'[]'::jsonb));
END $$;

-- Participant read (credential): own progress, own group's total, the campaign total. Never another person's data.
CREATE FUNCTION public.gm_r59_participant_missions(p_run uuid,p_profile uuid,p_credential_hash text) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE v_campaign uuid; g uuid;
BEGIN
 SELECT pp.campaign_id,pp.group_id INTO v_campaign,g FROM public.profile_credentials pc JOIN public.participant_profiles pp ON pp.id=pc.profile_id
  JOIN public.campaign_runs r ON r.campaign_id=pp.campaign_id AND r.id=p_run
  WHERE pc.profile_id=p_profile AND pc.token_hash=p_credential_hash AND pc.revoked_at IS NULL AND pc.expires_at>clock_timestamp() AND pp.archived_at IS NULL
   AND EXISTS(SELECT 1 FROM public.participations pa WHERE pa.run_id=p_run AND pa.profile_id=p_profile);
 IF v_campaign IS NULL THEN RAISE EXCEPTION 'Unauthorized profile' USING errcode='42501'; END IF;
 RETURN jsonb_build_object('group_id',g,'rules',coalesce((SELECT jsonb_agg(jsonb_build_object('mission_id',r.mission_id,'kind',r.kind,'steps',r.steps,'target',r.target,'requires',to_jsonb(r.requires),
   'done',(SELECT count(*) FROM public.submissions s WHERE s.run_id=p_run AND s.profile_id=p_profile AND s.mission_id=r.mission_id AND s.status='APPROVED'),
   'pending',(SELECT count(*) FROM public.submissions s WHERE s.run_id=p_run AND s.profile_id=p_profile AND s.mission_id=r.mission_id AND s.status='PENDING'),
   'group_done',CASE WHEN r.kind='GROUP' AND g IS NOT NULL THEN (SELECT count(*) FROM public.submissions s JOIN public.participant_profiles p ON p.id=s.profile_id AND p.campaign_id=s.campaign_id
      WHERE s.mission_id=r.mission_id AND s.run_id=p_run AND s.status='APPROVED' AND p.group_id=g) END,
   'shared_done',CASE WHEN r.kind='SHARED' THEN (SELECT count(*) FROM public.submissions s WHERE s.mission_id=r.mission_id AND s.run_id=p_run AND s.status='APPROVED') END,
   'unlocked',(r.kind<>'GROUP' OR g IS NOT NULL) AND NOT EXISTS(SELECT 1 FROM unnest(r.requires) q WHERE NOT public.gm_r59_complete(p_run,p_profile,g,q)),
   'complete',public.gm_r59_complete(p_run,p_profile,g,r.mission_id)) ORDER BY r.mission_id)
  FROM public.gm_r59_mission_rules r WHERE r.campaign_id=v_campaign),'[]'::jsonb));
END $$;

-- Owner: read (p_delete_on_reject NULL) or set the campaign's photo deletion choice.
CREATE FUNCTION public.gm_r59_proof_settings(p_actor uuid,p_campaign uuid,p_delete_on_reject boolean,p_version integer) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE c public.campaigns%ROWTYPE; s public.gm_r59_proof_settings%ROWTYPE;
BEGIN
 IF p_actor IS NULL OR p_campaign IS NULL OR (p_delete_on_reject IS NOT NULL AND (p_version IS NULL OR p_version<0)) THEN RAISE EXCEPTION 'Invalid request' USING errcode='22023'; END IF;
 IF NOT public.gm_s46_actor_allowed(p_actor) OR NOT public.gm_s42_owner(p_actor,p_campaign) THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 SELECT * INTO c FROM public.campaigns WHERE id=p_campaign FOR UPDATE;
 SELECT * INTO s FROM public.gm_r59_proof_settings WHERE campaign_id=p_campaign FOR UPDATE;
 IF p_delete_on_reject IS NULL THEN
  RETURN public.gm_r59_proof_policy()||jsonb_build_object('delete_on_reject',coalesce(s.delete_on_reject,false),'version',coalesce(s.version,0),'changed',false); END IF;
 IF p_version<>coalesce(s.version,0) THEN RAISE EXCEPTION 'Version conflict' USING errcode='23505'; END IF;
 IF coalesce(s.delete_on_reject,false)=p_delete_on_reject AND s.campaign_id IS NOT NULL THEN
  RETURN public.gm_r59_proof_policy()||jsonb_build_object('delete_on_reject',s.delete_on_reject,'version',s.version,'changed',false); END IF;
 INSERT INTO public.gm_r59_proof_settings(campaign_id,delete_on_reject) VALUES(p_campaign,p_delete_on_reject)
 ON CONFLICT (campaign_id) DO UPDATE SET delete_on_reject=EXCLUDED.delete_on_reject,version=public.gm_r59_proof_settings.version+1,updated_at=clock_timestamp()
 RETURNING * INTO s;
 INSERT INTO public.audit_events(organization_id,campaign_id,actor_id,action,subject_id,metadata)
  VALUES(c.organization_id,c.id,p_actor,'proof.settings.updated',c.id,jsonb_build_object('delete_on_reject',p_delete_on_reject));
 RETURN public.gm_r59_proof_policy()||jsonb_build_object('delete_on_reject',s.delete_on_reject,'version',s.version,'changed',true);
END $$;

-- Retention sweep (service role only; the campaign-proof Edge 'retention' action). Bounded and safe to run in parallel.
CREATE FUNCTION public.gm_r59_proof_retention_claim(p_limit integer) RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE v_out jsonb; v_days int:=(public.gm_r59_proof_policy()->>'retention_days_after_end')::int; v_grace interval:=make_interval(hours=>(public.gm_r59_proof_policy()->>'unattached_grace_hours')::int);
BEGIN
 IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 50 THEN RAISE EXCEPTION 'Invalid limit' USING errcode='22023'; END IF;
 WITH due AS (
   SELECT e.id FROM public.gm_private_proofs e JOIN public.campaign_runs r ON r.id=e.run_id AND r.campaign_id=e.campaign_id
   LEFT JOIN public.submissions s ON s.id=e.submission_id LEFT JOIN public.gm_r59_proof_settings ps ON ps.campaign_id=e.campaign_id
   WHERE e.state<>'DELETED' AND (e.state='DELETING'
    OR r.ends_at+make_interval(days=>v_days)<=clock_timestamp()
    OR (s.status='REJECTED' AND coalesce(ps.delete_on_reject,false))
    OR (e.submission_id IS NULL AND e.expires_at+v_grace<=clock_timestamp() AND e.last_attempt_at+v_grace<=clock_timestamp()))
   ORDER BY e.created_at,e.id LIMIT p_limit FOR UPDATE OF e SKIP LOCKED),
  marked AS (UPDATE public.gm_private_proofs x SET state='DELETING' FROM due WHERE x.id=due.id RETURNING x.id,x.campaign_id)
  SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'key','proofs/'||campaign_id||'/'||id||'.png') ORDER BY id),'[]'::jsonb) INTO v_out FROM marked;
 RETURN v_out;
END $$;
CREATE FUNCTION public.gm_r59_proof_retention_finish(p_id uuid) RETURNS boolean LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF p_id IS NULL THEN RAISE EXCEPTION 'Invalid proof' USING errcode='22023'; END IF;
 UPDATE public.gm_private_proofs SET state='DELETED' WHERE id=p_id AND state='DELETING';
 RETURN FOUND OR EXISTS(SELECT 1 FROM public.gm_private_proofs WHERE id=p_id AND state='DELETED');
END $$;

REVOKE ALL ON FUNCTION public.gm_r59_proof_policy(),public.gm_r59_complete(uuid,uuid,uuid,uuid),public.gm_r59_rules_check(),public.gm_r59_rule_json(public.gm_r59_mission_rules),
 public.gm_r59_save_mission_rules(uuid,uuid,uuid,integer,jsonb),public.gm_r59_admin_mission_rules(uuid,uuid),public.gm_r59_participant_missions(uuid,uuid,text),
 public.gm_r59_proof_settings(uuid,uuid,boolean,integer),public.gm_r59_proof_retention_claim(integer),public.gm_r59_proof_retention_finish(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_r59_proof_policy(),public.gm_r59_complete(uuid,uuid,uuid,uuid),public.gm_r59_rule_json(public.gm_r59_mission_rules),public.gm_r59_save_mission_rules(uuid,uuid,uuid,integer,jsonb),public.gm_r59_admin_mission_rules(uuid,uuid),
 public.gm_r59_participant_missions(uuid,uuid,text),public.gm_r59_proof_settings(uuid,uuid,boolean,integer),public.gm_r59_proof_retention_claim(integer),
 public.gm_r59_proof_retention_finish(uuid) TO service_role;

-- Verify
DO $verify$ BEGIN
 IF to_regclass('public.gm_r59_mission_rules') IS NULL OR to_regclass('public.gm_r59_proof_settings') IS NULL
  OR NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgname='gm_r59_mission_rules_before_insert' AND tgrelid='public.submissions'::regclass)
  OR has_table_privilege('anon','public.gm_r59_mission_rules','SELECT') OR has_table_privilege('authenticated','public.gm_r59_proof_settings','SELECT')
  OR has_function_privilege('anon','public.gm_r59_participant_missions(uuid,uuid,text)','EXECUTE')
  OR has_function_privilege('authenticated','public.gm_r59_proof_retention_claim(integer)','EXECUTE')
  OR (public.gm_r59_proof_policy()->>'retention_days_after_end')::int<>30 THEN
  RAISE EXCEPTION 'R59 verify failed' USING errcode='55000'; END IF;
END $verify$;
COMMIT;
