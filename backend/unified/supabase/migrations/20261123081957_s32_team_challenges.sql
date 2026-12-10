-- GiveMitz S32: team challenges from public approved aggregate only.
-- No public personal identities, no extra scoring, no new live watcher queries.
-- New team_challenges flag defaults OFF. Snapshot module protocol v8.
-- S24 originally allowed 512-byte overrides; all 21 explicit false flags now
-- require more space. Keep a strict bounded cap to prevent write amplification.
ALTER TABLE public.gm_campaign_modules DROP CONSTRAINT gm_campaign_modules_overrides_check;
ALTER TABLE public.gm_campaign_modules ADD CONSTRAINT gm_campaign_modules_overrides_check
  CHECK(jsonb_typeof(overrides)='object' AND octet_length(overrides::text)<=1024);

CREATE OR REPLACE FUNCTION public.gm_default_campaign_modules(p_campaign uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT jsonb_build_object(
  'countdown',true,'mission_cards',true,
  'goal_progress',c.goal_amount IS NOT NULL,
  'group_leaderboard',c.strategy IN ('competition','both') AND
    (SELECT count(*) FROM public.campaign_groups g WHERE g.campaign_id=c.id)>=2,
  'approved_activity_feed',true,'private_progress',true,
  'personal_levels',true,'streaks',coalesce(c.duration_days,0)>=2,
  'daily_surprise_button',coalesce(c.duration_days,1)>=2,
  -- Never start a campaign with a chance draw silently enabled.
  'random_raffle',false,
  'leader_change_alert',false,'campaign_finish',true,
  'big_screen_mode',false,'share_buttons',true,
  'campaign_rules',false,'campaign_notifications',false,
  'prize_gallery',false,'dynamic_mission_spotlight',false,
  'individual_leaderboard',false,'raffle_tickets',false,
  'team_challenges',false
 ) FROM public.campaigns c WHERE c.id=p_campaign
$$;

create or replace function public.gm_effective_campaign_modules(p_campaign uuid)
returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
declare v_defaults jsonb;v_overrides jsonb;v_effective jsonb;
begin
 v_defaults:=public.gm_default_campaign_modules(p_campaign);
 if v_defaults is null then return null;end if;
 select coalesce(m.overrides,'{}'::jsonb) into v_overrides
 from public.gm_campaign_modules m where m.campaign_id=p_campaign;
 v_effective:=v_defaults||coalesce(v_overrides,'{}'::jsonb);
 -- Campaign structure can change after a setting was saved. Never publish an
 -- impossible group scoreboard or goal after groups/goal have been removed.
 if (v_defaults->>'group_leaderboard')::boolean=false then
  v_effective:=jsonb_set(v_effective,'{group_leaderboard}','false'::jsonb);
 end if;
 if (v_defaults->>'goal_progress')::boolean=false then
  v_effective:=jsonb_set(v_effective,'{goal_progress}','false'::jsonb);
 end if;
 -- A disabled personal progress card cannot leak achievement details.
 if (v_effective->>'private_progress')::boolean=false then
  v_effective:=v_effective||'{"personal_levels":false,"streaks":false,"individual_leaderboard":false,"raffle_tickets":false}'::jsonb;
 end if;
 if (v_defaults->>'streaks')::boolean=false then
  v_effective:=jsonb_set(v_effective,'{streaks}','false'::jsonb);
 end if;
 -- An unsupported group structure or owner-disabled group board must NEVER
 -- permit a rank alert to be public. This rule also handles previously saved
 -- overrides if the campaign group list later changes.
 if (v_effective->>'group_leaderboard')::boolean is distinct from true then
  v_effective:=jsonb_set(v_effective,'{leader_change_alert}','false'::jsonb);
  v_effective:=jsonb_set(v_effective,'{team_challenges}','false'::jsonb);
 end if;
 return v_effective;
end $$;

CREATE OR REPLACE FUNCTION public.gm_set_campaign_modules(
 p_owner uuid,p_campaign uuid,p_patch jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_campaign public.campaigns%rowtype;v_previous jsonb;v_next jsonb;
 v_defaults jsonb;v_key text;
BEGIN
 IF p_owner IS NULL OR p_campaign IS NULL OR p_patch IS NULL OR
    jsonb_typeof(p_patch)<>'object' OR octet_length(p_patch::text)>1024 THEN
  RAISE EXCEPTION 'Invalid module configuration' USING errcode='22023';END IF;
 IF (SELECT count(*) FROM jsonb_object_keys(p_patch))>21 THEN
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
                   'leader_change_alert','campaign_finish','big_screen_mode','share_buttons',
                   'campaign_rules','campaign_notifications',
                   'prize_gallery','dynamic_mission_spotlight',
                   'individual_leaderboard','raffle_tickets','team_challenges') OR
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
 IF coalesce((v_next->>'team_challenges')::boolean,false) AND
    (v_defaults->>'group_leaderboard')::boolean IS NOT TRUE THEN
  RAISE EXCEPTION 'Team challenges require two eligible groups' USING errcode='23514';
 END IF;
 IF coalesce((v_next->>'team_challenges')::boolean,false) AND
    coalesce((v_next->>'group_leaderboard')::boolean,
             (v_defaults->>'group_leaderboard')::boolean) IS NOT TRUE THEN
  RAISE EXCEPTION 'Team challenges require group leaderboard' USING errcode='23514';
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
END $$;

CREATE OR REPLACE FUNCTION public.gm_public_campaign_modules(p_campaign uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT CASE WHEN c.status IN ('FREE_ACTIVE','LIVE','ENDED') THEN
   jsonb_build_object('version',8,'flags',public.gm_effective_campaign_modules(c.id))
 ELSE NULL END FROM public.campaigns c WHERE c.id=p_campaign
$$;


REVOKE ALL ON FUNCTION public.gm_default_campaign_modules(uuid) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.gm_effective_campaign_modules(uuid) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.gm_set_campaign_modules(uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.gm_public_campaign_modules(uuid) FROM PUBLIC,anon,authenticated;
