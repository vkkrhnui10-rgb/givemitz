-- R112 CANDIDATE (Duet round 2, "a day in the life", moments 10, K1, 11, 12; 25.12.2026). NOT APPLIED. After R106 and R111.
-- 1. The shared goal counts what its label says. "נקודות" = the approved points (a branch that earned 4,870 of 5,000 saw 253);
--    "פרקי תהילים" = chapters: a whole book is 150, "3 פרקים" is 3, and a good deed is not a chapter (576 were read, 463 were shown).
--    Any other label keeps the rule of R106.
-- 2. The owner sees who is on the team: the verified email next to the role (the owner is the one who invited it).
-- 3. A team invite is open for a week, not for two days.
BEGIN;
DO $m$
DECLARE s text; w record;
BEGIN
 FOR w IN SELECT * FROM (VALUES ('gm_r106_measure','964cb20b608881e52c1c1899fc1713ac'),('gm_s42_team','8a0db959ac40038603067f09c7d53038')) v(fn,h) LOOP
  IF (SELECT md5(regexp_replace(regexp_replace(prosrc,'--[^\n]*','','g'),'\s+','','g')) FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname=w.fn) IS DISTINCT FROM w.h THEN
   RAISE EXCEPTION 'R112_VERSION_DRIFT: %',w.fn USING errcode='55000'; END IF;
 END LOOP;
 IF to_regprocedure('public.gm_r112_chapters(text)') IS NOT NULL THEN RAISE EXCEPTION 'R112_VERSION_DRIFT: already applied' USING errcode='55000'; END IF;
 s:=pg_get_functiondef('public.gm_s42_team(uuid,text,uuid,jsonb)'::regprocedure);
 IF position('coalesce(jsonb_agg(to_jsonb(s) ORDER BY s.created_at),''[]'') FROM public.gm_campaign_staff s' IN s)=0 THEN RAISE EXCEPTION 'R112_VERSION_DRIFT: team list' USING errcode='55000'; END IF;
 EXECUTE replace(s,'coalesce(jsonb_agg(to_jsonb(s) ORDER BY s.created_at),''[]'') FROM public.gm_campaign_staff s',
  'coalesce(jsonb_agg(to_jsonb(s)||jsonb_build_object(''email'',public.gm_s42_verified_email(s.user_id)) ORDER BY s.created_at),''[]'') FROM public.gm_campaign_staff s');
END $m$;
ALTER TABLE public.gm_staff_invites ALTER COLUMN expires_at SET DEFAULT now()+interval '7 days';

-- how many chapters one report of this task is
CREATE FUNCTION public.gm_r112_chapters(p_title text) RETURNS integer LANGUAGE sql IMMUTABLE SET search_path TO '' AS $f$
 SELECT CASE WHEN p_title ~ 'ספר תהילים|ספר תהלים|תהילים שלם' THEN 150
  WHEN p_title ~ '(^|\D)[1-9]\d?\s*פרק' THEN (substring(p_title from '([1-9]\d?)\s*פרק'))::integer
  WHEN p_title ~ 'שני פרק' THEN 2 WHEN p_title ~ 'שלושה פרק' THEN 3 WHEN p_title ~ 'ארבעה פרק' THEN 4 WHEN p_title ~ 'חמישה פרק' THEN 5 WHEN p_title ~ 'עשרה פרק' THEN 10
  ELSE 1 END
$f$;
CREATE OR REPLACE FUNCTION public.gm_r106_measure(p_campaign uuid, p_run uuid, p_label text, p_group uuid) RETURNS numeric
 LANGUAGE sql STABLE SET search_path TO '' AS $f$
 SELECT CASE WHEN p_run IS NULL OR coalesce(btrim(p_label),'')='' THEN 0
  WHEN btrim(p_label) ~ '^נקודות?( |$)' THEN
   coalesce((SELECT sum(l.amount) FROM public.gm_effective_score_ledger l WHERE l.campaign_id=p_campaign AND l.run_id=p_run AND (p_group IS NULL OR l.group_id=p_group)),0)
  WHEN btrim(p_label) IN ('פרקים','פרקי תהילים','פרקי תהלים') AND EXISTS(SELECT 1 FROM public.missions m WHERE m.campaign_id=p_campaign AND m.task_kind='tehillim'
    AND (m.is_active OR EXISTS(SELECT 1 FROM public.submissions s WHERE s.campaign_id=m.campaign_id AND s.mission_id=m.id))) THEN
   coalesce((SELECT sum(il.amount*public.gm_r112_chapters(m.title)) FROM public.impact_ledger il JOIN public.submissions s ON s.id=il.submission_id
     JOIN public.missions m ON m.id=s.mission_id AND m.campaign_id=s.campaign_id
     WHERE il.run_id=p_run AND m.task_kind='tehillim' AND (p_group IS NULL OR il.group_id=p_group)),0)
  WHEN EXISTS(SELECT 1 FROM public.missions m WHERE m.campaign_id=p_campaign AND m.impact_unit=btrim(p_label)
    AND (m.is_active OR EXISTS(SELECT 1 FROM public.submissions s WHERE s.campaign_id=m.campaign_id AND s.mission_id=m.id)))
  THEN coalesce((SELECT sum(il.amount) FROM public.impact_ledger il WHERE il.run_id=p_run AND il.unit=btrim(p_label) AND (p_group IS NULL OR il.group_id=p_group)),0)
  ELSE (SELECT count(*) FROM public.score_ledger l WHERE l.run_id=p_run AND (p_group IS NULL OR l.group_id=p_group))::numeric END
$f$;
REVOKE ALL ON FUNCTION public.gm_r112_chapters(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_r112_chapters(text) TO service_role;
COMMIT;
