-- S29: owned campaign story content, four opt-in modules, public CDN projection.
-- Do not store participant identifiers or embed HTML/URLs in story data.
-- Only manager writes, public publisher reads pre-curated content. No client table grants.
CREATE TABLE public.gm_campaign_story (
 campaign_id uuid PRIMARY KEY REFERENCES public.campaigns(id) ON DELETE RESTRICT,
 rules_text text NOT NULL DEFAULT '' CHECK(char_length(rules_text)<=1800 AND rules_text !~ '[<>]'),
 announcements jsonb NOT NULL DEFAULT '[]'::jsonb CHECK(jsonb_typeof(announcements)='array' AND octet_length(announcements::text)<=3300),
 prizes jsonb NOT NULL DEFAULT '[]'::jsonb CHECK(jsonb_typeof(prizes)='array' AND octet_length(prizes::text)<=3300),
 spotlights jsonb NOT NULL DEFAULT '[]'::jsonb CHECK(jsonb_typeof(spotlights)='array' AND octet_length(spotlights::text)<=1800),
 revision integer NOT NULL DEFAULT 1 CHECK(revision>0),
 updated_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE public.gm_campaign_story ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.gm_campaign_story FROM PUBLIC, anon, authenticated;
GRANT SELECT,INSERT,UPDATE ON TABLE public.gm_campaign_story TO service_role;

-- Narrow validation shared by owner-written messages, no inline HTML or URLs.
CREATE OR REPLACE FUNCTION public.gm_story_plain_text(p_value text,p_max int)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path=public,pg_temp AS $$
 SELECT p_value IS NOT NULL AND char_length(btrim(p_value)) BETWEEN 1 AND p_max
  AND p_value !~ '[<>]' AND p_value !~* '(https?://|www\.|[[:cntrl:]])'
$$;

CREATE OR REPLACE FUNCTION public.gm_get_campaign_story(p_owner uuid,p_campaign uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_s public.gm_campaign_story%rowtype;
BEGIN
 IF NOT EXISTS (SELECT 1 FROM public.campaigns c JOIN public.organizations o
  ON o.id=c.organization_id WHERE c.id=p_campaign AND o.owner_id=p_owner) THEN
  RAISE EXCEPTION 'Campaign story not found or unauthorized' USING errcode='42501';END IF;
 SELECT * INTO v_s FROM public.gm_campaign_story WHERE campaign_id=p_campaign;
 RETURN jsonb_build_object('version',1,'campaign_id',p_campaign,
  'revision',coalesce(v_s.revision,0),'rules',coalesce(v_s.rules_text,''),
  'announcements',coalesce(v_s.announcements,'[]'::jsonb),
  'prizes',coalesce(v_s.prizes,'[]'::jsonb),
  'spotlights',coalesce(v_s.spotlights,'[]'::jsonb));
END $$;

-- Single atomic replacement per explicitly named field. Missing fields retain values;
-- an empty array clears. No unbounded append / per-viewer writes.
CREATE OR REPLACE FUNCTION public.gm_set_campaign_story(p_owner uuid,p_campaign uuid,p_patch jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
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
    OR v_rules ~* '(https?://|www\.|[[:cntrl:]])') THEN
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
END $$;

-- Only already started announcements/spotlights enter publicly accessible
-- immutable configs. Future private manager announcements never leak early.
CREATE OR REPLACE FUNCTION public.gm_public_campaign_story(p_campaign uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_story public.gm_campaign_story%rowtype;v_flags jsonb;v_now timestamptz:=clock_timestamp();
 v_announcements jsonb;v_spotlights jsonb;v_rules text;v_prizes jsonb;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.campaigns c WHERE c.id=p_campaign
   AND c.status IN ('FREE_ACTIVE','LIVE','ENDED')) THEN RETURN NULL;END IF;
 v_flags:=public.gm_effective_campaign_modules(p_campaign);
 SELECT * INTO v_story FROM public.gm_campaign_story WHERE campaign_id=p_campaign;
 v_rules:=CASE WHEN coalesce((v_flags->>'campaign_rules')::boolean,false)
    THEN coalesce(v_story.rules_text,'') ELSE '' END;
 v_prizes:=CASE WHEN coalesce((v_flags->>'prize_gallery')::boolean,false)
    THEN coalesce(v_story.prizes,'[]'::jsonb) ELSE '[]'::jsonb END;
 SELECT coalesce(jsonb_agg(jsonb_build_object('text',x.value->>'text',
   'starts_at',x.value->>'starts_at','ends_at',x.value->>'ends_at') ORDER BY x.value->>'starts_at'), '[]'::jsonb)
 INTO v_announcements FROM jsonb_array_elements(coalesce(v_story.announcements,'[]'::jsonb)) x
 WHERE coalesce((v_flags->>'campaign_notifications')::boolean,false)
   AND (x.value->>'starts_at')::timestamptz<=v_now
   AND (x.value->>'ends_at')::timestamptz>v_now;
 SELECT coalesce(jsonb_agg(jsonb_build_object('mission_id',x.value->>'mission_id',
   'starts_at',x.value->>'starts_at','ends_at',x.value->>'ends_at') ORDER BY x.value->>'starts_at'), '[]'::jsonb)
 INTO v_spotlights FROM jsonb_array_elements(coalesce(v_story.spotlights,'[]'::jsonb)) x
 WHERE coalesce((v_flags->>'dynamic_mission_spotlight')::boolean,false)
   AND (x.value->>'starts_at')::timestamptz<=v_now
   AND (x.value->>'ends_at')::timestamptz>v_now
   AND EXISTS(SELECT 1 FROM public.missions m WHERE m.id=(x.value->>'mission_id')::uuid
     AND m.campaign_id=p_campaign AND m.is_active);
 RETURN jsonb_build_object('version',1,'rules',v_rules,
  'announcements',v_announcements,'prizes',v_prizes,'spotlights',v_spotlights);
END $$;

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
  'prize_gallery',false,'dynamic_mission_spotlight',false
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
  v_effective:=v_effective||'{"personal_levels":false,"streaks":false}'::jsonb;
 end if;
 if (v_defaults->>'streaks')::boolean=false then
  v_effective:=jsonb_set(v_effective,'{streaks}','false'::jsonb);
 end if;
 -- An unsupported group structure or owner-disabled group board must NEVER
 -- permit a rank alert to be public. This rule also handles previously saved
 -- overrides if the campaign group list later changes.
 if (v_effective->>'group_leaderboard')::boolean is distinct from true then
  v_effective:=jsonb_set(v_effective,'{leader_change_alert}','false'::jsonb);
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
    jsonb_typeof(p_patch)<>'object' OR octet_length(p_patch::text)>512 THEN
  RAISE EXCEPTION 'Invalid module configuration' USING errcode='22023';END IF;
 IF (SELECT count(*) FROM jsonb_object_keys(p_patch))>18 THEN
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
                   'prize_gallery','dynamic_mission_spotlight') OR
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
END $$;

CREATE OR REPLACE FUNCTION public.gm_public_campaign_modules(p_campaign uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT CASE WHEN c.status IN ('FREE_ACTIVE','LIVE','ENDED') THEN
   jsonb_build_object('version',6,'flags',public.gm_effective_campaign_modules(c.id))
 ELSE NULL END FROM public.campaigns c WHERE c.id=p_campaign
$$;

-- Service-role-only RPCs, no new browser grants.
REVOKE ALL ON FUNCTION public.gm_story_plain_text(text,integer) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.gm_get_campaign_story(uuid,uuid) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.gm_set_campaign_story(uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.gm_public_campaign_story(uuid) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.gm_default_campaign_modules(uuid) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.gm_effective_campaign_modules(uuid) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.gm_set_campaign_modules(uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.gm_public_campaign_modules(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_get_campaign_story(uuid,uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.gm_set_campaign_story(uuid,uuid,jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.gm_public_campaign_story(uuid) TO service_role;