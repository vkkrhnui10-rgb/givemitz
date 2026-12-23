-- R102 CANDIDATE. Disposable PG first, then staging after the owner's "כן".
-- An organiser deletes their own account. auth.users is referenced (RESTRICT) by ledgers and audit rows that must stay whole, so the
-- account is emptied and then closed (Supabase soft delete), never cut out of the ledgers:
--   request -> 14 days in which it can be cancelled -> gm_r102_account_step (housekeeping, service role) empties it in small bites:
--   campaigns are cancelled (their public page comes down), every participant goes through gm_r63_erase, texts/pictures/staff/drafts go.
-- What stays: numbers in the ledgers, payment orders (bookkeeping) and audit rows, all without a name.
-- Refused while a campaign is running (its participants come first) and for a platform operator.
BEGIN;
DO $g$ BEGIN
 IF to_regprocedure('public.gm_r63_erase(uuid,uuid,uuid)') IS NULL OR to_regprocedure('public.gm_cancel_public_campaign(uuid,uuid)') IS NULL OR to_regclass('public.gm_r2_public_media') IS NULL OR to_regclass('public.gm_r72_quizzes') IS NULL THEN
  RAISE EXCEPTION 'R102_VERSION_DRIFT: missing base' USING errcode='55000'; END IF;
 IF to_regclass('public.gm_r102_account_deletions') IS NOT NULL THEN RAISE EXCEPTION 'R102_VERSION_DRIFT: already applied' USING errcode='55000'; END IF;
END $g$;

CREATE TABLE public.gm_r102_account_deletions(
 user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
 state text NOT NULL DEFAULT 'PENDING' CHECK(state IN ('PENDING','EMPTIED','DONE')),
 requested_at timestamptz NOT NULL DEFAULT clock_timestamp(), due_at timestamptz NOT NULL,
 leased_until timestamptz, emptied_at timestamptz, done_at timestamptz);
CREATE INDEX gm_r102_account_due ON public.gm_r102_account_deletions(due_at) WHERE state<>'DONE';
-- public pictures (R2) waiting to be deleted by the housekeeping function
CREATE TABLE public.gm_r102_media_purge(object_key text PRIMARY KEY CHECK(object_key ~ '^campaigns/[0-9a-f-]{36}/(logo|cover)-[0-9a-f-]{36}\.(jpg|png|webp)$'),
 queued_at timestamptz NOT NULL DEFAULT clock_timestamp(), attempts integer NOT NULL DEFAULT 0, next_at timestamptz NOT NULL DEFAULT clock_timestamp());
ALTER TABLE public.gm_r102_account_deletions ENABLE ROW LEVEL SECURITY; ALTER TABLE public.gm_r102_media_purge ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.gm_r102_account_deletions, public.gm_r102_media_purge FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.gm_r102_blocker(p_user uuid) RETURNS text LANGUAGE sql STABLE SET search_path='' AS $f$
 SELECT CASE
  WHEN EXISTS(SELECT 1 FROM public.gm_platform_operators WHERE user_id=p_user AND active) THEN 'OPERATOR'
  WHEN EXISTS(SELECT 1 FROM public.organizations o JOIN public.campaigns c ON c.organization_id=o.id JOIN public.campaign_runs r ON r.campaign_id=c.id
   WHERE o.owner_id=p_user AND c.status IN ('LIVE','FREE_ACTIVE','TRIAL') AND r.status='ACTIVE' AND r.ends_at>clock_timestamp()) THEN 'RUNNING_CAMPAIGN' END $f$;

-- p_action: status | request | cancel
CREATE FUNCTION public.gm_r102_account(p_actor uuid, p_action text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $f$
DECLARE d public.gm_r102_account_deletions%ROWTYPE; v_block text; v_org uuid;
BEGIN
 IF p_actor IS NULL OR NOT EXISTS(SELECT 1 FROM auth.users WHERE id=p_actor) THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 IF p_action IS NULL OR p_action NOT IN ('status','request','cancel') THEN RAISE EXCEPTION 'Invalid request' USING errcode='22023'; END IF;
 SELECT id INTO v_org FROM public.organizations WHERE owner_id=p_actor;
 v_block:=public.gm_r102_blocker(p_actor);
 IF p_action='request' THEN
  IF v_block IS NOT NULL THEN RAISE EXCEPTION '%',v_block USING errcode='23514'; END IF;
  INSERT INTO public.gm_r102_account_deletions(user_id,due_at) VALUES(p_actor,clock_timestamp()+interval '14 days') ON CONFLICT DO NOTHING; -- asking again does not move the date
  IF FOUND AND v_org IS NOT NULL THEN INSERT INTO public.audit_events(organization_id,actor_id,action,subject_id) VALUES(v_org,p_actor,'account.deletion_requested',p_actor); END IF;
 ELSIF p_action='cancel' THEN
  -- the first bite already erased something: from here on there is nothing to go back to
  DELETE FROM public.gm_r102_account_deletions WHERE user_id=p_actor AND state='PENDING' AND leased_until IS NULL;
  IF FOUND AND v_org IS NOT NULL THEN INSERT INTO public.audit_events(organization_id,actor_id,action,subject_id) VALUES(v_org,p_actor,'account.deletion_cancelled',p_actor); END IF;
 END IF;
 SELECT * INTO d FROM public.gm_r102_account_deletions WHERE user_id=p_actor;
 RETURN jsonb_build_object('pending',d.user_id IS NOT NULL,'due_at',d.due_at,'cancellable',d.user_id IS NOT NULL AND d.state='PENDING' AND d.leased_until IS NULL,'blocker',v_block,
  'campaigns',(SELECT count(*) FROM public.campaigns WHERE organization_id=v_org),
  'participants',(SELECT count(*) FROM public.participant_profiles p JOIN public.campaigns c ON c.id=p.campaign_id WHERE c.organization_id=v_org AND p.archived_at IS NULL));
END $f$;

-- One bite: at most p_limit participants of one due account. {idle} nothing to do | {more} call again | {emptied:user} now close it in Auth, then _done.
CREATE FUNCTION public.gm_r102_account_step(p_limit integer DEFAULT 100) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $f$
DECLARE d public.gm_r102_account_deletions%ROWTYPE; r record; n integer:=0; v_orgs uuid[]; v_camps uuid[];
BEGIN
 IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 500 THEN RAISE EXCEPTION 'Invalid limit' USING errcode='22023'; END IF;
 SELECT * INTO d FROM public.gm_r102_account_deletions WHERE state<>'DONE' AND due_at<=clock_timestamp() AND (leased_until IS NULL OR leased_until<clock_timestamp()) ORDER BY due_at LIMIT 1 FOR UPDATE SKIP LOCKED;
 IF NOT FOUND THEN RETURN '{"idle":true}'::jsonb; END IF;
 IF d.state='EMPTIED' THEN
  UPDATE public.gm_r102_account_deletions SET leased_until=clock_timestamp()+interval '10 minutes' WHERE user_id=d.user_id;
  RETURN jsonb_build_object('emptied',d.user_id);
 END IF;
 IF d.leased_until IS NULL AND public.gm_r102_blocker(d.user_id) IS NOT NULL THEN -- a campaign was started after the request: wait for it to end
  UPDATE public.gm_r102_account_deletions SET due_at=clock_timestamp()+interval '1 day' WHERE user_id=d.user_id;
  RETURN '{"more":true}'::jsonb;
 END IF;
 UPDATE public.gm_r102_account_deletions SET leased_until=clock_timestamp() WHERE user_id=d.user_id; -- started: no longer cancellable, free for the next bite
 SELECT coalesce(array_agg(id),'{}') INTO v_orgs FROM public.organizations WHERE owner_id=d.user_id;
 SELECT coalesce(array_agg(id),'{}') INTO v_camps FROM public.campaigns WHERE organization_id=ANY(v_orgs);
 FOR r IN SELECT id FROM public.campaigns WHERE id=ANY(v_camps) AND public_revoked_at IS NULL LOOP PERFORM public.gm_cancel_public_campaign(d.user_id,r.id); END LOOP;
 FOR r IN SELECT id,campaign_id FROM public.participant_profiles WHERE campaign_id=ANY(v_camps) AND alias<>'תלמיד/ה שהוסר/ה' LIMIT p_limit LOOP
  PERFORM public.gm_r63_erase(d.user_id,r.campaign_id,r.id); n:=n+1; END LOOP;
 IF n=p_limit THEN RETURN '{"more":true}'::jsonb; END IF;
 INSERT INTO public.gm_r102_media_purge(object_key) SELECT object_key FROM public.gm_r2_public_media WHERE campaign_id=ANY(v_camps) ON CONFLICT DO NOTHING;
 UPDATE public.campaigns SET name='קמפיין שנמחק',description='',slug='deleted-'||id::text,cover_url=NULL,logo_url=NULL,updated_at=clock_timestamp() WHERE id=ANY(v_camps);
 UPDATE public.organizations SET display_name='חשבון שנמחק' WHERE id=ANY(v_orgs);
 UPDATE public.gm_campaign_story SET rules_text='',announcements='[]',prizes='[]',spotlights='[]' WHERE campaign_id=ANY(v_camps);
 DELETE FROM public.gm_campaign_brand WHERE campaign_id=ANY(v_camps);
 DELETE FROM public.gm_studio_documents WHERE campaign_id=ANY(v_camps) OR author_id=d.user_id;
 DELETE FROM public.gm_staff_invites WHERE campaign_id=ANY(v_camps);
 UPDATE public.gm_campaign_staff SET active=false WHERE (campaign_id=ANY(v_camps) OR user_id=d.user_id) AND active;
 DELETE FROM public.gm_r57_campaign_templates WHERE owner_id=d.user_id;
 DELETE FROM public.gm_r57_campaign_plans WHERE campaign_id=ANY(v_camps);
 DELETE FROM public.gm_r58_drafts WHERE campaign_id=ANY(v_camps);
 DELETE FROM public.gm_r66_mcp_drafts WHERE owner_id=d.user_id OR campaign_id=ANY(v_camps);
 UPDATE public.gm_r72_quizzes SET title='חידון שנמחק',description='',archived_at=coalesce(archived_at,clock_timestamp()),
  questions='[{"id":"x","kind":"truefalse","text":"","options":[{"id":"o1","text":""},{"id":"o2","text":""}],"correct":["o1"],"timeSec":20,"points":"none"}]' WHERE campaign_id=ANY(v_camps);
 UPDATE public.gm_r72_runs SET title='חידון שנמחק',host='{}',public_view=NULL,state=CASE WHEN state IN ('COMPLETED','CANCELLED') THEN state ELSE 'CANCELLED' END WHERE campaign_id=ANY(v_camps);
 UPDATE public.gm_r60_service_requests SET message='נמחק',reply=CASE WHEN reply IS NULL THEN NULL ELSE 'נמחק' END WHERE owner_id=d.user_id;
 UPDATE public.gm_r102_account_deletions SET state='EMPTIED',emptied_at=clock_timestamp(),leased_until=clock_timestamp()+interval '10 minutes' WHERE user_id=d.user_id;
 RETURN jsonb_build_object('emptied',d.user_id);
END $f$;

CREATE FUNCTION public.gm_r102_account_done(p_user uuid) RETURNS boolean LANGUAGE sql SET search_path='' AS $f$
 WITH u AS (UPDATE public.gm_r102_account_deletions SET state='DONE',done_at=clock_timestamp(),leased_until=NULL WHERE user_id=p_user AND state='EMPTIED' RETURNING 1) SELECT EXISTS(SELECT 1 FROM u) $f$;

-- pictures: claim (a failed one comes back later and later), then done
CREATE FUNCTION public.gm_r102_media_claim(p_limit integer DEFAULT 25) RETURNS text[] LANGUAGE sql SET search_path='' AS $f$
 WITH u AS (UPDATE public.gm_r102_media_purge SET attempts=attempts+1,next_at=clock_timestamp()+make_interval(mins=>10*least(attempts+1,144)) WHERE object_key IN
  (SELECT object_key FROM public.gm_r102_media_purge WHERE next_at<=clock_timestamp() ORDER BY next_at LIMIT least(greatest(coalesce(p_limit,25),1),50) FOR UPDATE SKIP LOCKED) RETURNING object_key)
 SELECT coalesce(array_agg(object_key),'{}') FROM u $f$;
CREATE FUNCTION public.gm_r102_media_done(p_key text) RETURNS boolean LANGUAGE sql SET search_path='' AS $f$
 WITH u AS (DELETE FROM public.gm_r102_media_purge WHERE object_key=p_key RETURNING 1) SELECT EXISTS(SELECT 1 FROM u) $f$;

REVOKE ALL ON FUNCTION public.gm_r102_blocker(uuid),public.gm_r102_account(uuid,text),public.gm_r102_account_step(integer),public.gm_r102_account_done(uuid),public.gm_r102_media_claim(integer),public.gm_r102_media_done(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_r102_account(uuid,text),public.gm_r102_account_step(integer),public.gm_r102_account_done(uuid),public.gm_r102_media_claim(integer),public.gm_r102_media_done(text) TO service_role;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.gm_r102_account_deletions,public.gm_r102_media_purge TO service_role;
COMMIT;
