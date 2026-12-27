-- R115 CANDIDATE (audit 27.12.2026). NOT APPLIED. The daily wheel's "last spins" list sent every participant the full name of
-- the last four spinners, whatever the campaign's name privacy says, and also the name of a removed participant. Now it follows
-- name_privacy like the public board (full / first letter / no name) and leaves removed profiles out.
-- One function, same signature and grants. Guard = md5 without comments and whitespace, as R105-R108. No table changes.
BEGIN;
DO $g$ BEGIN
 IF (SELECT md5(regexp_replace(regexp_replace(prosrc,'--[^\n]*','','g'),'\s+','','g')) FROM pg_proc WHERE oid=to_regprocedure('public.gm_r74_state(uuid,uuid,uuid,text)')) IS DISTINCT FROM '12cc80be3d80889233e20f11a2d09f2c' THEN
  RAISE EXCEPTION 'R115_VERSION_DRIFT: public.gm_r74_state' USING errcode='55000'; END IF;
END $g$;
CREATE OR REPLACE FUNCTION public.gm_r74_state(p_campaign uuid, p_run uuid, p_profile uuid, p_credential_hash text) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path='' AS $f$
DECLARE c public.campaigns%ROWTYPE; w public.gm_r74_wheel%ROWTYPE; d date; mine public.gm_r74_spins%ROWTYPE; recent jsonb;
BEGIN
 c:=public.gm_r74_participant(p_campaign,p_run,p_profile,p_credential_hash);
 SELECT * INTO w FROM public.gm_r74_wheel WHERE campaign_id=p_campaign;
 IF NOT FOUND OR NOT w.enabled OR c.status NOT IN ('FREE_ACTIVE','LIVE') THEN RETURN jsonb_build_object('enabled',false); END IF;
 d:=public.gm_r74_today(c.timezone);
 SELECT * INTO mine FROM public.gm_r74_spins WHERE campaign_id=p_campaign AND profile_id=p_profile AND day=d;
 SELECT coalesce(jsonb_agg(jsonb_build_object('name',CASE c.name_privacy WHEN 'full' THEN s.alias WHEN 'initials' THEN left(s.alias,1)||'.' ELSE 'משתתף/ת' END,'label',s.label) ORDER BY s.created_at DESC),'[]') INTO recent
  FROM (SELECT sp.label,sp.created_at,pp.alias FROM public.gm_r74_spins sp JOIN public.participant_profiles pp ON pp.id=sp.profile_id AND pp.archived_at IS NULL
        WHERE sp.campaign_id=p_campaign AND sp.day=d ORDER BY sp.created_at DESC LIMIT 4) s;
 RETURN jsonb_build_object('enabled',true,'slices',w.slices,'recent',recent,
  'mine',CASE WHEN mine.profile_id IS NOT NULL THEN jsonb_build_object('slice',mine.slice,'label',mine.label,'points',mine.points) END);
END $f$;
COMMIT;
