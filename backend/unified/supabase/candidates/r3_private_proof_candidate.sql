-- Forward-only candidate on verified S50+R2. NOT applied. Run atomically in PG17 first.
BEGIN;
ALTER TABLE public.missions ADD COLUMN proof_mode text NOT NULL DEFAULT 'NONE'
 CHECK (proof_mode IN ('NONE','OPTIONAL','REQUIRED') AND (proof_mode='NONE' OR verify_mode='MANUAL'));
CREATE TABLE public.gm_private_proofs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), campaign_id uuid NOT NULL, run_id uuid NOT NULL,
 mission_id uuid NOT NULL, profile_id uuid NOT NULL, group_id uuid, mission_version integer NOT NULL,
 request_id uuid NOT NULL, content_hash text NOT NULL CHECK(content_hash ~ '^[0-9a-f]{64}$'),
 content_bytes integer NOT NULL CHECK(content_bytes BETWEEN 1 AND 2097152),
 state text NOT NULL DEFAULT 'RESERVED' CHECK(state IN ('RESERVED','READY','ATTACHED','DELETING','DELETED')),
 attempts integer NOT NULL DEFAULT 1 CHECK(attempts BETWEEN 1 AND 3),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(), expires_at timestamptz NOT NULL DEFAULT (clock_timestamp()+interval '30 minutes'),
 last_attempt_at timestamptz NOT NULL DEFAULT clock_timestamp(), submission_id uuid UNIQUE REFERENCES public.submissions(id) ON DELETE RESTRICT,
 UNIQUE(run_id,profile_id,request_id),
 FOREIGN KEY(run_id,campaign_id) REFERENCES public.campaign_runs(id,campaign_id),
 FOREIGN KEY(mission_id,campaign_id) REFERENCES public.missions(id,campaign_id),
 FOREIGN KEY(profile_id,campaign_id) REFERENCES public.participant_profiles(id,campaign_id),
 FOREIGN KEY(group_id,campaign_id) REFERENCES public.campaign_groups(id,campaign_id),
 CHECK ((state IN ('RESERVED','READY') AND submission_id IS NULL) OR (state='ATTACHED' AND submission_id IS NOT NULL) OR state IN ('DELETING','DELETED'))
);
CREATE INDEX gm_private_proofs_profile ON public.gm_private_proofs(profile_id,created_at DESC);
CREATE INDEX gm_private_proofs_campaign ON public.gm_private_proofs(campaign_id,created_at DESC);
ALTER TABLE public.gm_private_proofs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.gm_private_proofs FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE ON public.gm_private_proofs TO service_role;
-- Reuse mission editor, version fence, staff scope, audit and publication invalidation.
-- Guard exact anchors so source drift cannot quietly bypass the added rule.
DO $$ DECLARE s text; a text; b text; BEGIN
 s:=pg_get_functiondef('public.gm_save_mission_s39(uuid,uuid,uuid,integer,jsonb)'::regprocedure);
 FOR a,b IN VALUES
 ('v_same boolean;', 'v_same boolean;v_proof text;'),
 ('''scheduled_from'',''is_special''))', '''scheduled_from'',''is_special'',''proof_mode''))'),
 ('v_exists:=FOUND;', 'v_exists:=FOUND; v_proof:=CASE WHEN p_spec ? ''proof_mode'' THEN p_spec->>''proof_mode'' WHEN v_exists THEN v_existing.proof_mode ELSE ''NONE'' END; IF v_proof IS NULL OR v_proof NOT IN (''NONE'',''OPTIONAL'',''REQUIRED'') THEN RAISE EXCEPTION ''Invalid proof mode'' USING errcode=''22023''; END IF; p_spec:=p_spec-''proof_mode'';'),
 ('v_same:=v_existing.title', 'v_same:=v_existing.proof_mode=v_proof AND v_existing.title'),
 ('AND (v_existing.step_size IS DISTINCT', 'AND (v_existing.proof_mode IS DISTINCT FROM v_proof OR v_existing.step_size IS DISTINCT'),
 ('is_special=v_special,version=version+1', 'is_special=v_special,proof_mode=v_proof,version=version+1'),
 ('scheduled_from,is_special) VALUES', 'scheduled_from,is_special,proof_mode) VALUES'),
 ('v_scheduled,v_special);', 'v_scheduled,v_special,v_proof);')
 LOOP IF (length(s)-length(replace(s,a,'')))/length(a)<>1 THEN RAISE EXCEPTION 'R3 mission editor source drift: %',a; END IF; s:=replace(s,a,b); END LOOP;
 EXECUTE s;
END $$;
-- Public projection contains ONLY the mission setting, never proof records or object keys.
DO $$ DECLARE s text; f regprocedure; a text; b text; BEGIN
 FOR f,a,b IN VALUES
 ('public.gm_admin_mission_catalog(uuid,uuid)'::regprocedure, '''field_schema'',m.field_schema', '''proof_mode'',m.proof_mode,''field_schema'',m.field_schema'),
 ('public.gm_s45_team_missions(uuid,uuid)'::regprocedure, 'field_schema,verify_mode,is_active', 'field_schema,proof_mode,verify_mode,is_active'),
 ('public.gm_public_snapshot_payload(uuid)'::regprocedure, '''is_special'',is_special)', '''is_special'',is_special,''proof_mode'',proof_mode)'),
 ('public.gm_public_snapshot_payload(uuid)'::regprocedure, 'repeat_mode,daily_limit,scheduled_from,is_special,created_at', 'repeat_mode,daily_limit,scheduled_from,is_special,proof_mode,created_at')
 LOOP s:=pg_get_functiondef(f); IF (length(s)-length(replace(s,a,'')))/length(a)<>1 THEN RAISE EXCEPTION 'R3 projection drift: %',f; END IF; EXECUTE replace(s,a,b); END LOOP;
END $$;
CREATE FUNCTION public.gm_proof_reserve(p_campaign uuid,p_run uuid,p_mission uuid,p_profile uuid,p_credential text,p_request uuid,p_hash text,p_bytes integer)
RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE m public.missions%ROWTYPE; p public.participant_profiles%ROWTYPE; e public.gm_private_proofs%ROWTYPE;
BEGIN
 IF p_campaign IS NULL OR p_run IS NULL OR p_mission IS NULL OR p_profile IS NULL OR p_request IS NULL OR p_hash IS NULL OR p_hash !~ '^[0-9a-f]{64}$' OR p_bytes IS NULL OR p_bytes NOT BETWEEN 1 AND 2097152 THEN RAISE EXCEPTION 'Invalid proof' USING errcode='22023'; END IF;
 PERFORM pg_advisory_xact_lock_shared(hashtextextended('givemitz:campaign:'||p_campaign::text,16016));
 PERFORM pg_advisory_xact_lock(hashtextextended('givemitz:submit-budget:'||p_run::text||':'||p_profile::text,34571));
 SELECT * INTO p FROM public.participant_profiles WHERE id=p_profile AND campaign_id=p_campaign AND archived_at IS NULL FOR SHARE;
 IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM public.profile_credentials WHERE profile_id=p_profile AND token_hash=p_credential AND revoked_at IS NULL AND expires_at>clock_timestamp()) THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 SELECT * INTO m FROM public.missions WHERE id=p_mission AND campaign_id=p_campaign AND is_active AND proof_mode<>'NONE' AND verify_mode='MANUAL';
 IF NOT FOUND OR (m.scheduled_from IS NOT NULL AND m.scheduled_from>clock_timestamp()) OR NOT EXISTS(SELECT 1 FROM public.campaign_runs r JOIN public.campaigns c ON c.id=r.campaign_id JOIN public.participations a ON a.run_id=r.id AND a.profile_id=p_profile WHERE r.id=p_run AND c.id=p_campaign AND r.status='ACTIVE' AND clock_timestamp()>=r.starts_at AND clock_timestamp()<r.ends_at AND ((r.mode='FREE' AND c.status='FREE_ACTIVE') OR (r.mode='LIVE' AND c.status='LIVE'))) THEN RAISE EXCEPTION 'Mission unavailable' USING errcode='22023'; END IF;
 IF EXISTS(SELECT 1 FROM public.submissions WHERE run_id=p_run AND profile_id=p_profile AND client_request_id=p_request) THEN RAISE EXCEPTION 'Report already exists' USING errcode='23505'; END IF;
 SELECT * INTO e FROM public.gm_private_proofs WHERE run_id=p_run AND profile_id=p_profile AND request_id=p_request FOR UPDATE;
 IF FOUND THEN
  IF e.campaign_id<>p_campaign OR e.mission_id<>p_mission OR e.group_id IS DISTINCT FROM p.group_id OR e.mission_version<>m.version OR e.content_hash<>p_hash OR e.content_bytes<>p_bytes OR e.expires_at<=clock_timestamp() OR e.state NOT IN ('RESERVED','READY') THEN RAISE EXCEPTION 'Proof conflict' USING errcode='23505'; END IF;
  IF e.state='RESERVED' THEN
   IF e.attempts>=3 THEN RAISE EXCEPTION 'Proof retry limit' USING errcode='23514'; END IF;
   UPDATE public.gm_private_proofs SET attempts=attempts+1,last_attempt_at=clock_timestamp() WHERE id=e.id RETURNING * INTO e;
  END IF;
 ELSE
  -- Campaign-wide budget is serialized only on new proof allocations.
  PERFORM pg_advisory_xact_lock(hashtextextended('givemitz:proof-quota:'||p_campaign::text,53003));
  IF (SELECT count(*) FROM public.gm_private_proofs WHERE profile_id=p_profile AND created_at>clock_timestamp()-interval '24 hours')>=20 OR (SELECT count(*) FROM public.gm_private_proofs WHERE campaign_id=p_campaign AND created_at>clock_timestamp()-interval '24 hours')>=1000 THEN RAISE EXCEPTION 'Proof quota' USING errcode='23514'; END IF;
  INSERT INTO public.gm_private_proofs(campaign_id,run_id,mission_id,profile_id,group_id,mission_version,request_id,content_hash,content_bytes) VALUES(p_campaign,p_run,p_mission,p_profile,p.group_id,m.version,p_request,p_hash,p_bytes) RETURNING * INTO e;
 END IF;
 RETURN jsonb_build_object('id',e.id,'key','proofs/'||e.campaign_id||'/'||e.id||'.png','ready',e.state='READY');
END $$;
CREATE FUNCTION public.gm_proof_commit(p_id uuid,p_profile uuid,p_credential text,p_hash text)
RETURNS boolean LANGUAGE plpgsql SET search_path='' AS $$
DECLARE e public.gm_private_proofs%ROWTYPE; g uuid;
BEGIN
 SELECT * INTO e FROM public.gm_private_proofs WHERE id=p_id AND profile_id=p_profile;
 IF NOT FOUND THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 PERFORM pg_advisory_xact_lock_shared(hashtextextended('givemitz:campaign:'||e.campaign_id::text,16016));
 PERFORM pg_advisory_xact_lock(hashtextextended('givemitz:submit-budget:'||e.run_id::text||':'||p_profile::text,34571));
 SELECT group_id INTO g FROM public.participant_profiles WHERE id=p_profile AND campaign_id=e.campaign_id AND archived_at IS NULL FOR SHARE;
 IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM public.profile_credentials WHERE profile_id=p_profile AND token_hash=p_credential AND revoked_at IS NULL AND expires_at>clock_timestamp()) THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 SELECT * INTO e FROM public.gm_private_proofs WHERE id=p_id FOR UPDATE;
 IF e.group_id IS DISTINCT FROM g OR e.content_hash IS DISTINCT FROM p_hash OR e.expires_at<=clock_timestamp() OR e.state NOT IN ('RESERVED','READY') OR NOT EXISTS(SELECT 1 FROM public.missions m WHERE m.id=e.mission_id AND m.campaign_id=e.campaign_id AND m.version=e.mission_version AND m.is_active AND m.proof_mode<>'NONE') OR NOT EXISTS(SELECT 1 FROM public.campaign_runs r JOIN public.campaigns c ON c.id=r.campaign_id WHERE r.id=e.run_id AND c.id=e.campaign_id AND r.status='ACTIVE' AND clock_timestamp()>=r.starts_at AND clock_timestamp()<r.ends_at AND ((r.mode='FREE' AND c.status='FREE_ACTIVE') OR (r.mode='LIVE' AND c.status='LIVE'))) THEN RAISE EXCEPTION 'Proof conflict' USING errcode='23505'; END IF;
 UPDATE public.gm_private_proofs SET state='READY' WHERE id=e.id; RETURN true;
END $$;
-- Both existing submit routes converge on this trigger. No new client-supplied proof ID.
-- A reservation with the same run/profile/request is attached atomically or the report fails.
CREATE FUNCTION public.gm_proof_attach() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
DECLARE m public.missions%ROWTYPE; e public.gm_private_proofs%ROWTYPE; g uuid;
BEGIN
 SELECT * INTO m FROM public.missions WHERE id=NEW.mission_id AND campaign_id=NEW.campaign_id;
 SELECT * INTO e FROM public.gm_private_proofs WHERE run_id=NEW.run_id AND profile_id=NEW.profile_id AND request_id=NEW.client_request_id FOR UPDATE;
 IF NOT FOUND THEN IF m.proof_mode='REQUIRED' THEN RAISE EXCEPTION 'Proof required' USING errcode='22023'; END IF; RETURN NEW; END IF;
 SELECT group_id INTO g FROM public.participant_profiles WHERE id=NEW.profile_id AND campaign_id=NEW.campaign_id AND archived_at IS NULL FOR SHARE;
 IF NOT FOUND OR m.proof_mode='NONE' OR m.verify_mode<>'MANUAL' OR e.state<>'READY' OR e.expires_at<=clock_timestamp() OR e.campaign_id<>NEW.campaign_id OR e.mission_id<>NEW.mission_id OR e.mission_version<>m.version OR e.group_id IS DISTINCT FROM g OR NEW.status<>'PENDING' THEN RAISE EXCEPTION 'Proof conflict' USING errcode='23505'; END IF;
 UPDATE public.gm_private_proofs SET state='ATTACHED',submission_id=NEW.id WHERE id=e.id;
 RETURN NEW;
END $$;
CREATE TRIGGER gm_private_proof_attach AFTER INSERT ON public.submissions FOR EACH ROW EXECUTE FUNCTION public.gm_proof_attach();
-- Review permissions cannot bypass the original evidence group after reassignment.
CREATE FUNCTION public.gm_proof_review_allowed(p_actor uuid,p_campaign uuid,p_submission uuid) RETURNS boolean LANGUAGE plpgsql SET search_path='' AS $$
DECLARE sc jsonb; e public.gm_private_proofs%ROWTYPE;
BEGIN
 SELECT * INTO e FROM public.gm_private_proofs WHERE campaign_id=p_campaign AND submission_id=p_submission;
 IF NOT FOUND THEN RETURN true; END IF;
 sc:=public.gm_s42_scope(p_actor,p_campaign,'review');
 RETURN (sc->>'group_id' IS NULL OR e.group_id IS NOT DISTINCT FROM (sc->>'group_id')::uuid);
EXCEPTION WHEN insufficient_privilege THEN RETURN false;
END $$;
REVOKE ALL ON FUNCTION public.gm_proof_review_allowed(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_proof_review_allowed(uuid,uuid,uuid) TO service_role;
DO $$ DECLARE s text; f regprocedure; a text:='public.gm_s42_review_allowed(p_owner,v_s.campaign_id,v_s.profile_id)'; BEGIN
 FOR f IN VALUES ('public.gm_approve(uuid,uuid)'::regprocedure),('public.gm_reject_submission(uuid,uuid,text)'::regprocedure) LOOP
  s:=pg_get_functiondef(f); IF (length(s)-length(replace(s,a,'')))/length(a)<>1 THEN RAISE EXCEPTION 'R3 review source drift: %',f; END IF;
  EXECUTE replace(s,a,'('||a||' AND public.gm_proof_review_allowed(p_owner,v_s.campaign_id,v_s.id))');
 END LOOP;
END $$;
-- Queue flags are metadata only; scoped guides cannot see evidence transferred from another group.
DO $$ DECLARE s text; f regprocedure; a text; b text; BEGIN
 FOR f,a,b IN VALUES
 ('public.gm_admin_submission_queue(uuid,uuid,text,timestamptz,uuid,integer)'::regprocedure,$a$s.answers,s.created_at,s.decided_at,s.decision_reason,$a$,$b$s.answers,s.created_at,s.decided_at,s.decision_reason, EXISTS(SELECT 1 FROM public.gm_private_proofs e WHERE e.submission_id=s.id AND e.state='ATTACHED') AS has_proof,$b$),
 ('public.gm_admin_submission_queue(uuid,uuid,text,timestamptz,uuid,integer)'::regprocedure,$a$'status',status,'quantity',quantity,'answers',answers,$a$,$b$'status',status,'quantity',quantity,'answers',answers,'has_proof',has_proof,$b$),
 ('public.gm_s42_queue(uuid,uuid,timestamptz,uuid)'::regprocedure,$a$s.answers,s.created_at,m.title$a$,$b$s.answers,s.created_at,EXISTS(SELECT 1 FROM public.gm_private_proofs e WHERE e.submission_id=s.id AND e.state='ATTACHED' AND (g IS NULL OR e.group_id=g)) AS has_proof,m.title$b$)
 LOOP s:=pg_get_functiondef(f); IF (length(s)-length(replace(s,a,'')))/length(a)<>1 THEN RAISE EXCEPTION 'R3 queue source drift: %',f; END IF; EXECUTE replace(s,a,b); END LOOP;
END $$;

-- Reviewer gets a key only inside the trusted Edge, which proxies verified bytes.
CREATE FUNCTION public.gm_proof_read(p_actor uuid,p_campaign uuid,p_submission uuid) RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE e public.gm_private_proofs%ROWTYPE; sc jsonb;
BEGIN
 IF NOT public.gm_s46_actor_allowed(p_actor) THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 sc:=public.gm_s42_scope(p_actor,p_campaign,'review');
 SELECT * INTO e FROM public.gm_private_proofs WHERE campaign_id=p_campaign AND submission_id=p_submission AND state='ATTACHED';
 IF NOT FOUND OR NOT public.gm_s42_review_allowed(p_actor,p_campaign,e.profile_id) OR (sc->>'group_id' IS NOT NULL AND e.group_id IS DISTINCT FROM (sc->>'group_id')::uuid) THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 RETURN jsonb_build_object('key','proofs/'||e.campaign_id||'/'||e.id||'.png','hash',e.content_hash,'bytes',e.content_bytes);
END $$;
-- Explicit owner-only removal: decided report, or expired unattached proof after a grace period.
-- No automatic retention deletion until policy is agreed. DELETING denies reads and retries.
CREATE FUNCTION public.gm_proof_delete(p_actor uuid,p_campaign uuid,p_id uuid,p_finish boolean) RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE e public.gm_private_proofs%ROWTYPE;
BEGIN
 IF NOT public.gm_s46_actor_allowed(p_actor) OR NOT public.gm_s42_owner(p_actor,p_campaign) THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 SELECT * INTO e FROM public.gm_private_proofs WHERE campaign_id=p_campaign AND id=p_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 IF e.state='DELETED' THEN RETURN jsonb_build_object('deleted',true); END IF;
 IF p_finish THEN IF e.state<>'DELETING' THEN RAISE EXCEPTION 'Invalid deletion' USING errcode='23505'; END IF; UPDATE public.gm_private_proofs SET state='DELETED' WHERE id=e.id; RETURN jsonb_build_object('deleted',true); END IF;
 IF e.state<>'DELETING' THEN
  IF e.submission_id IS NOT NULL THEN IF NOT EXISTS(SELECT 1 FROM public.submissions WHERE id=e.submission_id AND status IN ('APPROVED','REJECTED')) THEN RAISE EXCEPTION 'Pending report' USING errcode='23505'; END IF;
  ELSIF e.expires_at+interval '1 hour'>clock_timestamp() OR e.last_attempt_at+interval '1 hour'>clock_timestamp() THEN RAISE EXCEPTION 'Proof not expired' USING errcode='23505'; END IF;
  UPDATE public.gm_private_proofs SET state='DELETING' WHERE id=e.id;
 END IF;
 RETURN jsonb_build_object('deleted',false,'key','proofs/'||e.campaign_id||'/'||e.id||'.png');
END $$;
-- Preflight participant credential before decoding arbitrary uploaded data.
CREATE FUNCTION public.gm_proof_preflight(p_campaign uuid,p_run uuid,p_mission uuid,p_profile uuid,p_credential text) RETURNS boolean LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT EXISTS(SELECT 1 FROM public.participant_profiles p JOIN public.profile_credentials t ON t.profile_id=p.id JOIN public.participations a ON a.profile_id=p.id JOIN public.campaign_runs r ON r.id=a.run_id AND r.campaign_id=p.campaign_id JOIN public.campaigns c ON c.id=p.campaign_id JOIN public.missions m ON m.campaign_id=p.campaign_id AND m.id=p_mission WHERE p.id=p_profile AND p.campaign_id=p_campaign AND p.archived_at IS NULL AND t.token_hash=p_credential AND t.revoked_at IS NULL AND t.expires_at>clock_timestamp() AND r.id=p_run AND r.status='ACTIVE' AND clock_timestamp()>=r.starts_at AND clock_timestamp()<r.ends_at AND ((r.mode='FREE' AND c.status='FREE_ACTIVE') OR (r.mode='LIVE' AND c.status='LIVE')) AND m.is_active AND m.proof_mode<>'NONE' AND m.verify_mode='MANUAL');
$$;
-- Bounded owner-only deletion inventory; no object URL, hash or participant credential.
CREATE FUNCTION public.gm_proof_inventory(p_actor uuid,p_campaign uuid,p_before timestamptz,p_before_id uuid) RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF NOT public.gm_s46_actor_allowed(p_actor) OR NOT public.gm_s42_owner(p_actor,p_campaign) THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 IF (p_before IS NULL)<>(p_before_id IS NULL) THEN RAISE EXCEPTION 'Invalid cursor' USING errcode='22023'; END IF;
 RETURN (SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q.created_at DESC,q.id DESC),'[]'::jsonb) FROM (SELECT e.id,e.submission_id,e.state,e.created_at,e.expires_at,s.status AS report_status, (e.state='DELETING' OR (e.state<>'DELETED' AND (s.status IN ('APPROVED','REJECTED') OR (e.submission_id IS NULL AND e.expires_at+interval '1 hour'<=clock_timestamp() AND e.last_attempt_at+interval '1 hour'<=clock_timestamp())))) AS can_delete FROM public.gm_private_proofs e LEFT JOIN public.submissions s ON s.id=e.submission_id WHERE e.campaign_id=p_campaign AND (p_before IS NULL OR (e.created_at,e.id)<(p_before,p_before_id)) ORDER BY e.created_at DESC,e.id DESC LIMIT 50) q);
END $$;
REVOKE ALL ON FUNCTION public.gm_proof_preflight(uuid,uuid,uuid,uuid,text),public.gm_proof_inventory(uuid,uuid,timestamptz,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_proof_preflight(uuid,uuid,uuid,uuid,text),public.gm_proof_inventory(uuid,uuid,timestamptz,uuid) TO service_role;
REVOKE ALL ON FUNCTION public.gm_proof_reserve(uuid,uuid,uuid,uuid,text,uuid,text,integer),public.gm_proof_commit(uuid,uuid,text,text),public.gm_proof_attach(),public.gm_proof_read(uuid,uuid,uuid),public.gm_proof_delete(uuid,uuid,uuid,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_proof_reserve(uuid,uuid,uuid,uuid,text,uuid,text,integer),public.gm_proof_commit(uuid,uuid,text,text),public.gm_proof_read(uuid,uuid,uuid),public.gm_proof_delete(uuid,uuid,uuid,boolean) TO service_role;
COMMIT;
