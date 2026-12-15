-- R73 candidate: "מבצע תהילים" (shared Tehillim reading). NOT APPLIED. Disposable PG first, then staging only after Hillel's "כן".
-- 2026-12-15, Claude. Needs only the core (campaigns, runs, profiles, credentials, audit_events). No new service, no cron.
--
-- How it works (one engine, the database decides):
--  * A campaign reads "books" of 150 chapters. Each book is a ROUND: 150 rows, one per chapter (free / claimed / pending / read).
--  * "Give me a chapter": the server picks a FREE chapter with FOR UPDATE SKIP LOCKED, so a thousand people pressing at once
--    never get the same chapter. A claim not finished within 30 minutes goes back to free (lazily, on the next claim).
--  * "I read it in a book": the chapters are held as PENDING (nobody else gets them) until the owner approves or rejects.
--  * When the last chapter of a round is read, the round is closed and the next one opens IN THE SAME TRANSACTION
--    (books_done + 1). Completion is serialized by locking the campaign's settings row, so no book is ever counted twice.
--  * Public counters are one primary-key row (cheap to read, safe to cache at the edge for ~15 s).
--  * No points here: reading is counted, not scored. A campaign that wants points keeps its normal "פרק תהילים" task.
BEGIN;
DO $guard$ BEGIN
 IF to_regclass('public.campaigns') IS NULL OR to_regclass('public.participant_profiles') IS NULL OR to_regclass('public.profile_credentials') IS NULL
  OR to_regclass('public.participations') IS NULL OR to_regclass('public.audit_events') IS NULL OR to_regclass('public.gm_campaign_staff') IS NULL THEN
  RAISE EXCEPTION 'R73_VERSION_DRIFT: core tables missing' USING errcode='55000'; END IF;
 IF to_regclass('public.gm_r73_tehillim') IS NOT NULL THEN RAISE EXCEPTION 'R73_VERSION_DRIFT: already applied' USING errcode='55000'; END IF;
END $guard$;

CREATE TABLE public.gm_r73_tehillim(
 campaign_id uuid PRIMARY KEY REFERENCES public.campaigns(id) ON DELETE CASCADE,
 enabled boolean NOT NULL DEFAULT false,
 mode text NOT NULL DEFAULT 'both' CHECK(mode IN ('site','book','both')),
 round integer NOT NULL DEFAULT 1 CHECK(round BETWEEN 1 AND 100000),
 books_done integer NOT NULL DEFAULT 0 CHECK(books_done>=0),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.gm_r73_chapters(
 campaign_id uuid NOT NULL REFERENCES public.gm_r73_tehillim(campaign_id) ON DELETE CASCADE,
 round integer NOT NULL,
 chapter smallint NOT NULL CHECK(chapter BETWEEN 1 AND 150),
 status text NOT NULL DEFAULT 'free' CHECK(status IN ('free','claimed','pending','read')),
 holder uuid REFERENCES public.participant_profiles(id) ON DELETE SET NULL,
 held_at timestamptz,
 read_at timestamptz,
 PRIMARY KEY(campaign_id,round,chapter)
);
-- the "who holds what" lookups and the stale-claim sweep touch only a few rows
CREATE INDEX gm_r73_chapters_holder ON public.gm_r73_chapters(campaign_id,round,holder) WHERE status IN ('claimed','pending');
CREATE INDEX gm_r73_chapters_stale ON public.gm_r73_chapters(campaign_id,round,held_at) WHERE status='claimed';
CREATE TABLE public.gm_r73_book_requests(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 campaign_id uuid NOT NULL REFERENCES public.gm_r73_tehillim(campaign_id) ON DELETE CASCADE,
 run_id uuid NOT NULL,
 profile_id uuid NOT NULL REFERENCES public.participant_profiles(id) ON DELETE CASCADE,
 round integer NOT NULL,
 chapters smallint[] NOT NULL CHECK(cardinality(chapters) BETWEEN 1 AND 150),
 status text NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','APPROVED','REJECTED','EXPIRED')),
 decided_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
 decided_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(run_id,campaign_id) REFERENCES public.campaign_runs(id,campaign_id) ON DELETE CASCADE
);
CREATE INDEX gm_r73_requests_pending ON public.gm_r73_book_requests(campaign_id,created_at) WHERE status='PENDING';
CREATE INDEX gm_r73_requests_profile ON public.gm_r73_book_requests(profile_id) WHERE status='PENDING';
ALTER TABLE public.gm_r73_tehillim ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gm_r73_chapters ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gm_r73_book_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.gm_r73_tehillim, public.gm_r73_chapters, public.gm_r73_book_requests FROM PUBLIC,anon,authenticated;

-- ---------------------------------------------------------------- access
-- owner, or an active staff member of this campaign (anyone may look; deciding needs owner/manager/guide, checked in decide)
CREATE FUNCTION public.gm_r73_staff(p_user uuid, p_campaign uuid) RETURNS public.campaigns
LANGUAGE plpgsql STABLE SET search_path='' AS $f$
DECLARE c public.campaigns%ROWTYPE;
BEGIN
 IF p_user IS NULL OR p_campaign IS NULL THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 SELECT ca.* INTO c FROM public.campaigns ca JOIN public.organizations o ON o.id=ca.organization_id WHERE ca.id=p_campaign AND o.owner_id=p_user;
 IF FOUND THEN RETURN c; END IF;
 SELECT ca.* INTO c FROM public.campaigns ca JOIN public.gm_campaign_staff s ON s.campaign_id=ca.id WHERE ca.id=p_campaign AND s.user_id=p_user AND s.active;
 IF FOUND THEN RETURN c; END IF;
 RAISE EXCEPTION 'Forbidden' USING errcode='42501';
END $f$;

-- a participant: a live credential of this campaign's profile, in the run it joined
CREATE FUNCTION public.gm_r73_participant(p_campaign uuid, p_run uuid, p_profile uuid, p_credential_hash text) RETURNS public.campaigns
LANGUAGE plpgsql STABLE SET search_path='' AS $f$
DECLARE c public.campaigns%ROWTYPE;
BEGIN
 IF p_campaign IS NULL OR p_run IS NULL OR p_profile IS NULL OR p_credential_hash IS NULL OR p_credential_hash !~ '^[a-f0-9]{64}$' THEN
  RAISE EXCEPTION 'Invalid request' USING errcode='22023'; END IF;
 SELECT ca.* INTO c FROM public.profile_credentials pc
  JOIN public.participant_profiles pp ON pp.id=pc.profile_id AND pp.archived_at IS NULL AND pp.campaign_id=p_campaign
  JOIN public.campaign_runs r ON r.campaign_id=pp.campaign_id AND r.id=p_run
  JOIN public.participations pa ON pa.run_id=r.id AND pa.profile_id=pp.id
  JOIN public.campaigns ca ON ca.id=pp.campaign_id
  WHERE pc.profile_id=p_profile AND pc.token_hash=p_credential_hash AND pc.revoked_at IS NULL AND pc.expires_at>now() LIMIT 1;
 IF NOT FOUND THEN RAISE EXCEPTION 'Unauthorized profile' USING errcode='42501'; END IF;
 RETURN c;
END $f$;

-- ---------------------------------------------------------------- counters (one place)
CREATE FUNCTION public.gm_r73_counts(p_campaign uuid) RETURNS jsonb
LANGUAGE sql STABLE SET search_path='' AS $f$
 SELECT jsonb_build_object('enabled',t.enabled,'mode',t.mode,'round',t.round,'books_done',t.books_done,
  'read',count(*) FILTER (WHERE ch.status='read'),'reading',count(*) FILTER (WHERE ch.status IN ('claimed','pending')),
  'free',count(*) FILTER (WHERE ch.status='free'))
 FROM public.gm_r73_tehillim t LEFT JOIN public.gm_r73_chapters ch ON ch.campaign_id=t.campaign_id AND ch.round=t.round
 WHERE t.campaign_id=p_campaign GROUP BY t.campaign_id
$f$;

-- public view of a campaign page (no names): safe to cache for a few seconds
CREATE FUNCTION public.gm_r73_public(p_campaign uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path='' AS $f$
DECLARE j jsonb;
BEGIN
 j:=public.gm_r73_counts(p_campaign);
 IF j IS NULL OR NOT (j->>'enabled')::boolean THEN RETURN jsonb_build_object('enabled',false); END IF;
 RETURN j;
END $f$;

-- opens a round: 150 free chapters
CREATE FUNCTION public.gm_r73_open_round(p_campaign uuid, p_round integer) RETURNS void
LANGUAGE sql SET search_path='' AS $f$
 INSERT INTO public.gm_r73_chapters(campaign_id,round,chapter) SELECT p_campaign,p_round,g FROM generate_series(1,150) g ON CONFLICT DO NOTHING
$f$;

-- ---------------------------------------------------------------- owner
CREATE FUNCTION public.gm_r73_get(p_user uuid, p_campaign uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path='' AS $f$
DECLARE c public.campaigns%ROWTYPE; j jsonb; pend jsonb;
BEGIN
 c:=public.gm_r73_staff(p_user,p_campaign);
 j:=public.gm_r73_counts(p_campaign);
 IF j IS NULL THEN RETURN jsonb_build_object('configured',false); END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',q.id,'name',pp.alias,'chapters',q.chapters,'at',q.created_at) ORDER BY q.created_at),'[]') INTO pend
  FROM (SELECT * FROM public.gm_r73_book_requests WHERE campaign_id=p_campaign AND status='PENDING' ORDER BY created_at LIMIT 50) q
  JOIN public.participant_profiles pp ON pp.id=q.profile_id;
 RETURN j||jsonb_build_object('configured',true,'pending',pend);
END $f$;

CREATE FUNCTION public.gm_r73_save(p_user uuid, p_campaign uuid, p_input jsonb) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $f$
DECLARE c public.campaigns%ROWTYPE; t public.gm_r73_tehillim%ROWTYPE;
BEGIN
 c:=public.gm_r73_staff(p_user,p_campaign);
 IF NOT EXISTS(SELECT 1 FROM public.campaigns ca JOIN public.organizations o ON o.id=ca.organization_id WHERE ca.id=p_campaign AND o.owner_id=p_user)
  AND NOT EXISTS(SELECT 1 FROM public.gm_campaign_staff s WHERE s.campaign_id=p_campaign AND s.user_id=p_user AND s.active AND s.role='manager') THEN
  RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;  -- settings: owner or manager only (reviewers only approve)
 IF jsonb_typeof(p_input) IS DISTINCT FROM 'object' OR jsonb_typeof(p_input->'enabled')<>'boolean' OR coalesce(p_input->>'mode','') NOT IN ('site','book','both') THEN
  RAISE EXCEPTION 'Invalid tehillim' USING errcode='22023'; END IF;
 INSERT INTO public.gm_r73_tehillim(campaign_id,enabled,mode) VALUES(p_campaign,(p_input->>'enabled')::boolean,p_input->>'mode')
  ON CONFLICT(campaign_id) DO UPDATE SET enabled=EXCLUDED.enabled,mode=EXCLUDED.mode,updated_at=now()
  RETURNING * INTO t;
 PERFORM public.gm_r73_open_round(p_campaign,t.round);
 INSERT INTO public.audit_events(organization_id,campaign_id,actor_id,action,subject_id,metadata)
  VALUES(c.organization_id,c.id,p_user,'tehillim.saved',c.id,jsonb_build_object('enabled',t.enabled,'mode',t.mode));
 RETURN public.gm_r73_get(p_user,p_campaign);
END $f$;

-- close the current round if every chapter is read; must be called with the settings row locked
CREATE FUNCTION public.gm_r73_maybe_finish(p_campaign uuid) RETURNS boolean
LANGUAGE plpgsql SET search_path='' AS $f$
DECLARE t public.gm_r73_tehillim%ROWTYPE;
BEGIN
 SELECT * INTO t FROM public.gm_r73_tehillim WHERE campaign_id=p_campaign;
 IF EXISTS(SELECT 1 FROM public.gm_r73_chapters WHERE campaign_id=p_campaign AND round=t.round AND status<>'read') THEN RETURN false; END IF;
 UPDATE public.gm_r73_tehillim SET round=round+1,books_done=books_done+1,updated_at=now() WHERE campaign_id=p_campaign;
 PERFORM public.gm_r73_open_round(p_campaign,t.round+1);
 RETURN true;
END $f$;

CREATE FUNCTION public.gm_r73_decide(p_user uuid, p_campaign uuid, p_request uuid, p_approve boolean) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $f$
DECLARE c public.campaigns%ROWTYPE; q public.gm_r73_book_requests%ROWTYPE; v_book boolean:=false;
BEGIN
 c:=public.gm_r73_staff(p_user,p_campaign);
 -- approving needs the owner, a manager or a guide; a viewer may look but not decide
 IF NOT EXISTS(SELECT 1 FROM public.organizations o WHERE o.id=c.organization_id AND o.owner_id=p_user)
  AND NOT EXISTS(SELECT 1 FROM public.gm_campaign_staff s WHERE s.campaign_id=p_campaign AND s.user_id=p_user AND s.active AND s.role IN ('manager','guide')) THEN
  RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 IF p_approve IS NULL THEN RAISE EXCEPTION 'Invalid request' USING errcode='22023'; END IF;
 PERFORM 1 FROM public.gm_r73_tehillim WHERE campaign_id=p_campaign FOR UPDATE;   -- serializes with completion
 SELECT * INTO q FROM public.gm_r73_book_requests WHERE id=p_request AND campaign_id=p_campaign FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Not found' USING errcode='P0002'; END IF;
 IF q.status<>'PENDING' THEN RETURN public.gm_r73_get(p_user,p_campaign); END IF;   -- a second tap: already decided
 UPDATE public.gm_r73_chapters SET status=CASE WHEN p_approve THEN 'read' ELSE 'free' END,
   read_at=CASE WHEN p_approve THEN now() END, holder=CASE WHEN p_approve THEN holder END, held_at=CASE WHEN p_approve THEN held_at END
  WHERE campaign_id=p_campaign AND round=q.round AND chapter=ANY(q.chapters) AND status='pending' AND holder=q.profile_id;
 UPDATE public.gm_r73_book_requests SET status=CASE WHEN p_approve THEN 'APPROVED' ELSE 'REJECTED' END,decided_by=p_user,decided_at=now() WHERE id=q.id;
 IF p_approve THEN v_book:=public.gm_r73_maybe_finish(p_campaign); END IF;
 INSERT INTO public.audit_events(organization_id,campaign_id,actor_id,action,subject_id,metadata)
  VALUES(c.organization_id,c.id,p_user,CASE WHEN p_approve THEN 'tehillim.book_approved' ELSE 'tehillim.book_rejected' END,q.id,
   jsonb_build_object('chapters',cardinality(q.chapters),'book_completed',v_book));
 RETURN public.gm_r73_get(p_user,p_campaign);
END $f$;

-- ---------------------------------------------------------------- participant
-- give me a chapter (the one I already hold, or a free one nobody else holds)
CREATE FUNCTION public.gm_r73_claim(p_campaign uuid, p_run uuid, p_profile uuid, p_credential_hash text) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $f$
DECLARE c public.campaigns%ROWTYPE; t public.gm_r73_tehillim%ROWTYPE; v_ch smallint;
BEGIN
 c:=public.gm_r73_participant(p_campaign,p_run,p_profile,p_credential_hash);
 SELECT * INTO t FROM public.gm_r73_tehillim WHERE campaign_id=p_campaign;
 IF NOT FOUND OR NOT t.enabled OR t.mode='book' OR c.status NOT IN ('FREE_ACTIVE','LIVE') THEN RETURN jsonb_build_object('state','off'); END IF;
 SELECT chapter INTO v_ch FROM public.gm_r73_chapters WHERE campaign_id=p_campaign AND round=t.round AND status='claimed' AND holder=p_profile LIMIT 1;
 IF FOUND THEN
  UPDATE public.gm_r73_chapters SET held_at=now() WHERE campaign_id=p_campaign AND round=t.round AND chapter=v_ch;
  RETURN jsonb_build_object('state','claimed','chapter',v_ch,'round',t.round);
 END IF;
 -- a claim left for 30 minutes goes back to the pool (at most 20 per call, so one call is always short)
 UPDATE public.gm_r73_chapters SET status='free',holder=NULL,held_at=NULL
  WHERE (campaign_id,round,chapter) IN (SELECT campaign_id,round,chapter FROM public.gm_r73_chapters
   WHERE campaign_id=p_campaign AND round=t.round AND status='claimed' AND held_at<now()-interval '30 minutes' LIMIT 20 FOR UPDATE SKIP LOCKED);
 SELECT chapter INTO v_ch FROM public.gm_r73_chapters WHERE campaign_id=p_campaign AND round=t.round AND status='free'
  ORDER BY random() LIMIT 1 FOR UPDATE SKIP LOCKED;
 IF NOT FOUND THEN RETURN jsonb_build_object('state','all_taken','round',t.round); END IF;
 UPDATE public.gm_r73_chapters SET status='claimed',holder=p_profile,held_at=now() WHERE campaign_id=p_campaign AND round=t.round AND chapter=v_ch;
 RETURN jsonb_build_object('state','claimed','chapter',v_ch,'round',t.round);
END $f$;

-- "a different chapter": give back the one I hold
CREATE FUNCTION public.gm_r73_release(p_campaign uuid, p_run uuid, p_profile uuid, p_credential_hash text, p_chapter integer) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $f$
DECLARE c public.campaigns%ROWTYPE;
BEGIN
 c:=public.gm_r73_participant(p_campaign,p_run,p_profile,p_credential_hash);
 UPDATE public.gm_r73_chapters ch SET status='free',holder=NULL,held_at=NULL FROM public.gm_r73_tehillim t
  WHERE t.campaign_id=p_campaign AND ch.campaign_id=t.campaign_id AND ch.round=t.round AND ch.chapter=p_chapter AND ch.status='claimed' AND ch.holder=p_profile;
 RETURN public.gm_r73_public(p_campaign);
END $f$;

-- "I read it" (on the site): the chapter I hold becomes read
CREATE FUNCTION public.gm_r73_done(p_campaign uuid, p_run uuid, p_profile uuid, p_credential_hash text, p_chapter integer) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $f$
DECLARE c public.campaigns%ROWTYPE; t public.gm_r73_tehillim%ROWTYPE; v_n integer; v_book boolean:=false;
BEGIN
 c:=public.gm_r73_participant(p_campaign,p_run,p_profile,p_credential_hash);
 SELECT * INTO t FROM public.gm_r73_tehillim WHERE campaign_id=p_campaign FOR UPDATE;   -- one short lock per read: books are counted exactly once
 IF NOT FOUND OR NOT t.enabled OR t.mode='book' THEN RETURN jsonb_build_object('state','off'); END IF;
 UPDATE public.gm_r73_chapters SET status='read',read_at=now() WHERE campaign_id=p_campaign AND round=t.round AND chapter=p_chapter AND status='claimed' AND holder=p_profile;
 GET DIAGNOSTICS v_n=ROW_COUNT;
 IF v_n=0 THEN RETURN public.gm_r73_public(p_campaign)||jsonb_build_object('counted',false); END IF;   -- not mine, or already counted
 v_book:=public.gm_r73_maybe_finish(p_campaign);
 RETURN public.gm_r73_public(p_campaign)||jsonb_build_object('counted',true,'book_completed',v_book);
END $f$;

-- "I read in a book, without a phone": the chapters wait for the owner's approval; nobody else gets them meanwhile
CREATE FUNCTION public.gm_r73_book(p_campaign uuid, p_run uuid, p_profile uuid, p_credential_hash text, p_chapters integer[]) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $f$
DECLARE c public.campaigns%ROWTYPE; t public.gm_r73_tehillim%ROWTYPE; v_n integer; v_id uuid; v_ch smallint[];
BEGIN
 c:=public.gm_r73_participant(p_campaign,p_run,p_profile,p_credential_hash);
 SELECT * INTO t FROM public.gm_r73_tehillim WHERE campaign_id=p_campaign;
 IF NOT FOUND OR NOT t.enabled OR t.mode='site' OR c.status NOT IN ('FREE_ACTIVE','LIVE') THEN RAISE EXCEPTION 'Off' USING errcode='23514'; END IF;
 IF p_chapters IS NULL OR cardinality(p_chapters) NOT BETWEEN 1 AND 150 OR array_position(p_chapters,NULL) IS NOT NULL
  OR EXISTS(SELECT 1 FROM unnest(p_chapters) x WHERE x NOT BETWEEN 1 AND 150)
  OR (SELECT count(DISTINCT x) FROM unnest(p_chapters) x)<>cardinality(p_chapters) THEN RAISE EXCEPTION 'Invalid chapters' USING errcode='22023'; END IF;
 IF (SELECT count(*) FROM public.gm_r73_book_requests WHERE profile_id=p_profile AND campaign_id=p_campaign AND status='PENDING')>=3 THEN
  RAISE EXCEPTION 'Too many pending' USING errcode='P2601'; END IF;
 -- only chapters that are free right now (or held by me on the site); all or nothing
 WITH pick AS (SELECT chapter FROM public.gm_r73_chapters WHERE campaign_id=p_campaign AND round=t.round AND chapter=ANY(p_chapters)
   AND (status='free' OR (status='claimed' AND holder=p_profile)) FOR UPDATE SKIP LOCKED)
 UPDATE public.gm_r73_chapters ch SET status='pending',holder=p_profile,held_at=now() FROM pick
  WHERE ch.campaign_id=p_campaign AND ch.round=t.round AND ch.chapter=pick.chapter;
 GET DIAGNOSTICS v_n=ROW_COUNT;
 IF v_n<>cardinality(p_chapters) THEN RAISE EXCEPTION 'Some chapters are taken' USING errcode='40001'; END IF;   -- rolls back the whole request
 SELECT array_agg(x::smallint ORDER BY x) INTO v_ch FROM unnest(p_chapters) x;
 INSERT INTO public.gm_r73_book_requests(campaign_id,run_id,profile_id,round,chapters) VALUES(p_campaign,p_run,p_profile,t.round,v_ch) RETURNING id INTO v_id;
 RETURN public.gm_r73_public(p_campaign)||jsonb_build_object('request_id',v_id,'pending',v_n);
END $f$;

-- what the participant needs on the page: counters, the chapter I hold, my pending requests, and which chapters are free
CREATE FUNCTION public.gm_r73_state(p_campaign uuid, p_run uuid, p_profile uuid, p_credential_hash text) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path='' AS $f$
DECLARE c public.campaigns%ROWTYPE; t public.gm_r73_tehillim%ROWTYPE; mine smallint; pend integer; free_ smallint[];
BEGIN
 c:=public.gm_r73_participant(p_campaign,p_run,p_profile,p_credential_hash);
 SELECT * INTO t FROM public.gm_r73_tehillim WHERE campaign_id=p_campaign;
 IF NOT FOUND OR NOT t.enabled THEN RETURN jsonb_build_object('enabled',false); END IF;
 SELECT chapter INTO mine FROM public.gm_r73_chapters WHERE campaign_id=p_campaign AND round=t.round AND status='claimed' AND holder=p_profile LIMIT 1;
 SELECT coalesce(sum(cardinality(chapters)),0) INTO pend FROM public.gm_r73_book_requests WHERE profile_id=p_profile AND campaign_id=p_campaign AND status='PENDING';
 SELECT array_agg(chapter ORDER BY chapter) INTO free_ FROM public.gm_r73_chapters WHERE campaign_id=p_campaign AND round=t.round AND status='free';
 RETURN public.gm_r73_public(p_campaign)||jsonb_build_object('mine',mine,'my_pending',pend,'free_chapters',coalesce(to_jsonb(free_),'[]'::jsonb));
END $f$;

DO $grants$ DECLARE f text; BEGIN
 FOREACH f IN ARRAY ARRAY['gm_r73_staff(uuid,uuid)','gm_r73_participant(uuid,uuid,uuid,text)','gm_r73_counts(uuid)','gm_r73_open_round(uuid,integer)',
  'gm_r73_maybe_finish(uuid)'] LOOP
  EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon, authenticated', f);   -- internal helpers: no browser role
 END LOOP;
 FOREACH f IN ARRAY ARRAY['gm_r73_public(uuid)','gm_r73_get(uuid,uuid)','gm_r73_save(uuid,uuid,jsonb)','gm_r73_decide(uuid,uuid,uuid,boolean)',
  'gm_r73_claim(uuid,uuid,uuid,text)','gm_r73_release(uuid,uuid,uuid,text,integer)','gm_r73_done(uuid,uuid,uuid,text,integer)',
  'gm_r73_book(uuid,uuid,uuid,text,integer[])','gm_r73_state(uuid,uuid,uuid,text)'] LOOP
  EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon, authenticated', f);
  EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO service_role', f);   -- called only by campaign-api (service role)
 END LOOP;
END $grants$;
COMMIT;
