-- R105 CANDIDATE. Disposable PG first, then staging after the owner's "כן".
-- Fixes from the server security review (2026-12-23). Every function keeps its signature, answer shape and ACL.
--  1. one report = one step of the task (a forged request could send quantity 5000 and earn 5000 times the points)
--  2. a campaign that moves to another owner takes no open staff invitation and no unused student card with it
--  3. names, points and last activity of participants only for staff who review or manage participants (not a viewer)
--  4. one rule for "co-manager" (gm_r105_can_manage): whole campaign + 'review'. A manager of one class or a read-only manager
--     no longer changes wheel/tehillim settings, hosts a quiz, reads the answer key or gives tickets outside the class
--  7. a personal-goal box: the goal must be above the points already earned when it was set, and at least the first level
--  8. student cards that a teacher printed stop working when that teacher is removed, moved to another class or loses a permission
--  9. the minute of the daily "catch" depends on a server secret (it was computable from the public campaign id)
-- Also: the owner's staff list (gm_s42_team 'list') works again, and guides can give tickets again (gm_r80_staff_group).
-- Exact text replacement on the current bodies. Guard = md5 of the body without comments and white space (staging keeps some bodies
-- without their comments). A second run stops at the first guard.
BEGIN;

DO $g$ BEGIN
 IF to_regclass('public.gm_r105_secret') IS NOT NULL OR to_regprocedure('public.gm_r105_can_manage(uuid,uuid,text)') IS NOT NULL THEN
  RAISE EXCEPTION 'R105_VERSION_DRIFT: already applied' USING errcode='55000'; END IF;
END $g$;

-- p_edits: [find, replace, find, replace, ...]; each find must be in the body exactly once.
CREATE FUNCTION pg_temp.r105_swap(p_sig text,p_md5 text,VARIADIC p_edits text[]) RETURNS void LANGUAGE plpgsql AS $f$
DECLARE s text; i integer; BEGIN
 IF to_regprocedure(p_sig) IS NULL OR (SELECT md5(regexp_replace(regexp_replace(prosrc,'--[^\n]*','','g'),'\s+','','g')) FROM pg_proc WHERE oid=to_regprocedure(p_sig)) IS DISTINCT FROM p_md5 THEN
  RAISE EXCEPTION 'R105_VERSION_DRIFT: %',p_sig USING errcode='55000'; END IF;
 s:=pg_get_functiondef(to_regprocedure(p_sig));
 FOR i IN 1..array_length(p_edits,1) BY 2 LOOP
  IF length(s)-length(replace(s,p_edits[i],''))<>length(p_edits[i]) THEN RAISE EXCEPTION 'R105_VERSION_DRIFT: % (text %)',p_sig,(i+1)/2 USING errcode='55000'; END IF;
  s:=replace(s,p_edits[i],p_edits[i+1]);
 END LOOP;
 EXECUTE s;
END $f$;

-- ---------- 4. one rule for "may manage the whole campaign" ----------
-- The app invites a manager with coach, read, review, studio and no class (src/domain/team.ts): that manager keeps everything.
CREATE FUNCTION public.gm_r105_can_manage(p_user uuid,p_campaign uuid,p_permission text) RETURNS boolean
LANGUAGE sql STABLE SET search_path='' AS $f$
 SELECT p_user IS NOT NULL AND p_campaign IS NOT NULL AND p_permission IS NOT NULL AND (
  EXISTS(SELECT 1 FROM public.campaigns ca JOIN public.organizations o ON o.id=ca.organization_id WHERE ca.id=p_campaign AND o.owner_id=p_user)
  OR EXISTS(SELECT 1 FROM public.gm_campaign_staff s WHERE s.campaign_id=p_campaign AND s.user_id=p_user AND s.active
   AND s.role='manager' AND s.group_id IS NULL AND p_permission=ANY(s.permissions)))
$f$;

SELECT pg_temp.r105_swap('public.gm_r80_full_manager(uuid,uuid)','16ac1474a19750a0a38f54ec038c4cfd',
 $x$s.active AND s.role='manager'));$x$,$x$s.active AND s.role='manager' AND public.gm_r105_can_manage(p_user,p_campaign,'review')));$x$);
SELECT pg_temp.r105_swap('public.gm_r72_access(uuid,uuid,boolean)','a8a8214e8fb39991d35a8fbedba3c0e6',
 $x$s.active AND s.role='manager';$x$,$x$s.active AND s.role='manager' AND public.gm_r105_can_manage(p_user,p_campaign,'review');$x$);
SELECT pg_temp.r105_swap('public.gm_r74_get(uuid,uuid)','fa73bbb195162f4a74de1fb2c3ae0f39',
 $x$s.active AND s.role='manager';$x$,$x$s.active AND s.role='manager' AND public.gm_r105_can_manage(p_user,p_campaign,'review');$x$);
SELECT pg_temp.r105_swap('public.gm_r74_save(uuid,uuid,jsonb)','0f0bf72fcabd2706abd6bf046ccdb30f',
 $x$s.active AND s.role='manager';$x$,$x$s.active AND s.role='manager' AND public.gm_r105_can_manage(p_user,p_campaign,'review');$x$);
SELECT pg_temp.r105_swap('public.gm_r73_save(uuid,uuid,jsonb)','9ea3e9529078d356bed64ae7435e6e83',
 $x$s.active AND s.role='manager') THEN$x$,$x$s.active AND s.role='manager' AND public.gm_r105_can_manage(p_user,p_campaign,'review')) THEN$x$);
-- A manager of one class gives like a guide: inside the class, with the daily caps, only when the owner turned staff tickets on.
SELECT pg_temp.r105_swap('public.gm_r80_staff_group(uuid,uuid)','9ae7754f7e8a75cc52448b1aa86f807d',
 $x$s.role='guide' AND$x$,$x$(s.role='guide' OR (s.role='manager' AND 'review'=ANY(s.permissions))) AND$x$);

-- Found by the R105 test: this function reads gm_r63_teachers, which R63 closed to service_role, so in the real app every ticket from a
-- guide was refused (the R80 test runs as postgres). It returns only a class id and stays callable by service_role alone.
ALTER FUNCTION public.gm_r80_staff_group(uuid,uuid) SECURITY DEFINER;

-- ---------- 1. one report = one step ----------
-- After the replay checks, so a report that is already stored still gets its receipt.
SELECT pg_temp.r105_swap('public.gm_submit(uuid,uuid,uuid,uuid,text,uuid,numeric,jsonb)','0105e59170ced6354dc82dc087bf47f0',
 $x$if not found then raise exception 'Mission unavailable' using errcode='23514';end if;$x$,
 $x$if not found then raise exception 'Mission unavailable' using errcode='23514';end if;
 if p_quantity>greatest(v_mission.step_size,1) then raise exception 'Invalid quantity' using errcode='22023';end if;$x$);

-- ---------- 3. participants list: same rule as gm_s45_team_participants ----------
SELECT pg_temp.r105_swap('public.gm_r58_participants(uuid,uuid,jsonb)','0c8360e623ae11d45e2299675af9e433',
 $x$sc:=public.gm_r58_read_scope(p_actor,p_campaign); g:=(sc->>'group_id')::uuid;$x$,
 $x$sc:=public.gm_r58_read_scope(p_actor,p_campaign); g:=(sc->>'group_id')::uuid;
 IF sc->>'role'<>'owner' AND NOT EXISTS(SELECT 1 FROM public.gm_campaign_staff st WHERE st.campaign_id=p_campaign AND st.user_id=p_actor AND st.active
   AND st.permissions && ARRAY['review','participants']::text[]) THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;$x$);

-- ---------- 7. personal goal ----------
ALTER TABLE public.gm_personal_goals ADD COLUMN base_points bigint;  -- points the person already had when this goal was set; NULL = set before R105 (counts as 0)
SELECT pg_temp.r105_swap('public.gm_set_personal_goal(uuid,uuid,text,integer)','03e51089cb08fa1048e7d866bad5cd3f',
 $x$INSERT INTO public.gm_personal_goals(run_id,profile_id,target) VALUES(p_run,p_profile,p_target)$x$,
 $x$INSERT INTO public.gm_personal_goals(run_id,profile_id,target,base_points) VALUES(p_run,p_profile,p_target,public.gm_r56_trigger_points(p_run,p_profile))$x$,
 $x$DO UPDATE SET target=excluded.target,$x$,$x$DO UPDATE SET target=excluded.target,base_points=excluded.base_points,$x$);
SELECT pg_temp.r105_swap('public.gm_r56_evaluate(uuid,uuid,uuid,uuid)','eadfed583944c50ec60cc5ea19a5c2ca',
 $x$SELECT target INTO goal FROM public.gm_personal_goals WHERE run_id=p_run AND profile_id=p_profile;$x$,
 $x$SELECT target INTO goal FROM public.gm_personal_goals WHERE run_id=p_run AND profile_id=p_profile
      AND target>coalesce(base_points,0) AND target>=coalesce(public.gm_r56_level_at(c.levels,1),50);$x$);

-- ---------- 8. student cards belong to whoever printed them ----------
CREATE TABLE public.gm_r105_card_issues(
 profile_id uuid PRIMARY KEY REFERENCES public.participant_profiles(id) ON DELETE CASCADE,
 campaign_id uuid NOT NULL REFERENCES public.campaigns(id) ON DELETE CASCADE,
 issued_by uuid NOT NULL,
 card_hash text NOT NULL CHECK(card_hash ~ '^[0-9a-f]{64}$'),
 issued_at timestamptz NOT NULL DEFAULT clock_timestamp());
CREATE INDEX gm_r105_card_issues_by ON public.gm_r105_card_issues(campaign_id,issued_by);
ALTER TABLE public.gm_r105_card_issues ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.gm_r105_card_issues FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.gm_r105_card_issues TO service_role;

-- Unused cards stop working; a card used in the last hour can no longer be replayed. A student who already entered stays in.
CREATE FUNCTION public.gm_r105_drop_cards(p_campaign uuid,p_issuer uuid) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $f$
DECLARE n integer; BEGIN
 IF p_campaign IS NULL THEN RAISE EXCEPTION 'Invalid request' USING errcode='22023'; END IF;
 WITH d AS (DELETE FROM public.gm_profile_recovery pr USING public.gm_r105_card_issues x
   WHERE x.campaign_id=p_campaign AND (p_issuer IS NULL OR x.issued_by=p_issuer) AND pr.profile_id=x.profile_id AND pr.recovery_hash=x.card_hash RETURNING pr.profile_id),
  u AS (UPDATE public.gm_r63_roster ro SET card_issued_at=NULL FROM d WHERE ro.profile_id=d.profile_id RETURNING ro.profile_id)
 SELECT count(*) INTO n FROM d;
 UPDATE public.gm_profile_recovery pr SET previous_hash=NULL,replay_credential_hash=NULL,replay_until=NULL FROM public.gm_r105_card_issues x
  WHERE x.campaign_id=p_campaign AND (p_issuer IS NULL OR x.issued_by=p_issuer) AND pr.profile_id=x.profile_id AND pr.previous_hash=x.card_hash;
 DELETE FROM public.gm_r105_card_issues WHERE campaign_id=p_campaign AND (p_issuer IS NULL OR issued_by=p_issuer);
 RETURN n;
END $f$;

CREATE FUNCTION public.gm_r105_staff_changed() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $f$
BEGIN
 PERFORM public.gm_r105_drop_cards(OLD.campaign_id,OLD.user_id);
 RETURN NULL;
END $f$;
CREATE TRIGGER gm_r105_staff_reduced AFTER UPDATE ON public.gm_campaign_staff FOR EACH ROW
 WHEN (OLD.active AND (NOT NEW.active OR NEW.role IS DISTINCT FROM OLD.role OR NEW.group_id IS DISTINCT FROM OLD.group_id OR NOT NEW.permissions @> OLD.permissions))
 EXECUTE FUNCTION public.gm_r105_staff_changed();
CREATE TRIGGER gm_r105_staff_deleted AFTER DELETE ON public.gm_campaign_staff FOR EACH ROW EXECUTE FUNCTION public.gm_r105_staff_changed();
CREATE TRIGGER gm_r105_teacher_removed AFTER DELETE ON public.gm_r63_teachers FOR EACH ROW EXECUTE FUNCTION public.gm_r105_staff_changed();

SELECT pg_temp.r105_swap('public.gm_r63_admin(uuid,uuid,text,jsonb)','45d4e0a5cbe5ed69bd5ff4a70a4565df',
 $x$UPDATE public.gm_r63_roster SET card_issued_at=clock_timestamp() WHERE profile_id=pp.id;$x$,
 $x$UPDATE public.gm_r63_roster SET card_issued_at=clock_timestamp() WHERE profile_id=pp.id;
   INSERT INTO public.gm_r105_card_issues(profile_id,campaign_id,issued_by,card_hash) VALUES(pp.id,p_campaign,p_actor,it->>'hash')
   ON CONFLICT(profile_id) DO UPDATE SET campaign_id=excluded.campaign_id,issued_by=excluded.issued_by,card_hash=excluded.card_hash,issued_at=clock_timestamp();$x$);

-- ---------- 2. transfer ----------
SELECT pg_temp.r105_swap('public.gm_r58_transfer(uuid,text,jsonb)','0386897a3d8faa75277fd8652c1d7f40',
 $x$UPDATE public.gm_campaign_staff SET active=false WHERE campaign_id=c.id AND active;$x$,
 $x$UPDATE public.gm_campaign_staff SET active=false WHERE campaign_id=c.id AND active;
 DELETE FROM public.gm_r63_teacher_invites WHERE campaign_id=c.id;
 UPDATE public.gm_staff_invites SET revoked_at=clock_timestamp() WHERE campaign_id=c.id AND consumed_at IS NULL AND revoked_at IS NULL;
 PERFORM public.gm_r105_drop_cards(c.id,NULL);$x$);

-- ---------- 9. the minute of the daily catch ----------
CREATE TABLE public.gm_r105_secret(
 id boolean PRIMARY KEY DEFAULT true CHECK(id),
 secret bytea NOT NULL DEFAULT extensions.gen_random_bytes(32) CHECK(octet_length(secret)=32));
ALTER TABLE public.gm_r105_secret ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.gm_r105_secret FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON public.gm_r105_secret TO service_role;
INSERT INTO public.gm_r105_secret DEFAULT VALUES;
SELECT pg_temp.r105_swap('public.gm_r71_schedule(uuid,integer,integer)','552dade9b1a5ba1824e06c6021e6a36a',
 $x$off_:=(abs(hashtextextended(p_campaign::text||day_::text,71)) % greatest(w-1,1))::integer;$x$,
 $x$SELECT (('x'||substr(encode(extensions.hmac(convert_to('gm:r71:'||p_campaign::text||':'||day_::text,'UTF8'),z.secret,'sha256'),'hex'),1,15))::bit(60)::bigint % greatest(w-1,1))::integer
  INTO STRICT off_ FROM public.gm_r105_secret z WHERE z.id;$x$);

-- ---------- bug fix: the staff list ----------
-- gm_s42_team 'list' always failed with 'column reference "i" is ambiguous': its variable i has the name of the table alias i.
SELECT pg_temp.r105_swap('public.gm_s42_team(uuid,text,uuid,jsonb)','3c5e880d2e4d833150a536295a45cfda',
 $x$(SELECT coalesce(jsonb_agg(to_jsonb(i)-'token_hash' ORDER BY i.expires_at),'[]') FROM public.gm_staff_invites i WHERE i.campaign_id=p_campaign AND i.consumed_at IS NULL AND i.revoked_at IS NULL AND i.expires_at>now())$x$,
 $x$(SELECT coalesce(jsonb_agg(to_jsonb(iv)-'token_hash' ORDER BY iv.expires_at),'[]') FROM public.gm_staff_invites iv WHERE iv.campaign_id=p_campaign AND iv.consumed_at IS NULL AND iv.revoked_at IS NULL AND iv.expires_at>now())$x$);

DROP FUNCTION pg_temp.r105_swap(text,text,text[]);
REVOKE ALL ON FUNCTION public.gm_r105_can_manage(uuid,uuid,text),public.gm_r105_drop_cards(uuid,uuid),public.gm_r105_staff_changed() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_r105_can_manage(uuid,uuid,text) TO service_role;
COMMIT;
