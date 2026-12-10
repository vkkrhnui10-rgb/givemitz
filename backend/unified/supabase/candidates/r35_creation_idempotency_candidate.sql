-- R35 backend closure candidate. Requires all R34 candidates. Local acceptance only.
-- Reuse canonical creation/enrollment RPCs inside the same transaction as the receipt.
BEGIN;
CREATE TABLE public.gm_campaign_creation_requests (
 owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 request_id uuid NOT NULL,
 draft_sha256 text NOT NULL CHECK(draft_sha256 ~ '^[a-f0-9]{64}$'),
 campaign_id uuid REFERENCES public.campaigns(id) ON DELETE SET NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(owner_id,request_id), UNIQUE(campaign_id)
);
CREATE TABLE public.gm_enrollment_requests (
 request_sha256 text PRIMARY KEY CHECK(request_sha256 ~ '^[a-f0-9]{64}$'),
 payload_sha256 text NOT NULL CHECK(payload_sha256 ~ '^[a-f0-9]{64}$'),
 profile_id uuid UNIQUE REFERENCES public.participant_profiles(id) ON DELETE SET NULL,
 replay_until timestamptz NOT NULL
);
ALTER TABLE public.gm_campaign_creation_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gm_enrollment_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.gm_campaign_creation_requests,public.gm_enrollment_requests FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT,INSERT ON public.gm_campaign_creation_requests,public.gm_enrollment_requests TO service_role;

CREATE FUNCTION public.gm_create_campaign_idempotent(p_owner uuid,p_request_id uuid,p_draft jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $f$
DECLARE v_hash text; v_old public.gm_campaign_creation_requests%rowtype; v_campaign uuid;
BEGIN
 IF p_owner IS NULL OR NOT public.gm_s46_actor_allowed(p_owner) OR NOT EXISTS(SELECT 1 FROM auth.users WHERE id=p_owner) THEN
  RAISE EXCEPTION 'Owner unavailable' USING errcode='42501'; END IF;
 IF p_request_id IS NULL OR jsonb_typeof(p_draft) IS DISTINCT FROM 'object' OR octet_length(p_draft::text)>16000 THEN
  RAISE EXCEPTION 'Invalid creation request' USING errcode='22023'; END IF;
 v_hash:=encode(sha256(convert_to(p_draft::text,'UTF8')),'hex');
 -- A hash collision can only serialize unrelated requests, never match their receipts.
 PERFORM pg_advisory_xact_lock(hashtextextended('gm:create:'||p_owner::text||':'||p_request_id::text,0));
 SELECT * INTO v_old FROM public.gm_campaign_creation_requests WHERE owner_id=p_owner AND request_id=p_request_id;
 IF FOUND THEN
  IF v_old.draft_sha256<>v_hash THEN RAISE EXCEPTION 'Idempotency key reused with different payload' USING errcode='23505'; END IF;
  IF v_old.campaign_id IS NULL OR NOT EXISTS(SELECT 1 FROM public.campaigns c JOIN public.organizations o ON o.id=c.organization_id WHERE c.id=v_old.campaign_id AND o.owner_id=p_owner) THEN
   RAISE EXCEPTION 'Creation receipt unavailable' USING errcode='42501'; END IF;
  RETURN jsonb_build_object('campaign_id',v_old.campaign_id,'replayed',true);
 END IF;
 v_campaign:=public.gm_create_campaign_s39(p_owner,p_draft);
 INSERT INTO public.gm_campaign_creation_requests(owner_id,request_id,draft_sha256,campaign_id) VALUES(p_owner,p_request_id,v_hash,v_campaign);
 RETURN jsonb_build_object('campaign_id',v_campaign,'replayed',false);
END $f$;

CREATE FUNCTION public.gm_enroll_idempotent(p_campaign uuid,p_run uuid,p_alias text,p_group uuid,p_request_hash text,p_credential_hash text,p_recovery_hash text)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $f$
DECLARE v_hash text; v_old public.gm_enrollment_requests%rowtype; v_profile uuid; v_recovery text;
BEGIN
 IF p_campaign IS NULL OR p_run IS NULL OR p_alias IS NULL OR char_length(btrim(p_alias)) NOT BETWEEN 1 AND 50 OR
  p_request_hash IS NULL OR p_request_hash !~ '^[a-f0-9]{64}$' OR p_credential_hash IS NULL OR p_credential_hash !~ '^[a-f0-9]{64}$' OR
  p_recovery_hash IS NULL OR p_recovery_hash !~ '^[a-f0-9]{64}$' OR p_credential_hash=p_recovery_hash THEN
  RAISE EXCEPTION 'Invalid enrollment request' USING errcode='22023'; END IF;
 -- Bind to the original scope and normalized payload, even after an owner changes a profile group.
 v_hash:=encode(sha256(convert_to(jsonb_build_array(p_campaign,p_run,btrim(p_alias),p_group,p_credential_hash)::text,'UTF8')),'hex');
 PERFORM pg_advisory_xact_lock(hashtextextended('gm:enroll:'||p_request_hash,0));
 SELECT * INTO v_old FROM public.gm_enrollment_requests WHERE request_sha256=p_request_hash;
 IF FOUND THEN
  IF v_old.profile_id IS NULL THEN RAISE EXCEPTION 'Enrollment receipt unavailable' USING errcode='42501'; END IF;
  IF v_old.payload_sha256<>v_hash THEN RAISE EXCEPTION 'Idempotency key reused with different payload' USING errcode='23505'; END IF;
  -- Same lock as gm_recover_profile: never resurrect a rotated or revoked credential.
  SELECT recovery_hash INTO v_recovery FROM public.gm_profile_recovery WHERE profile_id=v_old.profile_id FOR UPDATE;
  IF NOT FOUND OR v_recovery IS DISTINCT FROM p_recovery_hash OR v_old.replay_until<=clock_timestamp() OR
     NOT EXISTS(SELECT 1 FROM public.profile_credentials WHERE profile_id=v_old.profile_id AND token_hash=p_credential_hash AND revoked_at IS NULL AND expires_at>clock_timestamp()) OR
     NOT EXISTS(SELECT 1 FROM public.participant_profiles p JOIN public.participations pa ON pa.profile_id=p.id AND pa.campaign_id=p.campaign_id WHERE p.id=v_old.profile_id AND p.campaign_id=p_campaign AND pa.run_id=p_run AND p.archived_at IS NULL) THEN
   RAISE EXCEPTION 'Enrollment receipt unavailable' USING errcode='42501'; END IF;
  RETURN jsonb_build_object('profile_id',v_old.profile_id,'replayed',true);
 END IF;
 v_profile:=public.gm_enroll_with_recovery(p_campaign,p_run,btrim(p_alias),p_group,p_credential_hash,p_recovery_hash);
 INSERT INTO public.gm_enrollment_requests(request_sha256,payload_sha256,profile_id,replay_until) VALUES(p_request_hash,v_hash,v_profile,clock_timestamp()+interval '1 hour');
 RETURN jsonb_build_object('profile_id',v_profile,'replayed',false);
END $f$;
REVOKE ALL ON FUNCTION public.gm_create_campaign_idempotent(uuid,uuid,jsonb),public.gm_enroll_idempotent(uuid,uuid,text,uuid,text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_create_campaign_idempotent(uuid,uuid,jsonb),public.gm_enroll_idempotent(uuid,uuid,text,uuid,text,text,text) TO service_role;
COMMIT;
