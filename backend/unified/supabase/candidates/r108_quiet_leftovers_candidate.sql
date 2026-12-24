-- R108 CANDIDATE (walk on the real local server, 23.12.2026). NOT APPLIED. Two small truths:
--  1  a live quiz that was left open and forgotten was announced as "live now" on the campaign page for ever. It is live while
--     something happened in it during the last three hours.
--  2  the daily challenge could fall on a bonus task that only a surprise box opens: then nobody saw a challenge that day.
-- Guard = md5 without comments and whitespace, as R105-R107. No table changes.
BEGIN;
DO $g$ DECLARE x record; BEGIN
 FOR x IN SELECT * FROM (VALUES ('public.gm_r72_teasers(uuid)','51421fb74f19d3d9b89f510128a06f96'),('public.gm_r54_challenge_mission(uuid,date)','8bb145bf308d64491eaa9b5a88003987')) v(f,h) LOOP
  IF (SELECT md5(regexp_replace(regexp_replace(prosrc,'--[^\n]*','','g'),'\s+','','g')) FROM pg_proc WHERE oid=to_regprocedure(x.f)) IS DISTINCT FROM x.h THEN
   RAISE EXCEPTION 'R108_VERSION_DRIFT: %',x.f USING errcode='55000'; END IF;
 END LOOP;
END $g$;
CREATE OR REPLACE FUNCTION public.gm_r72_teasers(p_campaign uuid) RETURNS jsonb
LANGUAGE sql STABLE SET search_path='' AS $f$
 WITH open AS (SELECT r.* FROM public.gm_r72_runs r WHERE r.campaign_id=p_campaign AND NOT r.practice AND r.state NOT IN ('COMPLETED','CANCELLED') AND r.state_at>now()-interval '3 hours')
 SELECT coalesce(jsonb_agg(x),'[]'::jsonb) FROM (
  SELECT jsonb_build_object('quiz_id',z.id,'title',z.title,'cover_emoji',z.cover_emoji,'scheduled_at',z.scheduled_at,
   'live',(SELECT jsonb_build_object('code',r.code,'state',r.state,'players',(SELECT count(*) FROM public.gm_r72_players p WHERE p.run_id=r.id AND NOT p.removed))
     FROM open r WHERE r.quiz_id=z.id ORDER BY r.created_at DESC LIMIT 1)) x
  FROM public.gm_r72_quizzes z WHERE z.campaign_id=p_campaign AND z.archived_at IS NULL
   AND (z.scheduled_at>now()-interval '1 hour' OR EXISTS(SELECT 1 FROM open r WHERE r.quiz_id=z.id))
  ORDER BY z.scheduled_at NULLS LAST LIMIT 5) y $f$;
CREATE OR REPLACE FUNCTION public.gm_r54_challenge_mission(p_campaign uuid, p_day date) RETURNS uuid
LANGUAGE sql STABLE SET search_path='' AS $f$
 WITH sp AS (SELECT m.id, row_number() OVER (ORDER BY m.created_at,m.id)-1 AS rn, count(*) OVER () AS n
             FROM public.missions m WHERE m.campaign_id=p_campaign AND m.is_special AND m.is_active
              AND NOT EXISTS(SELECT 1 FROM public.gm_r56_hidden_missions h WHERE h.mission_id=m.id))
 SELECT sp.id FROM sp WHERE sp.rn=mod(p_day-DATE '2000-01-01', sp.n::integer)
$f$;
COMMIT;
