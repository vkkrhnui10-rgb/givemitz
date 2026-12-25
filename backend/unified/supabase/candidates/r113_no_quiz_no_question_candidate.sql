-- R113 CANDIDATE (cost, 25.12.2026). NOT APPLIED. After R106. The snapshot-publisher of the same release passes the new field on; an
-- older one drops it, and an older app ignores it.
-- Every visit to a campaign page asked the server "is there a live quiz?", also where nobody ever made one. It was the only server
-- call of a visitor who came back. The public file now says whether the campaign has a quiz at all: "no" means the page does not ask.
-- The first quiz of a campaign makes its public file due at once, so the card shows on the next publish.
BEGIN;
DO $m$
DECLARE s text; a constant text:=$q$'levels',c.levels,'personal_goal_enabled'$q$;
BEGIN
 IF (SELECT md5(regexp_replace(regexp_replace(prosrc,'--[^\n]*','','g'),'\s+','','g')) FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname='gm_public_snapshot_payload_v2') IS DISTINCT FROM '46abc6499a38dbd75059eb02a75a53bc' THEN
  RAISE EXCEPTION 'R113_VERSION_DRIFT: gm_public_snapshot_payload_v2' USING errcode='55000'; END IF;
 s:=pg_get_functiondef('public.gm_public_snapshot_payload_v2(uuid)'::regprocedure);
 IF (length(s)-length(replace(s,a,'')))<>length(a) THEN RAISE EXCEPTION 'R113_VERSION_DRIFT: anchor' USING errcode='55000'; END IF;
 EXECUTE replace(s,a,$q$'has_quiz',EXISTS(SELECT 1 FROM public.gm_r72_quizzes z WHERE z.campaign_id=c.id AND z.archived_at IS NULL),$q$||a);
END $m$;
CREATE FUNCTION public.gm_r113_first_quiz() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $f$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.gm_r72_quizzes z WHERE z.campaign_id=NEW.campaign_id AND z.archived_at IS NULL AND z.id<>NEW.id) THEN
  UPDATE public.gm_public_snapshot_jobs SET next_due_at=clock_timestamp(),updated_at=clock_timestamp() WHERE campaign_id=NEW.campaign_id;
 END IF;
 RETURN NULL;
END $f$;
REVOKE ALL ON FUNCTION public.gm_r113_first_quiz() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER gm_r113_first_quiz AFTER INSERT ON public.gm_r72_quizzes FOR EACH ROW EXECUTE FUNCTION public.gm_r113_first_quiz();
COMMIT;
