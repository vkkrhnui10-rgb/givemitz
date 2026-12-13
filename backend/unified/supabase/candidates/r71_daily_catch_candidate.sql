-- R71 candidate: "תפיסה יומית" (daily catch). NOT APPLIED. Disposable PG first.
-- 2026-12-14, Claude. Needs R56. Once a day (Asia/Jerusalem) a button (or flying fruit) appears at a time the SERVER derives
-- from campaign+date inside the owner's window; the first participant to claim it wins one grant of the owner's chosen box.
-- The winner is decided by one INSERT on PRIMARY KEY (campaign_id, day): the database, not the client, says who was first.
-- The reward is a normal R56 grant (gm_r56_grant_core), so points/tickets/prizes use the one existing engine.
BEGIN;
DO $guard$ BEGIN
 IF to_regclass('public.gm_r56_boxes') IS NULL OR to_regprocedure('public.gm_r56_grant_core(uuid,uuid,uuid,text,uuid,uuid)') IS NULL
  OR to_regprocedure('public.gm_r56_participant(uuid,uuid,uuid,text)') IS NULL THEN
  RAISE EXCEPTION 'R71_VERSION_DRIFT: R56 missing' USING errcode='55000'; END IF;
 IF to_regclass('public.gm_r71_catch') IS NOT NULL THEN RAISE EXCEPTION 'R71_VERSION_DRIFT: already applied' USING errcode='55000'; END IF;
END $guard$;

CREATE TABLE public.gm_r71_catch(
 campaign_id uuid PRIMARY KEY REFERENCES public.campaigns(id) ON DELETE CASCADE,
 enabled boolean NOT NULL DEFAULT false,
 kind text NOT NULL DEFAULT 'button' CHECK(kind IN ('button','fruit')),
 start_hour integer NOT NULL CHECK(start_hour BETWEEN 0 AND 23),
 end_hour integer NOT NULL CHECK(end_hour BETWEEN 1 AND 24),
 box_id uuid REFERENCES public.gm_r56_boxes(id) ON DELETE SET NULL,
 updated_at timestamptz NOT NULL DEFAULT now(),
 CHECK(end_hour>start_hour)
);
CREATE TABLE public.gm_r71_catch_wins(
 campaign_id uuid NOT NULL REFERENCES public.campaigns(id) ON DELETE CASCADE,
 day date NOT NULL,
 run_id uuid NOT NULL,
 profile_id uuid NOT NULL REFERENCES public.participant_profiles(id) ON DELETE CASCADE,
 grant_id uuid,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(campaign_id,day)
);
CREATE INDEX gm_r71_catch_wins_profile_idx ON public.gm_r71_catch_wins(profile_id);
ALTER TABLE public.gm_r71_catch ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gm_r71_catch_wins ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.gm_r71_catch, public.gm_r71_catch_wins FROM PUBLIC,anon,authenticated;

-- today's schedule (server clock, Asia/Jerusalem). The appearance minute is stable for the day and unguessable in advance by clients.
CREATE FUNCTION public.gm_r71_schedule(p_campaign uuid, p_start integer, p_end integer, OUT day_ date, OUT starts_ timestamptz, OUT opens_ timestamptz, OUT ends_ timestamptz)
LANGUAGE plpgsql STABLE SET search_path='' AS $f$
DECLARE w integer:=(p_end-p_start)*60; off_ integer;
BEGIN
 day_:=(now() AT TIME ZONE 'Asia/Jerusalem')::date;
 off_:=(abs(hashtextextended(p_campaign::text||day_::text,71)) % greatest(w-1,1))::integer;
 starts_:=((day_::timestamp)+make_interval(hours=>p_start)) AT TIME ZONE 'Asia/Jerusalem';
 ends_:=((day_::timestamp)+make_interval(hours=>p_end)) AT TIME ZONE 'Asia/Jerusalem';
 opens_:=starts_+make_interval(mins=>off_);
END $f$;
REVOKE ALL ON FUNCTION public.gm_r71_schedule(uuid,integer,integer) FROM PUBLIC,anon,authenticated;

CREATE FUNCTION public.gm_r71_catch_get(p_owner uuid, p_campaign uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path='' AS $f$
DECLARE c public.campaigns%ROWTYPE; k public.gm_r71_catch%ROWTYPE; s record; w public.gm_r71_catch_wins%ROWTYPE; v_alias text;
BEGIN
 SELECT ca.* INTO c FROM public.campaigns ca JOIN public.organizations o ON o.id=ca.organization_id WHERE ca.id=p_campaign AND o.owner_id=p_owner;
 IF NOT FOUND THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 SELECT * INTO k FROM public.gm_r71_catch WHERE campaign_id=p_campaign;
 IF NOT FOUND THEN RETURN jsonb_build_object('configured',false); END IF;
 SELECT * INTO s FROM public.gm_r71_schedule(p_campaign,k.start_hour,k.end_hour);
 SELECT * INTO w FROM public.gm_r71_catch_wins WHERE campaign_id=p_campaign AND day=s.day_;
 IF FOUND THEN SELECT alias INTO v_alias FROM public.participant_profiles WHERE id=w.profile_id; END IF;
 RETURN jsonb_build_object('configured',true,'enabled',k.enabled,'kind',k.kind,'start_hour',k.start_hour,'end_hour',k.end_hour,'box_id',k.box_id,'today_winner',v_alias);
END $f$;
REVOKE ALL ON FUNCTION public.gm_r71_catch_get(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_r71_catch_get(uuid,uuid) TO service_role;

CREATE FUNCTION public.gm_r71_catch_save(p_owner uuid, p_campaign uuid, p_input jsonb) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $f$
DECLARE c public.campaigns%ROWTYPE; v_en boolean; v_kind text; v_s integer; v_e integer; v_box uuid;
BEGIN
 SELECT ca.* INTO c FROM public.campaigns ca JOIN public.organizations o ON o.id=ca.organization_id WHERE ca.id=p_campaign AND o.owner_id=p_owner FOR UPDATE OF ca;
 IF NOT FOUND THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 IF jsonb_typeof(p_input) IS DISTINCT FROM 'object' OR jsonb_typeof(p_input->'enabled')<>'boolean' OR p_input->>'kind' NOT IN ('button','fruit')
  OR coalesce(p_input->>'start_hour','') !~ '^[0-9]{1,2}$' OR coalesce(p_input->>'end_hour','') !~ '^[0-9]{1,2}$' THEN RAISE EXCEPTION 'Invalid catch' USING errcode='22023'; END IF;
 v_en:=(p_input->>'enabled')::boolean; v_kind:=p_input->>'kind'; v_s:=(p_input->>'start_hour')::integer; v_e:=(p_input->>'end_hour')::integer;
 IF v_s NOT BETWEEN 0 AND 23 OR v_e NOT BETWEEN 1 AND 24 OR v_e<=v_s THEN RAISE EXCEPTION 'Invalid catch' USING errcode='22023'; END IF;
 v_box:=CASE WHEN p_input->>'box_id' IS NULL THEN NULL ELSE (p_input->>'box_id')::uuid END;
 IF v_box IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.gm_r56_boxes WHERE id=v_box AND campaign_id=p_campaign) THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 IF v_en AND v_box IS NULL THEN RAISE EXCEPTION 'Invalid catch' USING errcode='22023'; END IF;
 INSERT INTO public.gm_r71_catch(campaign_id,enabled,kind,start_hour,end_hour,box_id) VALUES(p_campaign,v_en,v_kind,v_s,v_e,v_box)
  ON CONFLICT(campaign_id) DO UPDATE SET enabled=EXCLUDED.enabled,kind=EXCLUDED.kind,start_hour=EXCLUDED.start_hour,end_hour=EXCLUDED.end_hour,box_id=EXCLUDED.box_id,updated_at=now();
 INSERT INTO public.audit_events(organization_id,campaign_id,actor_id,action,subject_id,metadata)
  VALUES(c.organization_id,c.id,p_owner,'box.catch_saved',v_box,jsonb_build_object('enabled',v_en,'kind',v_kind,'start_hour',v_s,'end_hour',v_e));
 RETURN public.gm_r71_catch_get(p_owner,p_campaign);
END $f$;
REVOKE ALL ON FUNCTION public.gm_r71_catch_save(uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_r71_catch_save(uuid,uuid,jsonb) TO service_role;

-- participant view: phase never reveals the exact minute before it arrives
CREATE FUNCTION public.gm_r71_catch_state(p_campaign uuid, p_run uuid, p_profile uuid, p_credential_hash text) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path='' AS $f$
DECLARE c public.campaigns%ROWTYPE; k public.gm_r71_catch%ROWTYPE; s record; w public.gm_r71_catch_wins%ROWTYPE; v_phase text; v_alias text;
BEGIN
 c:=public.gm_r56_participant(p_campaign,p_run,p_profile,p_credential_hash);
 SELECT * INTO k FROM public.gm_r71_catch WHERE campaign_id=p_campaign;
 IF NOT FOUND OR NOT k.enabled OR k.box_id IS NULL OR c.status NOT IN ('FREE_ACTIVE','LIVE') THEN RETURN jsonb_build_object('phase','off'); END IF;
 SELECT * INTO s FROM public.gm_r71_schedule(p_campaign,k.start_hour,k.end_hour);
 SELECT * INTO w FROM public.gm_r71_catch_wins WHERE campaign_id=p_campaign AND day=s.day_;
 IF FOUND THEN
  SELECT alias INTO v_alias FROM public.participant_profiles WHERE id=w.profile_id;
  RETURN jsonb_build_object('phase','taken','kind',k.kind,'winner',v_alias,'you_won',w.profile_id=p_profile,'start_hour',k.start_hour,'end_hour',k.end_hour);
 END IF;
 v_phase:=CASE WHEN now()<s.starts_ THEN 'before' WHEN now()<s.opens_ THEN 'waiting' WHEN now()<s.ends_ THEN 'live' ELSE 'missed' END;
 RETURN jsonb_build_object('phase',v_phase,'kind',k.kind,'start_hour',k.start_hour,'end_hour',k.end_hour);
END $f$;
REVOKE ALL ON FUNCTION public.gm_r71_catch_state(uuid,uuid,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_r71_catch_state(uuid,uuid,uuid,text) TO service_role;

CREATE FUNCTION public.gm_r71_catch_claim(p_campaign uuid, p_run uuid, p_profile uuid, p_credential_hash text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $f$
DECLARE c public.campaigns%ROWTYPE; k public.gm_r71_catch%ROWTYPE; s record; v_owner uuid; v_in integer; v_grant uuid;
BEGIN
 c:=public.gm_r56_participant(p_campaign,p_run,p_profile,p_credential_hash);
 SELECT * INTO k FROM public.gm_r71_catch WHERE campaign_id=p_campaign;
 IF NOT FOUND OR NOT k.enabled OR k.box_id IS NULL OR c.status NOT IN ('FREE_ACTIVE','LIVE') THEN RETURN jsonb_build_object('won',false,'phase','off'); END IF;
 SELECT * INTO s FROM public.gm_r71_schedule(p_campaign,k.start_hour,k.end_hour);
 IF now()<s.opens_ OR now()>=s.ends_ THEN RETURN jsonb_build_object('won',false,'phase',CASE WHEN now()<s.opens_ THEN 'waiting' ELSE 'missed' END); END IF;
 INSERT INTO public.gm_r71_catch_wins(campaign_id,day,run_id,profile_id) VALUES(p_campaign,s.day_,p_run,p_profile) ON CONFLICT DO NOTHING;
 GET DIAGNOSTICS v_in=ROW_COUNT;
 IF v_in=0 THEN RETURN jsonb_build_object('won',false,'phase','taken'); END IF;
 SELECT o.owner_id INTO v_owner FROM public.organizations o WHERE o.id=c.organization_id;
 -- any failure here (box unavailable, profile not in run) rolls the win back too: nobody is "first" without a reward
 v_grant:=public.gm_r56_grant_core(k.box_id,p_run,p_profile,'manual',v_owner,md5('r71:'||p_campaign::text||':'||s.day_::text)::uuid);
 UPDATE public.gm_r71_catch_wins SET grant_id=v_grant WHERE campaign_id=p_campaign AND day=s.day_;
 RETURN jsonb_build_object('won',true,'phase','taken');
END $f$;
REVOKE ALL ON FUNCTION public.gm_r71_catch_claim(uuid,uuid,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_r71_catch_claim(uuid,uuid,uuid,text) TO service_role;
COMMIT;
