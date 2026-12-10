-- R45 candidate: multi-line campaign rules. NOT APPLIED. Disposable PG17 first; never edit applied migration history.
-- Problem: s29 rejects every [[:cntrl:]] character in rules, which includes newline, so organizers cannot save rules on several lines
-- (the raffle terms of R29/R36/R37 are multi-line too). Fix: allow \t \n \r only; all other control characters are still refused.
-- Drift guard: runs only against the exact s29 definition; any other definition stops the script.
DO $guard$ BEGIN
 IF to_regprocedure('public.gm_set_campaign_story(uuid,uuid,jsonb)') IS NULL
    OR md5(pg_get_functiondef('public.gm_set_campaign_story(uuid,uuid,jsonb)'::regprocedure))<>'dd57ee80b3878d3162ed555888101075' THEN
  RAISE EXCEPTION 'R45 drift: gm_set_campaign_story is not the s29 definition' USING errcode='55000';
 END IF;
END $guard$;
CREATE OR REPLACE FUNCTION public.gm_set_campaign_story(p_owner uuid, p_campaign uuid, p_patch jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_campaign public.campaigns%rowtype;v_existing public.gm_campaign_story%rowtype;
 v_rules text;v_announcements jsonb;v_prizes jsonb;v_spotlights jsonb;
 v_entry jsonb;v_key text;v_start timestamptz;v_end timestamptz;v_mission uuid;v_changes boolean;
BEGIN
 IF p_owner IS NULL OR p_campaign IS NULL OR p_patch IS NULL OR
   jsonb_typeof(p_patch)<>'object' OR octet_length(p_patch::text)>9000 OR
   (SELECT count(*) FROM jsonb_object_keys(p_patch))>4 THEN
  RAISE EXCEPTION 'Invalid story patch' USING errcode='22023';END IF;
 FOR v_key IN SELECT jsonb_object_keys(p_patch) LOOP
  IF v_key NOT IN ('rules','announcements','prizes','spotlights') THEN
   RAISE EXCEPTION 'Unknown story field' USING errcode='22023';END IF;
 END LOOP;
 SELECT c.* INTO v_campaign FROM public.campaigns c JOIN public.organizations o
  ON o.id=c.organization_id WHERE c.id=p_campaign AND o.owner_id=p_owner FOR UPDATE OF c;
 IF NOT FOUND THEN RAISE EXCEPTION 'Campaign story not found or unauthorized' USING errcode='42501';END IF;
 IF v_campaign.status NOT IN ('DRAFT','FREE_ACTIVE','LIVE') THEN
  RAISE EXCEPTION 'Story is read-only' USING errcode='23514';END IF;
 SELECT * INTO v_existing FROM public.gm_campaign_story WHERE campaign_id=p_campaign;
 v_rules:=coalesce(v_existing.rules_text,'');
 v_announcements:=coalesce(v_existing.announcements,'[]'::jsonb);
 v_prizes:=coalesce(v_existing.prizes,'[]'::jsonb);
 v_spotlights:=coalesce(v_existing.spotlights,'[]'::jsonb);
 IF p_patch ? 'rules' THEN
  IF jsonb_typeof(p_patch->'rules')<>'string' THEN
   RAISE EXCEPTION 'Invalid rules' USING errcode='22023';END IF;
  v_rules:=btrim(p_patch->>'rules');
  IF v_rules<>'' AND (char_length(v_rules)>1800 OR v_rules ~ '[<>]'
    OR v_rules ~* '(https?://|www\.)' OR v_rules ~ '[\x01-\x08\x0B\x0C\x0E-\x1F\x7F]') THEN
   RAISE EXCEPTION 'Rules must be plain text' USING errcode='22023';END IF;
 END IF;
 IF p_patch ? 'announcements' THEN
  v_announcements:=p_patch->'announcements';
  IF jsonb_typeof(v_announcements)<>'array' OR jsonb_array_length(v_announcements)>4
    OR octet_length(v_announcements::text)>3300 THEN
   RAISE EXCEPTION 'Invalid announcements' USING errcode='22023';END IF;
  FOR v_entry IN SELECT value FROM jsonb_array_elements(v_announcements) LOOP
   IF jsonb_typeof(v_entry)<>'object' OR
     (SELECT count(*) FROM jsonb_object_keys(v_entry))<>3 OR
     NOT (v_entry ?& ARRAY['text','starts_at','ends_at']) OR
     NOT public.gm_story_plain_text(v_entry->>'text',220) THEN
    RAISE EXCEPTION 'Invalid announcement fields' USING errcode='22023';END IF;
   BEGIN v_start:=(v_entry->>'starts_at')::timestamptz;
     v_end:=(v_entry->>'ends_at')::timestamptz;
   EXCEPTION WHEN others THEN RAISE EXCEPTION 'Invalid announcement dates' USING errcode='22023';END;
   IF v_start IS NULL OR v_end IS NULL OR v_end<=v_start OR
      v_end>v_start+interval '31 days' THEN
    RAISE EXCEPTION 'Invalid announcement window' USING errcode='22023';END IF;
  END LOOP;
 END IF;
 IF p_patch ? 'prizes' THEN
  v_prizes:=p_patch->'prizes';
  IF jsonb_typeof(v_prizes)<>'array' OR jsonb_array_length(v_prizes)>8
    OR octet_length(v_prizes::text)>3300 THEN
   RAISE EXCEPTION 'Invalid prize gallery' USING errcode='22023';END IF;
  FOR v_entry IN SELECT value FROM jsonb_array_elements(v_prizes) LOOP
   IF jsonb_typeof(v_entry)<>'object' OR
     (SELECT count(*) FROM jsonb_object_keys(v_entry))<>2 OR
     NOT (v_entry ?& ARRAY['title','description']) OR
     NOT public.gm_story_plain_text(v_entry->>'title',90) OR
     NOT public.gm_story_plain_text(v_entry->>'description',260) THEN
    RAISE EXCEPTION 'Invalid prize description' USING errcode='22023';END IF;
  END LOOP;
 END IF;
 IF p_patch ? 'spotlights' THEN
  v_spotlights:=p_patch->'spotlights';
  IF jsonb_typeof(v_spotlights)<>'array' OR jsonb_array_length(v_spotlights)>6
    OR octet_length(v_spotlights::text)>1800 THEN
   RAISE EXCEPTION 'Invalid mission spotlights' USING errcode='22023';END IF;
  FOR v_entry IN SELECT value FROM jsonb_array_elements(v_spotlights) LOOP
   IF jsonb_typeof(v_entry)<>'object' OR
     (SELECT count(*) FROM jsonb_object_keys(v_entry))<>3 OR
     NOT (v_entry ?& ARRAY['mission_id','starts_at','ends_at']) THEN
    RAISE EXCEPTION 'Invalid spotlight fields' USING errcode='22023';END IF;
   BEGIN v_mission:=(v_entry->>'mission_id')::uuid;
     v_start:=(v_entry->>'starts_at')::timestamptz;
     v_end:=(v_entry->>'ends_at')::timestamptz;
   EXCEPTION WHEN others THEN RAISE EXCEPTION 'Invalid spotlight identifiers or dates' USING errcode='22023';END;
   IF v_start IS NULL OR v_end IS NULL OR v_end<=v_start OR
      v_end>v_start+interval '31 days' OR NOT EXISTS
     (SELECT 1 FROM public.missions m WHERE m.id=v_mission AND m.campaign_id=p_campaign AND m.is_active) THEN
    RAISE EXCEPTION 'Spotlight mission must belong to campaign' USING errcode='23514';END IF;
  END LOOP;
 END IF;
 v_changes:=v_existing.campaign_id IS NULL OR
    (v_rules,v_announcements,v_prizes,v_spotlights) IS DISTINCT FROM
    (v_existing.rules_text,v_existing.announcements,v_existing.prizes,v_existing.spotlights);
 IF v_changes THEN
  INSERT INTO public.gm_campaign_story(campaign_id,rules_text,announcements,prizes,spotlights,updated_by)
  VALUES(p_campaign,v_rules,v_announcements,v_prizes,v_spotlights,p_owner)
  ON CONFLICT(campaign_id) DO UPDATE SET
   rules_text=excluded.rules_text,announcements=excluded.announcements,
   prizes=excluded.prizes,spotlights=excluded.spotlights,
   updated_by=excluded.updated_by,updated_at=clock_timestamp(),
   revision=public.gm_campaign_story.revision+1;
  INSERT INTO public.audit_events(organization_id,campaign_id,actor_id,action,subject_id,metadata)
   VALUES(v_campaign.organization_id,p_campaign,p_owner,'campaign.story.updated',p_campaign,
    jsonb_build_object('changed_keys',(SELECT coalesce(jsonb_agg(key),'[]'::jsonb)
      FROM jsonb_object_keys(p_patch) AS k(key))));
  UPDATE public.gm_public_snapshot_jobs SET
   next_due_at='-infinity'::timestamptz,config_hash=NULL,published_at=NULL,
   updated_at=clock_timestamp() WHERE campaign_id=p_campaign;
 END IF;
 RETURN public.gm_get_campaign_story(p_owner,p_campaign);
END $function$;
DO $verify$ BEGIN
 IF pg_get_functiondef('public.gm_set_campaign_story(uuid,uuid,jsonb)'::regprocedure) NOT LIKE '%x0E-%' THEN RAISE EXCEPTION 'R45 verify failed' USING errcode='55000'; END IF;
END $verify$;
