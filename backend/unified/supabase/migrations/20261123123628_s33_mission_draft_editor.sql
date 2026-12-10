-- S33: source-exact, tenant-isolated draft mission editor.
-- No arbitrary script code, uploads, billing, or changing a live mission's rules.
-- The client generates the UUID for safe creation replays. Mission versions
-- provide optimistic concurrency; historic submission.rules_snapshot is immutable.
CREATE OR REPLACE FUNCTION public.gm_save_draft_mission(
 p_owner uuid,p_campaign uuid,p_mission uuid,p_expected_version integer,p_spec jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_org uuid;v_existing public.missions%ROWTYPE;v_title text;v_activity text;
 v_unit text;v_step numeric;v_points integer;v_entries integer;v_schema jsonb;
 v_field jsonb;v_id text;v_type text;v_seen text[]:='{}';v_active boolean;
 v_version integer;
BEGIN
 IF p_owner IS NULL OR p_campaign IS NULL OR p_mission IS NULL OR
    p_expected_version IS NULL OR p_expected_version<0 OR
    p_spec IS NULL OR jsonb_typeof(p_spec)<>'object' OR
    octet_length(p_spec::text)>10000 THEN
  RAISE EXCEPTION 'Invalid mission request' USING errcode='22023';END IF;
 IF (SELECT count(*) FROM jsonb_object_keys(p_spec))>9 OR EXISTS(
  SELECT 1 FROM jsonb_object_keys(p_spec) AS k(key)
  WHERE key NOT IN ('title','activity_key','impact_unit','step_size',
    'points_per_step','entries_per_step','field_schema','verify_mode','is_active')
 ) THEN RAISE EXCEPTION 'Unsupported mission property' USING errcode='22023';END IF;
 v_title:=btrim(coalesce(p_spec->>'title',''));
 v_activity:=btrim(coalesce(p_spec->>'activity_key',''));
 v_unit:=btrim(coalesce(p_spec->>'impact_unit',''));
 IF char_length(v_title) NOT BETWEEN 1 AND 120 OR
    char_length(v_activity) NOT BETWEEN 1 AND 50 OR
    v_activity !~ '^[a-z][a-z0-9_]{0,49}$' OR
    char_length(v_unit) NOT BETWEEN 1 AND 60 THEN
  RAISE EXCEPTION 'Invalid mission metadata' USING errcode='22023';END IF;
 v_step:=(p_spec->>'step_size')::numeric;
 v_points:=(p_spec->>'points_per_step')::integer;
 v_entries:=(p_spec->>'entries_per_step')::integer;
 IF v_step IS NULL OR v_step<=0 OR v_step>5000 OR
    v_points IS NULL OR v_points NOT BETWEEN 0 AND 100000 OR
    v_entries IS NULL OR v_entries NOT BETWEEN 0 AND 100000 OR
    coalesce(p_spec->>'verify_mode','')<>'MANUAL' OR
    jsonb_typeof(p_spec->'is_active')<>'boolean' THEN
   RAISE EXCEPTION 'Invalid mission scoring or review mode' USING errcode='22023';END IF;
 v_active:=(p_spec->>'is_active')::boolean;
 v_schema:=p_spec->'field_schema';
 IF jsonb_typeof(v_schema)<>'array' OR jsonb_array_length(v_schema) NOT BETWEEN 1 AND 25
 THEN RAISE EXCEPTION 'Invalid field count' USING errcode='22023';END IF;
 FOR v_field IN SELECT value FROM jsonb_array_elements(v_schema) LOOP
   IF jsonb_typeof(v_field)<>'object' OR
      (SELECT count(*) FROM jsonb_object_keys(v_field))>7 OR EXISTS(
        SELECT 1 FROM jsonb_object_keys(v_field) k(key)
        WHERE key NOT IN ('id','type','required','min','max','options','maxLength'))
   THEN RAISE EXCEPTION 'Unsafe mission field' USING errcode='22023';END IF;
   v_id:=v_field->>'id';v_type:=v_field->>'type';
   IF v_id IS NULL OR v_id !~ '^[a-zA-Z][a-zA-Z0-9_]{0,49}$' OR
      (v_type IS NULL OR v_type NOT IN ('number','text','choice','boolean')) OR v_id=ANY(v_seen)
   THEN RAISE EXCEPTION 'Invalid or duplicate field' USING errcode='22023';END IF;
   v_seen:=array_append(v_seen,v_id);
   IF v_field?'required' AND jsonb_typeof(v_field->'required')<>'boolean'
   THEN RAISE EXCEPTION 'Invalid required marker' USING errcode='22023';END IF;
   IF v_type='choice' AND (jsonb_typeof(v_field->'options') IS DISTINCT FROM 'array' OR
       CASE WHEN jsonb_typeof(v_field->'options')='array'
         THEN jsonb_array_length(v_field->'options') NOT BETWEEN 1 AND 50
         ELSE true END)
   THEN RAISE EXCEPTION 'Invalid choices' USING errcode='22023';END IF;
   IF v_type='choice' AND EXISTS (SELECT 1 FROM jsonb_array_elements(v_field->'options') opt
       WHERE jsonb_typeof(opt.value)<>'string' OR char_length(opt.value#>>'{}')>200)
   THEN RAISE EXCEPTION 'Invalid choice text' USING errcode='22023';END IF;
   IF v_type='text' AND v_field?'maxLength' AND
       (v_field->>'maxLength')::integer NOT BETWEEN 1 AND 1000
   THEN RAISE EXCEPTION 'Invalid field length' USING errcode='22023';END IF;
 END LOOP;
 -- Owner check and row serialization are in the same transaction.
 SELECT c.organization_id INTO v_org FROM public.campaigns c
 JOIN public.organizations o ON o.id=c.organization_id
 WHERE c.id=p_campaign AND o.owner_id=p_owner AND c.status='DRAFT'
 FOR UPDATE OF c;
 IF NOT FOUND THEN RAISE EXCEPTION 'Draft unavailable or unauthorized' USING errcode='42501';END IF;
 SELECT * INTO v_existing FROM public.missions
 WHERE id=p_mission AND campaign_id=p_campaign FOR UPDATE;
 IF p_expected_version=0 THEN
   IF FOUND THEN
     IF v_existing.version=1 AND v_existing.title=v_title AND
        v_existing.activity_key=v_activity AND v_existing.impact_unit=v_unit AND
        v_existing.step_size=v_step AND v_existing.points_per_step=v_points AND
        v_existing.entries_per_step=v_entries AND v_existing.field_schema=v_schema AND
        v_existing.verify_mode='MANUAL' AND v_existing.is_active=v_active
     THEN RETURN jsonb_build_object('mission_id',p_mission,'version',1,'created',false,'unchanged',true);END IF;
     RAISE EXCEPTION 'Mission create ID already used' USING errcode='23505';
   END IF;
   IF (SELECT count(*) FROM public.missions WHERE campaign_id=p_campaign)>=100
   THEN RAISE EXCEPTION 'Mission capacity reached' USING errcode='23514';END IF;
   INSERT INTO public.missions(id,campaign_id,title,activity_key,impact_unit,
       step_size,points_per_step,entries_per_step,field_schema,verify_mode,is_active)
   VALUES(p_mission,p_campaign,v_title,v_activity,v_unit,v_step,v_points,v_entries,
       v_schema,'MANUAL',v_active);
   v_version:=1;
 ELSE
   IF NOT FOUND THEN RAISE EXCEPTION 'Mission not found' USING errcode='42501';END IF;
   IF v_existing.version<>p_expected_version
   THEN RAISE EXCEPTION 'Mission changed by another editor' USING errcode='40001';END IF;
   UPDATE public.missions SET title=v_title,activity_key=v_activity,impact_unit=v_unit,
       step_size=v_step,points_per_step=v_points,entries_per_step=v_entries,
       field_schema=v_schema,verify_mode='MANUAL',is_active=v_active,version=version+1
   WHERE id=p_mission RETURNING version INTO v_version;
 END IF;
 INSERT INTO public.audit_events(organization_id,campaign_id,actor_id,action,subject_id,metadata)
 VALUES(v_org,p_campaign,p_owner,CASE WHEN p_expected_version=0 THEN 'mission.created' ELSE 'mission.updated' END,
 p_mission,jsonb_build_object('version',v_version));
 RETURN jsonb_build_object('mission_id',p_mission,'version',v_version,
   'created',p_expected_version=0,'unchanged',false);
END $$;
REVOKE ALL ON FUNCTION public.gm_save_draft_mission(uuid,uuid,uuid,integer,jsonb)
 FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_save_draft_mission(uuid,uuid,uuid,integer,jsonb)
 TO service_role;
