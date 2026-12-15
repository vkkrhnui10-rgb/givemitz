-- R74 candidate: "גלגל מזל יומי" (daily wheel). NOT APPLIED. Disposable PG first, then staging only after Hillel's "כן".
-- 2026-12-15, Claude. Needs the core + S34 (gm_score_adjustments). Owner's decision: raffles and wheels are allowed.
--
--  * One spin per participant per day (the campaign's own day, Asia/Jerusalem by default): PRIMARY KEY(campaign_id, profile_id, day).
--    Pressing twice, two phones, a replayed request: the second INSERT finds the row and returns the same result.
--  * The SERVER picks the slice (crypto random, every slice the same chance). The browser only animates to it.
--  * Points go through the ONE score engine: a gm_score_adjustments row with a request id derived from campaign+profile+day,
--    so a spin can never be paid twice. Slices worth 0 ("מילה טובה") write no score row.
--  * The owner edits 2..12 slices (label up to 14 characters, 0..100 points).
BEGIN;
DO $guard$ BEGIN
 IF to_regclass('public.campaigns') IS NULL OR to_regclass('public.gm_score_adjustments') IS NULL OR to_regclass('public.participations') IS NULL
  OR to_regclass('public.gm_campaign_staff') IS NULL OR to_regclass('public.audit_events') IS NULL THEN
  RAISE EXCEPTION 'R74_VERSION_DRIFT: core or S34 missing' USING errcode='55000'; END IF;
 IF to_regclass('public.gm_r74_wheel') IS NOT NULL THEN RAISE EXCEPTION 'R74_VERSION_DRIFT: already applied' USING errcode='55000'; END IF;
END $guard$;

CREATE TABLE public.gm_r74_wheel(
 campaign_id uuid PRIMARY KEY REFERENCES public.campaigns(id) ON DELETE CASCADE,
 enabled boolean NOT NULL DEFAULT false,
 slices jsonb NOT NULL CHECK(jsonb_typeof(slices)='array' AND jsonb_array_length(slices) BETWEEN 2 AND 12),
 updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.gm_r74_spins(
 campaign_id uuid NOT NULL REFERENCES public.campaigns(id) ON DELETE CASCADE,
 profile_id uuid NOT NULL REFERENCES public.participant_profiles(id) ON DELETE CASCADE,
 day date NOT NULL,
 run_id uuid NOT NULL,
 slice smallint NOT NULL CHECK(slice BETWEEN 0 AND 11),
 label text NOT NULL,
 points integer NOT NULL CHECK(points BETWEEN 0 AND 100),
 adjustment_id uuid,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(campaign_id,profile_id,day),
 FOREIGN KEY(run_id,campaign_id) REFERENCES public.campaign_runs(id,campaign_id) ON DELETE CASCADE
);
CREATE INDEX gm_r74_spins_day ON public.gm_r74_spins(campaign_id,day,created_at DESC);
ALTER TABLE public.gm_r74_wheel ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gm_r74_spins ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.gm_r74_wheel, public.gm_r74_spins FROM PUBLIC,anon,authenticated;

CREATE FUNCTION public.gm_r74_default_slices() RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path='' AS $f$
 SELECT '[{"label":"5 נקודות","points":5},{"label":"10 נקודות","points":10},{"label":"מילה טובה","points":0},{"label":"15 נקודות","points":15},
   {"label":"5 נקודות","points":5},{"label":"20 נקודות","points":20},{"label":"נסו מחר","points":0},{"label":"50 נקודות!","points":50}]'::jsonb
$f$;

-- 2..12 slices, each {label: 1..14 chars, points: 0..100}, nothing else
CREATE FUNCTION public.gm_r74_valid(p jsonb) RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path='' AS $f$
 SELECT jsonb_typeof(p)='array' AND jsonb_array_length(p) BETWEEN 2 AND 12 AND NOT EXISTS(
  SELECT 1 FROM jsonb_array_elements(p) s WHERE jsonb_typeof(s)<>'object' OR (SELECT count(*) FROM jsonb_object_keys(s))<>2
   OR jsonb_typeof(s->'label')<>'string' OR char_length(btrim(s->>'label')) NOT BETWEEN 1 AND 14
   OR jsonb_typeof(s->'points')<>'number' OR (s->>'points') !~ '^[0-9]{1,3}$' OR (s->>'points')::int>100)
$f$;

CREATE FUNCTION public.gm_r74_today(p_tz text) RETURNS date LANGUAGE sql STABLE SET search_path='' AS $f$
 SELECT (now() AT TIME ZONE coalesce(nullif(p_tz,''),'Asia/Jerusalem'))::date
$f$;

-- ---------------------------------------------------------------- owner
CREATE FUNCTION public.gm_r74_get(p_user uuid, p_campaign uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path='' AS $f$
DECLARE c public.campaigns%ROWTYPE; w public.gm_r74_wheel%ROWTYPE; d date; n integer;
BEGIN
 SELECT ca.* INTO c FROM public.campaigns ca JOIN public.organizations o ON o.id=ca.organization_id WHERE ca.id=p_campaign AND o.owner_id=p_user;
 IF NOT FOUND THEN
  SELECT ca.* INTO c FROM public.campaigns ca JOIN public.gm_campaign_staff s ON s.campaign_id=ca.id WHERE ca.id=p_campaign AND s.user_id=p_user AND s.active AND s.role='manager';
  IF NOT FOUND THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 END IF;
 SELECT * INTO w FROM public.gm_r74_wheel WHERE campaign_id=p_campaign;
 d:=public.gm_r74_today(c.timezone);
 SELECT count(*) INTO n FROM public.gm_r74_spins WHERE campaign_id=p_campaign AND day=d;
 RETURN jsonb_build_object('enabled',coalesce(w.enabled,false),'slices',coalesce(w.slices,public.gm_r74_default_slices()),'spun_today',n);
END $f$;

CREATE FUNCTION public.gm_r74_save(p_user uuid, p_campaign uuid, p_input jsonb) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $f$
DECLARE c public.campaigns%ROWTYPE; v_sl jsonb;
BEGIN
 SELECT ca.* INTO c FROM public.campaigns ca JOIN public.organizations o ON o.id=ca.organization_id WHERE ca.id=p_campaign AND o.owner_id=p_user FOR UPDATE OF ca;
 IF NOT FOUND THEN
  SELECT ca.* INTO c FROM public.campaigns ca JOIN public.gm_campaign_staff s ON s.campaign_id=ca.id WHERE ca.id=p_campaign AND s.user_id=p_user AND s.active AND s.role='manager';
  IF NOT FOUND THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 END IF;
 v_sl:=coalesce(p_input->'slices',public.gm_r74_default_slices());
 IF jsonb_typeof(p_input) IS DISTINCT FROM 'object' OR jsonb_typeof(p_input->'enabled')<>'boolean' OR NOT public.gm_r74_valid(v_sl) THEN
  RAISE EXCEPTION 'Invalid wheel' USING errcode='22023'; END IF;
 SELECT jsonb_agg(jsonb_build_object('label',btrim(s->>'label'),'points',(s->>'points')::int)) INTO v_sl FROM jsonb_array_elements(v_sl) s;
 INSERT INTO public.gm_r74_wheel(campaign_id,enabled,slices,updated_by) VALUES(p_campaign,(p_input->>'enabled')::boolean,v_sl,p_user)
  ON CONFLICT(campaign_id) DO UPDATE SET enabled=EXCLUDED.enabled,slices=EXCLUDED.slices,updated_by=EXCLUDED.updated_by,updated_at=now();
 INSERT INTO public.audit_events(organization_id,campaign_id,actor_id,action,subject_id,metadata)
  VALUES(c.organization_id,c.id,p_user,'wheel.saved',c.id,jsonb_build_object('enabled',(p_input->>'enabled')::boolean,'slices',jsonb_array_length(v_sl)));
 RETURN public.gm_r74_get(p_user,p_campaign);
END $f$;

-- ---------------------------------------------------------------- participant
CREATE FUNCTION public.gm_r74_participant(p_campaign uuid, p_run uuid, p_profile uuid, p_credential_hash text) RETURNS public.campaigns
LANGUAGE plpgsql STABLE SET search_path='' AS $f$
DECLARE c public.campaigns%ROWTYPE;
BEGIN
 IF p_campaign IS NULL OR p_run IS NULL OR p_profile IS NULL OR p_credential_hash IS NULL OR p_credential_hash !~ '^[a-f0-9]{64}$' THEN
  RAISE EXCEPTION 'Invalid request' USING errcode='22023'; END IF;
 SELECT ca.* INTO c FROM public.profile_credentials pc
  JOIN public.participant_profiles pp ON pp.id=pc.profile_id AND pp.archived_at IS NULL AND pp.campaign_id=p_campaign
  JOIN public.campaign_runs r ON r.campaign_id=pp.campaign_id AND r.id=p_run AND r.status='ACTIVE'
  JOIN public.participations pa ON pa.run_id=r.id AND pa.profile_id=pp.id
  JOIN public.campaigns ca ON ca.id=pp.campaign_id
  WHERE pc.profile_id=p_profile AND pc.token_hash=p_credential_hash AND pc.revoked_at IS NULL AND pc.expires_at>now() LIMIT 1;
 IF NOT FOUND THEN RAISE EXCEPTION 'Unauthorized profile' USING errcode='42501'; END IF;
 RETURN c;
END $f$;

-- slices, my spin today (if any), the last few spins of today (first names only, as on the leaderboard)
CREATE FUNCTION public.gm_r74_state(p_campaign uuid, p_run uuid, p_profile uuid, p_credential_hash text) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path='' AS $f$
DECLARE c public.campaigns%ROWTYPE; w public.gm_r74_wheel%ROWTYPE; d date; mine public.gm_r74_spins%ROWTYPE; recent jsonb;
BEGIN
 c:=public.gm_r74_participant(p_campaign,p_run,p_profile,p_credential_hash);
 SELECT * INTO w FROM public.gm_r74_wheel WHERE campaign_id=p_campaign;
 IF NOT FOUND OR NOT w.enabled OR c.status NOT IN ('FREE_ACTIVE','LIVE') THEN RETURN jsonb_build_object('enabled',false); END IF;
 d:=public.gm_r74_today(c.timezone);
 SELECT * INTO mine FROM public.gm_r74_spins WHERE campaign_id=p_campaign AND profile_id=p_profile AND day=d;
 SELECT coalesce(jsonb_agg(jsonb_build_object('name',pp.alias,'label',s.label) ORDER BY s.created_at DESC),'[]') INTO recent
  FROM (SELECT * FROM public.gm_r74_spins WHERE campaign_id=p_campaign AND day=d ORDER BY created_at DESC LIMIT 4) s
  JOIN public.participant_profiles pp ON pp.id=s.profile_id;
 RETURN jsonb_build_object('enabled',true,'slices',w.slices,'recent',recent,
  'mine',CASE WHEN mine.profile_id IS NOT NULL THEN jsonb_build_object('slice',mine.slice,'label',mine.label,'points',mine.points) END);
END $f$;

CREATE FUNCTION public.gm_r74_spin(p_campaign uuid, p_run uuid, p_profile uuid, p_credential_hash text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $f$
DECLARE c public.campaigns%ROWTYPE; w public.gm_r74_wheel%ROWTYPE; d date; n integer; k integer; s jsonb; v_in integer; v_owner uuid; v_adj uuid; mine public.gm_r74_spins%ROWTYPE;
 b bytea; x bigint;
BEGIN
 c:=public.gm_r74_participant(p_campaign,p_run,p_profile,p_credential_hash);
 SELECT * INTO w FROM public.gm_r74_wheel WHERE campaign_id=p_campaign;
 IF NOT FOUND OR NOT w.enabled OR c.status NOT IN ('FREE_ACTIVE','LIVE') THEN RAISE EXCEPTION 'Off' USING errcode='23514'; END IF;
 d:=public.gm_r74_today(c.timezone);
 n:=jsonb_array_length(w.slices);
 -- unbiased pick in [0,n): rejection sampling on 32 random bits
 LOOP
  b:=extensions.gen_random_bytes(4); x:=(get_byte(b,0)::bigint<<24)+(get_byte(b,1)<<16)+(get_byte(b,2)<<8)+get_byte(b,3);
  EXIT WHEN x < (4294967296/n)*n;
 END LOOP;
 k:=(x % n)::int; s:=w.slices->k;
 INSERT INTO public.gm_r74_spins(campaign_id,profile_id,day,run_id,slice,label,points)
  VALUES(p_campaign,p_profile,d,p_run,k,s->>'label',(s->>'points')::int) ON CONFLICT DO NOTHING;
 GET DIAGNOSTICS v_in=ROW_COUNT;
 SELECT * INTO mine FROM public.gm_r74_spins WHERE campaign_id=p_campaign AND profile_id=p_profile AND day=d;
 IF v_in=0 THEN   -- already spun today: the same answer again, nothing paid twice
  RETURN jsonb_build_object('slice',mine.slice,'label',mine.label,'points',mine.points,'again',true);
 END IF;
 IF mine.points>0 THEN
  SELECT o.owner_id INTO v_owner FROM public.organizations o WHERE o.id=c.organization_id;
  INSERT INTO public.gm_score_adjustments(campaign_id,run_id,profile_id,request_id,actor_id,delta,reason)
   VALUES(p_campaign,p_run,p_profile,md5('r74:'||p_campaign::text||':'||p_profile::text||':'||d::text)::uuid,v_owner,mine.points,left('גלגל מזל: '||mine.label,300))
   ON CONFLICT(run_id,request_id) DO NOTHING RETURNING id INTO v_adj;
  UPDATE public.gm_r74_spins SET adjustment_id=v_adj WHERE campaign_id=p_campaign AND profile_id=p_profile AND day=d;
 END IF;
 RETURN jsonb_build_object('slice',mine.slice,'label',mine.label,'points',mine.points,'again',false);
END $f$;

DO $grants$ DECLARE f text; BEGIN
 FOREACH f IN ARRAY ARRAY['gm_r74_default_slices()','gm_r74_valid(jsonb)','gm_r74_today(text)','gm_r74_participant(uuid,uuid,uuid,text)'] LOOP
  EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon, authenticated', f);
 END LOOP;
 FOREACH f IN ARRAY ARRAY['gm_r74_get(uuid,uuid)','gm_r74_save(uuid,uuid,jsonb)','gm_r74_state(uuid,uuid,uuid,text)','gm_r74_spin(uuid,uuid,uuid,text)'] LOOP
  EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon, authenticated', f);
  EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO service_role', f);
 END LOOP;
END $grants$;
COMMIT;
