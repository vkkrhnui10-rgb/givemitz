-- R84 CANDIDATE. The platform operator decides, per kind of organization, which add-ons are recommended (stage 3).
--  * gm_r84_kind_defaults: one row per org kind with a list of add-on ids (max 6). The list is what the owner sees under
--    "recommended for your campaign", and the ones that map to a server module are ON when a NEW campaign is created.
--    Big add-ons (raffle, tehillim, wheel, boxes, catch, live quiz...) are only recommended, never switched on silently.
--  * campaigns.kind_defaults (jsonb, null for every existing campaign): the module switches copied at creation time by a
--    BEFORE INSERT trigger, so changing the table later never changes a campaign that already exists.
--  * gm_default_campaign_modules reads campaigns.kind_defaults. A campaign with null there behaves exactly as before.
--  * gm_r84_kind_defaults_get(actor): all rows, for the operator console. gm_r84_kind_defaults_for(actor, campaign): one row, for the
--    campaign owner. gm_r84_kind_defaults_set(actor, kind, ids, reason): operator only, one audit row.
-- Service role only. The edge route also requires an aal2 (MFA) session for the operator calls.
BEGIN;
DO $guard$ BEGIN
 IF to_regclass('public.gm_platform_operators') IS NULL OR to_regclass('public.gm_operator_audit') IS NULL
  OR to_regprocedure('public.gm_s46_actor_allowed(uuid)') IS NULL OR to_regprocedure('public.gm_r82_is_operator(uuid)') IS NULL OR to_regprocedure('public.gm_s42_owner(uuid,uuid)') IS NULL
  OR to_regprocedure('public.gm_default_campaign_modules(uuid)') IS NULL THEN
  RAISE EXCEPTION 'R84_VERSION_DRIFT: S43/S46/R82 missing' USING errcode='55000'; END IF;
 IF to_regclass('public.gm_r84_kind_defaults') IS NOT NULL THEN
  RAISE EXCEPTION 'R84_VERSION_DRIFT: already applied' USING errcode='55000'; END IF;
 IF md5((SELECT prosrc FROM pg_proc WHERE oid='public.gm_default_campaign_modules(uuid)'::regprocedure))<>'b651e35907077922c4397fecf696e760' THEN
  RAISE EXCEPTION 'R84_VERSION_DRIFT: gm_default_campaign_modules body changed' USING errcode='55000'; END IF;
END $guard$;

CREATE TABLE public.gm_r84_kind_defaults (
 org_kind text PRIMARY KEY CHECK (org_kind IN ('youth','school','community','nonprofit','other','family')),
 addons text[] NOT NULL DEFAULT '{}' CHECK (cardinality(addons)<=6),
 updated_by uuid REFERENCES auth.users(id),
 updated_at timestamptz NOT NULL DEFAULT now());
ALTER TABLE public.gm_r84_kind_defaults ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.gm_r84_kind_defaults FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.gm_r84_kind_defaults TO service_role;

-- The starting recommendation (same as the dashboard showed before). The operator changes it from the console.
INSERT INTO public.gm_r84_kind_defaults(org_kind,addons) VALUES
 ('school','{raffle,achievements,daily-challenge}'),
 ('youth','{raffle,daily-challenge,group-alerts}'),
 ('community','{tehillim,milestones,announcements}'),
 ('nonprofit','{milestones,goals,announcements}'),
 ('family','{streak,wheel,goals}'),
 ('other','{daily-challenge,milestones,raffle}');

-- Every add-on id the console may recommend, and the server module behind it (null: no module, recommendation only).
CREATE FUNCTION public.gm_r84_addon_module(p_id text) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path='' AS $f$
 SELECT CASE p_id
  WHEN 'achievements' THEN 'personal_levels' WHEN 'streak' THEN 'streaks'
  WHEN 'milestones' THEN 'goal_progress' WHEN 'goals' THEN 'goal_progress'
  WHEN 'announcements' THEN 'campaign_notifications' WHEN 'prizes' THEN 'prize_gallery'
  WHEN 'hall-of-fame' THEN 'individual_leaderboard' WHEN 'group-alerts' THEN 'leader_change_alert'
  WHEN 'surprise-button' THEN 'daily_surprise_button' ELSE NULL END
$f$;
CREATE FUNCTION public.gm_r84_addon_known(p_id text) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path='' AS $f$
 SELECT p_id = ANY(ARRAY['achievements','streak','milestones','goals','announcements','prizes','hall-of-fame','group-alerts',
  'surprise-button','daily-challenge','bonus','flash','quiz','raffle','tehillim','wheel','boxes','catch','live-quiz'])
$f$;

ALTER TABLE public.campaigns ADD COLUMN kind_defaults jsonb;

-- The module switches a NEW campaign of this kind starts with. A module that has no recommended add-on is switched off,
-- but only the three the platform used to switch on itself can change (the rest already start off).
CREATE FUNCTION public.gm_r84_start_modules(p_kind text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $f$
 SELECT jsonb_build_object(
  'personal_levels',coalesce('achievements'=ANY(d.addons),false),
  'streaks',coalesce('streak'=ANY(d.addons),false),
  'goal_progress',coalesce('milestones'=ANY(d.addons) OR 'goals'=ANY(d.addons),false),
  'campaign_notifications',coalesce('announcements'=ANY(d.addons),false),
  'prize_gallery',coalesce('prizes'=ANY(d.addons),false),
  'individual_leaderboard',coalesce('hall-of-fame'=ANY(d.addons),false),
  'leader_change_alert',coalesce('group-alerts'=ANY(d.addons),false),
  'daily_surprise_button',coalesce('surprise-button'=ANY(d.addons),false))
 FROM (SELECT addons FROM public.gm_r84_kind_defaults WHERE org_kind=p_kind) d
$f$;

CREATE FUNCTION public.gm_r84_campaign_kind_defaults() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $f$
BEGIN
 IF NEW.kind_defaults IS NULL THEN NEW.kind_defaults:=public.gm_r84_start_modules(NEW.org_kind); END IF;
 RETURN NEW;
END $f$;
CREATE TRIGGER gm_r84_campaign_kind_defaults BEFORE INSERT ON public.campaigns
 FOR EACH ROW EXECUTE FUNCTION public.gm_r84_campaign_kind_defaults();

-- Same body as before, plus the per-campaign copy. A campaign whose kind_defaults is null (every campaign that exists today)
-- gets exactly the old result. A stored 'true' never turns on something the campaign cannot support (goal_progress needs a goal).
CREATE OR REPLACE FUNCTION public.gm_default_campaign_modules(p_campaign uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT b.m || coalesce((
   SELECT jsonb_object_agg(k.key,
     CASE k.key
      WHEN 'goal_progress' THEN (b.m->>'goal_progress')::boolean AND (k.value)::text='true'
      WHEN 'personal_levels' THEN (k.value)::text='true'
      WHEN 'streaks' THEN (b.m->>'streaks')::boolean AND (k.value)::text='true'
      ELSE (k.value)::text='true' END)
   FROM jsonb_each(c.kind_defaults) k WHERE jsonb_typeof(k.value)='boolean'),'{}'::jsonb)
 FROM public.campaigns c, LATERAL (SELECT jsonb_build_object(
  'countdown',true,'mission_cards',true,
  'goal_progress',c.goal_amount IS NOT NULL,
  'group_leaderboard',c.strategy IN ('competition','both') AND
    (SELECT count(*) FROM public.campaign_groups g WHERE g.campaign_id=c.id)>=2,
  'approved_activity_feed',true,'private_progress',true,
  'personal_levels',true,'streaks',coalesce(c.duration_days,0)>=2,
  'daily_surprise_button',false,
  -- Never start a campaign with a chance draw silently enabled.
  'random_raffle',false,
  'leader_change_alert',false,'campaign_finish',true,
  'big_screen_mode',false,'share_buttons',true,
  'campaign_rules',false,'campaign_notifications',false,
  'prize_gallery',false,'dynamic_mission_spotlight',false,
  'individual_leaderboard',false,'raffle_tickets',false,
  'team_challenges',false) m) b
 WHERE c.id=p_campaign
$$;

CREATE FUNCTION public.gm_r84_kind_defaults_get(p_actor uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path='' AS $f$
BEGIN
 IF NOT public.gm_r82_is_operator(p_actor) THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 RETURN jsonb_build_object('rows',coalesce((SELECT jsonb_agg(jsonb_build_object('kind',org_kind,'addons',to_jsonb(addons),'updated_at',updated_at) ORDER BY org_kind) FROM public.gm_r84_kind_defaults),'[]'::jsonb));
END $f$;

-- For the campaign owner's dashboard: the recommendation for this campaign's kind. Owner of that campaign only.
CREATE FUNCTION public.gm_r84_kind_defaults_for(p_actor uuid,p_campaign uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path='' AS $f$
BEGIN
 IF p_actor IS NULL OR p_campaign IS NULL OR NOT public.gm_s42_owner(p_actor,p_campaign) THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 RETURN (SELECT jsonb_build_object('kind',c.org_kind,'addons',to_jsonb(coalesce(d.addons,'{}'::text[])))
  FROM public.campaigns c LEFT JOIN public.gm_r84_kind_defaults d ON d.org_kind=c.org_kind WHERE c.id=p_campaign);
END $f$;

CREATE FUNCTION public.gm_r84_kind_defaults_set(p_actor uuid,p_kind text,p_addons text[],p_reason text DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $f$
DECLARE v text[]; x text; old text[];
BEGIN
 IF NOT public.gm_r82_is_operator(p_actor) THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 IF p_kind IS NULL OR NOT EXISTS(SELECT 1 FROM public.gm_r84_kind_defaults WHERE org_kind=p_kind) THEN RAISE EXCEPTION 'Invalid request' USING errcode='22023'; END IF;
 IF p_addons IS NULL OR cardinality(p_addons)>6 THEN RAISE EXCEPTION 'Invalid request' USING errcode='22023'; END IF;
 v:='{}';
 FOREACH x IN ARRAY p_addons LOOP
  IF NOT public.gm_r84_addon_known(x) THEN RAISE EXCEPTION 'Invalid request' USING errcode='22023'; END IF;
  IF NOT x=ANY(v) THEN v:=v||x; END IF;
 END LOOP;
 SELECT addons INTO old FROM public.gm_r84_kind_defaults WHERE org_kind=p_kind FOR UPDATE;
 IF old=v THEN RETURN jsonb_build_object('kind',p_kind,'addons',to_jsonb(v),'changed',false); END IF;
 UPDATE public.gm_r84_kind_defaults SET addons=v,updated_by=p_actor,updated_at=clock_timestamp() WHERE org_kind=p_kind;
 INSERT INTO public.gm_operator_audit(actor_id,action,metadata)
  VALUES (p_actor,'kind_defaults.updated',jsonb_build_object('kind',p_kind,'from',to_jsonb(old),'to',to_jsonb(v),'reason',left(btrim(coalesce(p_reason,'')),300)));
 RETURN jsonb_build_object('kind',p_kind,'addons',to_jsonb(v),'changed',true);
END $f$;

REVOKE ALL ON FUNCTION public.gm_r84_addon_module(text),public.gm_r84_addon_known(text),public.gm_r84_start_modules(text),
 public.gm_r84_campaign_kind_defaults(),public.gm_r84_kind_defaults_get(uuid),public.gm_r84_kind_defaults_for(uuid,uuid),
 public.gm_r84_kind_defaults_set(uuid,text,text[],text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_r84_addon_module(text),public.gm_r84_addon_known(text),public.gm_r84_start_modules(text),
 public.gm_r84_kind_defaults_get(uuid),public.gm_r84_kind_defaults_for(uuid,uuid),public.gm_r84_kind_defaults_set(uuid,text,text[],text) TO service_role;
COMMIT;
