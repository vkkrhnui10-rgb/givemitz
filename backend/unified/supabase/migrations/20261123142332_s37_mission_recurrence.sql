-- S37 P0 mission recurrence: authoritative server enforcement with bounded costs.
-- All of this is additive; old missions remain UNLIMITED with no schedule.
ALTER TABLE public.missions
  ADD COLUMN description text NOT NULL DEFAULT '',
  ADD COLUMN repeat_mode text NOT NULL DEFAULT 'UNLIMITED',
  ADD COLUMN daily_limit integer,
  ADD COLUMN scheduled_from timestamptz,
  ADD COLUMN is_special boolean NOT NULL DEFAULT false;
ALTER TABLE public.missions ADD CONSTRAINT gm_mission_description_bounds
  CHECK (char_length(description)<=500);
ALTER TABLE public.missions ADD CONSTRAINT gm_mission_repeat_contract
  CHECK (repeat_mode IN ('ONCE','DAILY','UNLIMITED')
    AND ((repeat_mode='DAILY' AND daily_limit BETWEEN 1 AND 100)
      OR (repeat_mode IN ('ONCE','UNLIMITED') AND daily_limit IS NULL)));
-- The run+profile+mission prefix serves ONCE and the daily bounded scan.
CREATE INDEX gm_submissions_mission_profile_day
  ON public.submissions(run_id,profile_id,mission_id,created_at DESC);

CREATE OR REPLACE FUNCTION public.gm_enforce_mission_schedule()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE m public.missions%ROWTYPE;v_zone text;v_today date;
 v_start timestamptz;v_end timestamptz;v_count integer;
BEGIN
 -- Source gm_submit already locks this per profile; repeating the same lock
 -- protects any future service-only writer while keeping different profiles
 -- concurrent. Never acquire a campaign-level EXCLUSIVE lock here.
 PERFORM pg_advisory_xact_lock(hashtextextended(
  'givemitz:submit-budget:'||NEW.run_id::text||':'||NEW.profile_id::text,34571));
 SELECT mi.* INTO m
 FROM public.missions mi
 WHERE mi.id=NEW.mission_id AND mi.campaign_id=NEW.campaign_id;
 IF NOT FOUND THEN
   RAISE EXCEPTION 'Mission unavailable' USING errcode='42501';
 END IF;
 SELECT c.timezone INTO v_zone FROM public.campaigns c WHERE c.id=NEW.campaign_id;
 -- Server time, not a browser-supplied timestamp.
 IF m.scheduled_from IS NOT NULL AND clock_timestamp()<m.scheduled_from THEN
  RAISE EXCEPTION 'Mission not started' USING errcode='P2103';
 END IF;
 IF m.repeat_mode='UNLIMITED' THEN RETURN NEW;END IF;
 IF m.repeat_mode='ONCE' THEN
  SELECT count(*) INTO v_count FROM public.submissions s
   WHERE s.run_id=NEW.run_id AND s.profile_id=NEW.profile_id
     AND s.mission_id=NEW.mission_id;
  IF v_count>=1 THEN
   RAISE EXCEPTION 'Mission already submitted' USING errcode='P2101';
  END IF;
 ELSE
  v_today:=(clock_timestamp() AT TIME ZONE v_zone)::date;
  v_start:=(v_today::timestamp AT TIME ZONE v_zone);
  v_end:=((v_today+1)::timestamp AT TIME ZONE v_zone);
  SELECT count(*) INTO v_count FROM public.submissions s
   WHERE s.run_id=NEW.run_id AND s.profile_id=NEW.profile_id
     AND s.mission_id=NEW.mission_id AND s.created_at>=v_start
     AND s.created_at<v_end;
  IF v_count>=m.daily_limit THEN
   RAISE EXCEPTION 'Mission daily limit reached' USING errcode='P2102';
  END IF;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.gm_enforce_mission_schedule() FROM PUBLIC,anon,authenticated;
DROP TRIGGER IF EXISTS gm_mission_schedule_before_insert ON public.submissions;
CREATE TRIGGER gm_mission_schedule_before_insert BEFORE INSERT
  ON public.submissions FOR EACH ROW EXECUTE FUNCTION public.gm_enforce_mission_schedule();

-- Evolve the draft editor atomically without removing the legacy v1 function.
-- The existing RPC performs tenant ownership, campaign lock, mission version
-- lock, input schema validation and audit. This wrapper only validates the
-- added fields and writes them inside the same transaction.
CREATE OR REPLACE FUNCTION public.gm_save_draft_mission_v2(
 p_owner uuid,p_campaign uuid,p_mission uuid,p_expected_version integer,p_spec jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_base jsonb;v_result jsonb;v_mode text;v_description text;
 v_daily integer;v_schedule timestamptz;v_special boolean;
 v_m public.missions%ROWTYPE;
BEGIN
 IF p_spec IS NULL OR jsonb_typeof(p_spec)<>'object' THEN
  RAISE EXCEPTION 'Invalid mission request' USING errcode='22023';END IF;
 IF EXISTS(SELECT 1 FROM jsonb_object_keys(p_spec) AS j(k)
   WHERE k NOT IN ('title','activity_key','impact_unit','step_size',
    'points_per_step','entries_per_step','field_schema','verify_mode','is_active',
    'description','repeat_mode','daily_limit','scheduled_from','is_special')) OR
    (SELECT count(*) FROM jsonb_object_keys(p_spec))>14 OR
    octet_length(p_spec::text)>12000 THEN
  RAISE EXCEPTION 'Unsupported mission property' USING errcode='22023';END IF;
 v_description:=btrim(coalesce(p_spec->>'description',''));
 IF char_length(v_description)>500 OR
  (p_spec ? 'description' AND jsonb_typeof(p_spec->'description')<>'string') THEN
  RAISE EXCEPTION 'Invalid mission description' USING errcode='22023';END IF;
 v_mode:=coalesce(p_spec->>'repeat_mode','UNLIMITED');
 IF v_mode NOT IN ('ONCE','DAILY','UNLIMITED') OR
    (p_spec ? 'repeat_mode' AND jsonb_typeof(p_spec->'repeat_mode')<>'string') THEN
  RAISE EXCEPTION 'Invalid repeat mode' USING errcode='22023';END IF;
 IF p_spec ? 'daily_limit' AND jsonb_typeof(p_spec->'daily_limit') NOT IN ('number','null') THEN
  RAISE EXCEPTION 'Invalid daily limit' USING errcode='22023';END IF;
 IF v_mode='DAILY' THEN
   v_daily:=coalesce((p_spec->>'daily_limit')::integer,1);
   IF v_daily NOT BETWEEN 1 AND 100 THEN
    RAISE EXCEPTION 'Invalid daily limit' USING errcode='22023';END IF;
 ELSE
   IF p_spec->>'daily_limit' IS NOT NULL THEN
    RAISE EXCEPTION 'Daily limit requires DAILY mode' USING errcode='22023';END IF;
   v_daily:=NULL;
 END IF;
 IF p_spec ? 'scheduled_from' AND p_spec->'scheduled_from'<>'null'::jsonb THEN
  IF jsonb_typeof(p_spec->'scheduled_from')<>'string' OR
    (p_spec->>'scheduled_from') !~
    '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}(:[0-9]{2})?(\.[0-9]+)?(Z|[+-][0-9]{2}:[0-9]{2})$' THEN
    RAISE EXCEPTION 'Scheduled time must include timezone' USING errcode='22023';END IF;
  v_schedule:=(p_spec->>'scheduled_from')::timestamptz;
 END IF;
 IF p_spec ? 'is_special' AND jsonb_typeof(p_spec->'is_special')<>'boolean' THEN
  RAISE EXCEPTION 'Invalid special flag' USING errcode='22023';END IF;
 v_special:=coalesce((p_spec->>'is_special')::boolean,false);
 v_base:=p_spec-'description'-'repeat_mode'-'daily_limit'-'scheduled_from'-'is_special';
 -- For old clients editing the same mission, preserve the new properties.
 v_result:=public.gm_save_draft_mission(
  p_owner,p_campaign,p_mission,p_expected_version,v_base);
 -- The original function just checked owner and locked the mission row.
 -- Keep omitted v2 fields unchanged for legacy editors and partial updates.
 IF p_expected_version>0 THEN
  SELECT * INTO v_m FROM public.missions
    WHERE id=p_mission AND campaign_id=p_campaign;
  IF NOT (p_spec ? 'description') THEN v_description:=v_m.description;END IF;
  IF NOT (p_spec ? 'repeat_mode') THEN v_mode:=v_m.repeat_mode;END IF;
  IF NOT (p_spec ? 'daily_limit') AND v_mode='DAILY' THEN
   v_daily:=coalesce(v_m.daily_limit,1);END IF;
  IF v_mode<>'DAILY' THEN v_daily:=NULL;END IF;
  IF NOT (p_spec ? 'scheduled_from') THEN v_schedule:=v_m.scheduled_from;END IF;
  IF NOT (p_spec ? 'is_special') THEN v_special:=v_m.is_special;END IF;
 END IF;
 IF coalesce((v_result->>'unchanged')::boolean,false) THEN
   SELECT * INTO v_m FROM public.missions WHERE id=p_mission AND campaign_id=p_campaign;
   IF v_m.description IS DISTINCT FROM v_description OR
      v_m.repeat_mode IS DISTINCT FROM v_mode OR
      v_m.daily_limit IS DISTINCT FROM v_daily OR
      v_m.scheduled_from IS DISTINCT FROM v_schedule OR
      v_m.is_special IS DISTINCT FROM v_special THEN
    RAISE EXCEPTION 'Mission replay differs' USING errcode='23505';
   END IF;
   RETURN v_result;
 END IF;
 UPDATE public.missions SET description=v_description,repeat_mode=v_mode,
   daily_limit=v_daily,scheduled_from=v_schedule,is_special=v_special
 WHERE id=p_mission AND campaign_id=p_campaign;
 RETURN v_result;
END $$;
REVOKE ALL ON FUNCTION public.gm_save_draft_mission_v2(uuid,uuid,uuid,integer,jsonb)
 FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_save_draft_mission_v2(uuid,uuid,uuid,integer,jsonb)
 TO service_role;

-- Existing owner catalog receives the same metadata without changing its JSON envelope.
CREATE OR REPLACE FUNCTION public.gm_admin_mission_catalog(
 p_owner uuid, p_campaign uuid
) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path=public,pg_temp AS $$
DECLARE v_status text; v_rows jsonb;
BEGIN
 SELECT c.status INTO v_status FROM public.campaigns c
 JOIN public.organizations o ON o.id=c.organization_id
 WHERE c.id=p_campaign AND o.owner_id=p_owner;
 IF NOT FOUND THEN RAISE EXCEPTION 'Campaign not found or unauthorized' USING errcode='42501'; END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object(
  'id',m.id,'title',m.title,'activity_key',m.activity_key,
  'impact_unit',m.impact_unit,'step_size',m.step_size,
  'points_per_step',m.points_per_step,'entries_per_step',m.entries_per_step,
  'verify_mode',m.verify_mode,'is_active',m.is_active,'version',m.version,
  'field_schema',m.field_schema,'description',m.description,
  'repeat_mode',m.repeat_mode,'daily_limit',m.daily_limit,
  'scheduled_from',m.scheduled_from,'is_special',m.is_special,
  'created_at',m.created_at
 ) ORDER BY m.created_at,m.id),'[]'::jsonb) INTO v_rows
 FROM public.missions m WHERE m.campaign_id=p_campaign;
 RETURN jsonb_build_object('campaign_id',p_campaign,'campaign_status',v_status,
    'editable',v_status='DRAFT','missions',v_rows);
END $$;


REVOKE ALL ON FUNCTION public.gm_admin_mission_catalog(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_admin_mission_catalog(uuid,uuid) TO service_role;
