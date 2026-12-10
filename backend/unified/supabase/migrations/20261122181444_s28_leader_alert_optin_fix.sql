-- S28 forward-only leader alert compatibility correction. Actual one source change:
-- default false does not mean structurally unsupported for a real group board.
CREATE OR REPLACE FUNCTION public.gm_set_campaign_modules(p_owner uuid, p_campaign uuid, p_patch jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_campaign public.campaigns%rowtype;v_previous jsonb;v_next jsonb;
 v_defaults jsonb;v_key text;
BEGIN
 IF p_owner IS NULL OR p_campaign IS NULL OR p_patch IS NULL OR
    jsonb_typeof(p_patch)<>'object' OR octet_length(p_patch::text)>512 THEN
  RAISE EXCEPTION 'Invalid module configuration' USING errcode='22023';END IF;
 IF (SELECT count(*) FROM jsonb_object_keys(p_patch))>14 THEN
  RAISE EXCEPTION 'Too many module overrides' USING errcode='22023';END IF;
 SELECT c.* INTO v_campaign FROM public.campaigns c
 JOIN public.organizations o ON o.id=c.organization_id
 WHERE c.id=p_campaign AND o.owner_id=p_owner FOR UPDATE OF c;
 IF NOT FOUND THEN RAISE EXCEPTION 'Campaign not found or unauthorized' USING errcode='42501';END IF;
 IF v_campaign.status NOT IN ('DRAFT','FREE_ACTIVE','LIVE') THEN
  RAISE EXCEPTION 'Campaign settings are read-only' USING errcode='23514';END IF;
 v_defaults:=public.gm_default_campaign_modules(p_campaign);
 FOR v_key IN SELECT jsonb_object_keys(p_patch) LOOP
  IF v_key NOT IN ('countdown','mission_cards','goal_progress','group_leaderboard',
                   'approved_activity_feed','private_progress','personal_levels',
                   'streaks','daily_surprise_button','random_raffle',
                   'leader_change_alert','campaign_finish','big_screen_mode','share_buttons') OR
     jsonb_typeof(p_patch->v_key)<>'boolean' THEN
   RAISE EXCEPTION 'Module unavailable or blocked' USING errcode='22023';END IF;
  IF v_key IN ('goal_progress','group_leaderboard','streaks') AND
      p_patch->>v_key='true' AND (v_defaults->>v_key)::boolean=false THEN
   RAISE EXCEPTION 'Module incompatible with campaign' USING errcode='23514';END IF;
 END LOOP;
 SELECT overrides INTO v_previous FROM public.gm_campaign_modules WHERE campaign_id=p_campaign;
 v_previous:=coalesce(v_previous,'{}'::jsonb);
 v_next:=v_previous||p_patch;
 -- Cross-module contract: a leader change cannot be announced when the
 -- aggregate group board is disabled by campaign settings or structure.
 IF coalesce((v_next->>'leader_change_alert')::boolean,false) AND
    coalesce((v_next->>'group_leaderboard')::boolean,
             (v_defaults->>'group_leaderboard')::boolean) IS NOT TRUE THEN
  RAISE EXCEPTION 'Leader alerts require group leaderboard' USING errcode='23514';
 END IF;
 IF v_next IS DISTINCT FROM v_previous THEN
  INSERT INTO public.gm_campaign_modules(campaign_id,overrides,updated_by)
  VALUES(p_campaign,v_next,p_owner)
  ON CONFLICT(campaign_id) DO UPDATE
   SET overrides=excluded.overrides,updated_by=excluded.updated_by,
       revision=public.gm_campaign_modules.revision+1,updated_at=clock_timestamp();
  INSERT INTO public.audit_events(organization_id,campaign_id,actor_id,action,subject_id,metadata)
  VALUES(v_campaign.organization_id,p_campaign,p_owner,'campaign.modules.updated',p_campaign,
   jsonb_build_object('version',1,'changed_keys',(SELECT jsonb_agg(key ORDER BY key)
    FROM jsonb_object_keys(p_patch) AS k(key))));
  UPDATE public.gm_public_snapshot_jobs
   SET next_due_at='-infinity'::timestamptz,config_hash=NULL,published_at=NULL,
       updated_at=clock_timestamp()
   WHERE campaign_id=p_campaign;
 END IF;
 RETURN public.gm_get_campaign_modules(p_owner,p_campaign);
END $function$
;
REVOKE ALL ON FUNCTION public.gm_set_campaign_modules(uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated;