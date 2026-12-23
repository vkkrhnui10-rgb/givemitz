-- R103 CANDIDATE. Disposable PG first, then staging after the owner's "כן".
-- Live quiz by an ordinary phone call. A caller is a participant like any other: same profile, group, plan limit, one score engine.
-- The Edge function quiz-phone (server to server, closed until configured) sends one call per step: enter, answer (optional), read.
-- No phone number reaches the database: p_phone is an HMAC of it (64 hex), and the credential is derived from it per campaign.
-- Off by default for every campaign.
BEGIN;
DO $g$ BEGIN
 IF to_regprocedure('public.gm_r72_state_of(public.gm_r72_runs,uuid)') IS NULL OR to_regprocedure('public.gm_enroll(uuid,uuid,text,uuid,text)') IS NULL THEN RAISE EXCEPTION 'R103_VERSION_DRIFT: missing base' USING errcode='55000'; END IF;
 IF to_regclass('public.gm_r103_phone') IS NOT NULL THEN RAISE EXCEPTION 'R103_VERSION_DRIFT: already applied' USING errcode='55000'; END IF;
END $g$;
CREATE TABLE public.gm_r103_phone(campaign_id uuid PRIMARY KEY REFERENCES public.campaigns(id) ON DELETE CASCADE, enabled boolean NOT NULL DEFAULT false, callers integer NOT NULL DEFAULT 0, updated_at timestamptz NOT NULL DEFAULT clock_timestamp());
CREATE TABLE public.gm_r103_callers(campaign_id uuid NOT NULL REFERENCES public.campaigns(id) ON DELETE CASCADE, phone_key text NOT NULL CHECK(phone_key ~ '^[a-f0-9]{64}$'),
 profile_id uuid NOT NULL REFERENCES public.participant_profiles(id) ON DELETE CASCADE, created_at timestamptz NOT NULL DEFAULT clock_timestamp(), PRIMARY KEY(campaign_id,phone_key));
CREATE INDEX gm_r103_callers_profile ON public.gm_r103_callers(profile_id);
ALTER TABLE public.gm_r103_phone ENABLE ROW LEVEL SECURITY; ALTER TABLE public.gm_r103_callers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.gm_r103_phone,public.gm_r103_callers FROM PUBLIC,anon,authenticated;

-- a removed participant: the link to the phone goes too
CREATE FUNCTION public.gm_r103_unlink() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $f$ BEGIN DELETE FROM public.gm_r103_callers WHERE profile_id=NEW.id; RETURN NEW; END $f$;
CREATE TRIGGER gm_r103_unlink AFTER UPDATE OF archived_at ON public.participant_profiles FOR EACH ROW WHEN (NEW.archived_at IS NOT NULL AND OLD.archived_at IS NULL) EXECUTE FUNCTION public.gm_r103_unlink();

-- the owner's switch; p_enabled NULL = read
CREATE FUNCTION public.gm_r103_phone_setting(p_user uuid,p_campaign uuid,p_enabled boolean) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $f$
DECLARE c public.campaigns%ROWTYPE;
BEGIN
 c:=public.gm_r72_access(p_user,p_campaign,p_enabled IS NULL);
 IF p_enabled IS NOT NULL THEN
  INSERT INTO public.gm_r103_phone(campaign_id,enabled) VALUES(c.id,p_enabled) ON CONFLICT(campaign_id) DO UPDATE SET enabled=excluded.enabled,updated_at=clock_timestamp();
  INSERT INTO public.audit_events(organization_id,campaign_id,actor_id,action,subject_id,metadata) VALUES(c.organization_id,c.id,p_user,'quiz.phone_setting',c.id,jsonb_build_object('enabled',p_enabled));
 END IF;
 RETURN (SELECT jsonb_build_object('enabled',coalesce(max(enabled::int),0)=1,'callers',coalesce(max(callers),0)) FROM public.gm_r103_phone WHERE campaign_id=c.id);
END $f$;

-- One step of a call. step: NO_GAME | OFF | GROUP (pick p_group from groups) | CLOSED (reason) | PLAY (state)
CREATE FUNCTION public.gm_r103_phone_step(p_code text,p_phone text,p_group integer,p_q integer,p_digits integer[]) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $f$
DECLARE r public.gm_r72_runs%ROWTYPE; c public.campaigns%ROWTYPE; cr public.campaign_runs%ROWTYPE; v_profile uuid; v_cred text; v_groups jsonb; v_group uuid; v_n integer; v_err text; v_new boolean:=false; v_name text; v_choice text[];
BEGIN
 IF p_code IS NULL OR p_code !~ '^[1-8][0-9]{5}$' OR p_phone IS NULL OR p_phone !~ '^[a-f0-9]{64}$' THEN RAISE EXCEPTION 'Invalid request' USING errcode='22023'; END IF;
 SELECT * INTO r FROM public.gm_r72_runs WHERE code=p_code AND state NOT IN ('COMPLETED','CANCELLED');
 IF NOT FOUND THEN -- a game that has just ended still tells its callers how they did
  SELECT * INTO r FROM public.gm_r72_runs WHERE code=p_code AND state='COMPLETED' AND state_at>clock_timestamp()-interval '10 minutes' ORDER BY state_at DESC LIMIT 1;
  IF NOT FOUND THEN RETURN '{"step":"NO_GAME"}'::jsonb; END IF;
 END IF;
 IF NOT EXISTS(SELECT 1 FROM public.gm_r103_phone WHERE campaign_id=r.campaign_id AND enabled) THEN RETURN '{"step":"OFF"}'::jsonb; END IF;
 v_cred:=encode(sha256(convert_to('gm-phone:'||r.campaign_id::text||':'||p_phone,'UTF8')),'hex');
 SELECT profile_id INTO v_profile FROM public.gm_r103_callers WHERE campaign_id=r.campaign_id AND phone_key=p_phone;
 IF NOT EXISTS(SELECT 1 FROM public.gm_r72_players WHERE run_id=r.id AND profile_id=v_profile) THEN
  SELECT * INTO c FROM public.campaigns WHERE id=r.campaign_id;
  SELECT * INTO cr FROM public.campaign_runs WHERE campaign_id=c.id AND status='ACTIVE' AND starts_at<=clock_timestamp() AND ends_at>clock_timestamp() ORDER BY starts_at DESC LIMIT 1;
  IF NOT FOUND THEN RETURN '{"step":"CLOSED","reason":"CAMPAIGN"}'::jsonb; END IF;
  IF v_profile IS NULL AND c.strategy<>'together' THEN
   SELECT jsonb_agg(name ORDER BY n),(array_agg(id ORDER BY n))[p_group] INTO v_groups,v_group FROM (SELECT id,name,row_number() OVER (ORDER BY name,id) n FROM public.campaign_groups WHERE campaign_id=c.id LIMIT 60) g;
   IF v_group IS NULL THEN RETURN jsonb_build_object('step','GROUP','groups',coalesce(v_groups,'[]'::jsonb),'title',r.title); END IF;
  END IF;
  BEGIN
   PERFORM 1 FROM public.campaign_runs WHERE id=cr.id FOR UPDATE; -- same lock as gm_enroll: two steps of one call never make two people
   SELECT profile_id INTO v_profile FROM public.gm_r103_callers WHERE campaign_id=c.id AND phone_key=p_phone;
   IF v_profile IS NULL THEN
    INSERT INTO public.gm_r103_phone(campaign_id,enabled,callers) VALUES(c.id,true,1) ON CONFLICT(campaign_id) DO UPDATE SET callers=public.gm_r103_phone.callers+1 RETURNING callers INTO v_n;
    v_profile:=public.gm_enroll(c.id,cr.id,'מתקשר '||v_n,v_group,v_cred); v_new:=true;
    INSERT INTO public.gm_r103_callers(campaign_id,phone_key,profile_id) VALUES(c.id,p_phone,v_profile);
   ELSE
    IF NOT EXISTS(SELECT 1 FROM public.participations WHERE run_id=cr.id AND profile_id=v_profile) THEN
     IF (SELECT count(*) FROM public.participations WHERE run_id=cr.id)>=cr.participant_limit THEN RAISE EXCEPTION 'Participant capacity full' USING errcode='23514'; END IF;
     INSERT INTO public.participations(run_id,profile_id,campaign_id) VALUES(cr.id,v_profile,c.id);
    END IF;
    UPDATE public.profile_credentials SET expires_at=greatest(expires_at,cr.ends_at+interval '24 hours') WHERE profile_id=v_profile AND token_hash=v_cred AND revoked_at IS NULL;
   END IF;
   PERFORM public.gm_r72_join(c.id,cr.id,v_profile,v_cred,r.id,'star.'||(abs(hashtext(p_phone))%8)||'.0');
  EXCEPTION WHEN check_violation OR insufficient_privilege THEN
   GET STACKED DIAGNOSTICS v_err=MESSAGE_TEXT;
   RETURN jsonb_build_object('step','CLOSED','reason',CASE WHEN v_err ~ 'capacity|Quota' THEN 'FULL' WHEN v_err ~ 'Locked|Late' THEN 'LOCKED' WHEN v_err ~ 'Ended' THEN 'ENDED' WHEN v_err ~ 'Removed' THEN 'REMOVED' ELSE 'CAMPAIGN' END);
  END;
 END IF;
 IF cardinality(p_digits) BETWEEN 1 AND 6 AND r.state='QUESTION_OPEN' AND r.q=p_q THEN
  -- key 1 is the first answer, in the frozen order that the screen shows
  SELECT array_agg(DISTINCT r.questions->r.q->'options'->(d-1)->>'id') INTO v_choice FROM unnest(p_digits) d WHERE d BETWEEN 1 AND 6;
  BEGIN
   IF v_choice IS NULL OR array_position(v_choice,NULL) IS NOT NULL THEN RAISE EXCEPTION 'No such answer' USING errcode='22023'; END IF;
   PERFORM public.gm_r72_answer(r.campaign_id,(SELECT campaign_run_id FROM public.gm_r72_players WHERE run_id=r.id AND profile_id=v_profile),v_profile,v_cred,r.id,p_q,v_choice);
  EXCEPTION WHEN check_violation OR invalid_parameter_value OR insufficient_privilege THEN NULL; END; -- late or not an option: the state below says what happened
 END IF;
 SELECT * INTO r FROM public.gm_r72_runs WHERE id=r.id;
 SELECT alias INTO v_name FROM public.participant_profiles WHERE id=v_profile;
 RETURN jsonb_build_object('step','PLAY','new',v_new,'name',v_name,'state',public.gm_r72_state_of(r,v_profile));
END $f$;
REVOKE ALL ON FUNCTION public.gm_r103_unlink(),public.gm_r103_phone_setting(uuid,uuid,boolean),public.gm_r103_phone_step(text,text,integer,integer,integer[]) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_r103_phone_setting(uuid,uuid,boolean),public.gm_r103_phone_step(text,text,integer,integer,integer[]) TO service_role;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.gm_r103_phone,public.gm_r103_callers TO service_role;
COMMIT;
