-- R61 candidate: cross-track glue (phase 2). NOT APPLIED. Disposable PG first.
-- 2026-12-11, Claude (worker "glue"). Needs R56 (surprise boxes) and R58 (analytics + automations) as they are in the release plan.
-- Never edits applied migrations and redefines exactly ONE existing function, the documented extension point:
--  * gm_r58_analytics_ext(p_campaign, p_run, p_group): R58 left it returning {"boxes":null} for modules added later. It now returns
--    the surprise-box counters of ONE run (and of one group for a group guide, the same scope gm_r58_analytics already enforced):
--    boxes given / opened / sealed / automatic vs manual, participants who got one, box points, physical prizes pending / handed
--    over / cancelled, and the top boxes. Read-only; one indexed pass over gm_r56_box_grants (run_id leading index).
--    Analytics and the end-of-campaign report read it through gm_r58_analytics (owner/staff 'read' scope, unchanged).
--  * gm_r61_box_stats: the counters themselves (no caller of its own; not executable by any API role).
-- The automation "grant box" alignment (R58 calls gm_r56_box_grant with the rule's box) lives in R58 itself (not applied yet);
-- this file pins that state with a drift guard so a later change to the automation action is noticed.
BEGIN;
DO $guard$ BEGIN
 IF to_regclass('public.gm_r56_box_grants') IS NULL OR to_regclass('public.gm_r56_boxes') IS NULL
  OR to_regprocedure('public.gm_r56_box_grant(uuid,uuid,uuid,uuid,uuid)') IS NULL THEN
  RAISE EXCEPTION 'R61_VERSION_DRIFT: R56 not applied' USING errcode='55000'; END IF;
 IF to_regprocedure('public.gm_r58_analytics_ext(uuid,uuid,uuid)') IS NULL OR to_regprocedure('public.gm_r58_act(public.gm_r58_queue,public.gm_r58_rules)') IS NULL THEN
  RAISE EXCEPTION 'R61_VERSION_DRIFT: R58 not applied' USING errcode='55000'; END IF;
 IF to_regprocedure('public.gm_r61_box_stats(uuid,uuid,uuid)') IS NOT NULL THEN
  RAISE EXCEPTION 'R61_VERSION_DRIFT: already applied' USING errcode='55000'; END IF;
 IF md5(pg_get_functiondef('public.gm_r58_analytics_ext(uuid,uuid,uuid)'::regprocedure))<>'49c8b10c0cb6184d169d274e4833917c'
  OR md5(pg_get_functiondef('public.gm_r58_act(public.gm_r58_queue,public.gm_r58_rules)'::regprocedure))<>'16bab51eb98a08f2dd1332e88834d75a'
  OR md5(pg_get_functiondef('public.gm_r58_validate(uuid,text,jsonb,text,jsonb)'::regprocedure))<>'108ef0e5faad8bfc34443464449bbcdf' THEN
  RAISE EXCEPTION 'R61_VERSION_DRIFT: R58 analytics extension point or automation box action changed' USING errcode='55000'; END IF;
END $guard$;

-- Box counters of one run (optionally one group). Never names a participant, a code, a text or a prize winner.
CREATE FUNCTION public.gm_r61_box_stats(p_campaign uuid, p_run uuid, p_group uuid) RETURNS jsonb
LANGUAGE sql STABLE SET search_path TO '' AS $f$
 WITH g AS (
  SELECT gr.box_id,gr.profile_id,gr.state,gr.source,gr.points,gr.prize_state
  FROM public.gm_r56_box_grants gr
  WHERE p_run IS NOT NULL AND gr.run_id=p_run AND gr.campaign_id=p_campaign
   AND (p_group IS NULL OR EXISTS(SELECT 1 FROM public.participant_profiles pp WHERE pp.id=gr.profile_id AND pp.group_id=p_group))
 ), top AS (
  SELECT g.box_id,count(*) n,count(*) FILTER (WHERE g.state='OPENED') o FROM g GROUP BY g.box_id ORDER BY 2 DESC,1 LIMIT 8
 )
 SELECT jsonb_build_object(
  'enabled',EXISTS(SELECT 1 FROM public.gm_r56_boxes b WHERE b.campaign_id=p_campaign),
  'active_boxes',(SELECT count(*) FROM public.gm_r56_boxes b WHERE b.campaign_id=p_campaign AND b.active),
  'granted',(SELECT count(*) FROM g),
  'opened',(SELECT count(*) FROM g WHERE g.state='OPENED'),
  'sealed',(SELECT count(*) FROM g WHERE g.state='SEALED'),
  'auto',(SELECT count(*) FROM g WHERE g.source='auto'),
  'manual',(SELECT count(*) FROM g WHERE g.source='manual'),
  'participants',(SELECT count(DISTINCT g.profile_id) FROM g),
  'points',(SELECT coalesce(sum(g.points),0) FROM g),
  'prizes_pending',(SELECT count(*) FROM g WHERE g.prize_state='PENDING'),
  'prizes_redeemed',(SELECT count(*) FROM g WHERE g.prize_state='REDEEMED'),
  'prizes_cancelled',(SELECT count(*) FROM g WHERE g.prize_state='CANCELLED'),
  'by_box',(SELECT coalesce(jsonb_agg(jsonb_build_object('box_id',t.box_id,'title',b.title,'design',b.design,'granted',t.n,'opened',t.o) ORDER BY t.n DESC,t.box_id),'[]'::jsonb)
    FROM top t JOIN public.gm_r56_boxes b ON b.id=t.box_id))
$f$;
REVOKE ALL ON FUNCTION public.gm_r61_box_stats(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;

-- The R58 extension point, now with boxes. Same signature, same scope contract (run- and group-scoped).
CREATE OR REPLACE FUNCTION public.gm_r58_analytics_ext(p_campaign uuid, p_run uuid, p_group uuid) RETURNS jsonb
LANGUAGE sql STABLE SET search_path TO '' AS $f$ SELECT jsonb_build_object('boxes',public.gm_r61_box_stats(p_campaign,p_run,p_group)) $f$;
REVOKE ALL ON FUNCTION public.gm_r58_analytics_ext(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated;

DO $verify$ BEGIN
 IF to_regprocedure('public.gm_r61_box_stats(uuid,uuid,uuid)') IS NULL
  OR has_function_privilege('anon','public.gm_r61_box_stats(uuid,uuid,uuid)','EXECUTE')
  OR has_function_privilege('authenticated','public.gm_r61_box_stats(uuid,uuid,uuid)','EXECUTE')
  OR has_function_privilege('service_role','public.gm_r61_box_stats(uuid,uuid,uuid)','EXECUTE')
  OR has_function_privilege('anon','public.gm_r58_analytics_ext(uuid,uuid,uuid)','EXECUTE')
  OR has_function_privilege('authenticated','public.gm_r58_analytics_ext(uuid,uuid,uuid)','EXECUTE')
  OR pg_get_functiondef('public.gm_r58_analytics_ext(uuid,uuid,uuid)'::regprocedure) NOT LIKE '%gm_r61_box_stats%'
  OR (public.gm_r58_analytics_ext(gen_random_uuid(),NULL,NULL)->'boxes'->>'granted')<>'0' THEN
  RAISE EXCEPTION 'R61 verify failed' USING errcode='55000'; END IF;
END $verify$;
COMMIT;
