-- R95 CANDIDATE (finish 3, part א: L12). NOT APPLIED. Disposable PG first, then staging after the owner's "כן".
-- Tehillim "read in a book" requests: any active guide (even read-only, even of another group) could approve or reject any
-- participant's request, and every staff member saw every pending request with names.
--  * gm_r73_decide: also needs gm_s42_review_allowed (the same rule as approving a report: 'review' permission, own group only;
--    the owner always). Otherwise 42501 (FORBIDDEN).
--  * gm_r73_get: the pending list shows only requests the reader may decide (owner: all; staff with 'review': own group, or all
--    when the staff row has no group). Counts are unchanged.
-- Both functions are changed by exact text replacements on their R73 bodies (md5 of prosrc).
-- Needs: R73 (applied on staging 2026-12-15), S43 (gm_s42_review_allowed).
BEGIN;
DO $guard$ DECLARE want jsonb:='{
  "public.gm_r73_decide(uuid,uuid,uuid,boolean)":"a880642c0dbfebbd724f0c90ec00a0de",
  "public.gm_r73_get(uuid,uuid)":"1aa56409c0a43869bb8ca10dd05d3d7f"}'; k text;
BEGIN
 IF to_regprocedure('public.gm_r95_can_review(uuid,uuid,uuid)') IS NOT NULL THEN RAISE EXCEPTION 'R95_VERSION_DRIFT: already applied' USING errcode='55000'; END IF;
 IF to_regprocedure('public.gm_s42_review_allowed(uuid,uuid,uuid)') IS NULL THEN RAISE EXCEPTION 'R95_VERSION_DRIFT: S43 missing' USING errcode='55000'; END IF;
 FOR k IN SELECT jsonb_object_keys(want) LOOP
  IF to_regprocedure(k) IS NULL THEN RAISE EXCEPTION 'R95_VERSION_DRIFT: % missing', k USING errcode='55000'; END IF;
  IF (SELECT md5(prosrc) FROM pg_proc WHERE oid=to_regprocedure(k))<>want->>k
   -- staging has the same gm_r73_decide code with its comments stripped
   AND NOT (k='public.gm_r73_decide(uuid,uuid,uuid,boolean)' AND (SELECT md5(prosrc) FROM pg_proc WHERE oid=to_regprocedure(k))='702858b944d62b24ba12c6347f19dc0f') THEN RAISE EXCEPTION 'R95_VERSION_DRIFT: % changed', k USING errcode='55000'; END IF;
 END LOOP;
END $guard$;

-- read-only twin of gm_s42_review_allowed (no row lock), usable from the STABLE owner view
CREATE FUNCTION public.gm_r95_can_review(p_user uuid, p_campaign uuid, p_profile uuid) RETURNS boolean
LANGUAGE sql STABLE SET search_path='' AS $f$
 SELECT EXISTS(SELECT 1 FROM public.campaigns ca JOIN public.organizations o ON o.id=ca.organization_id WHERE ca.id=p_campaign AND o.owner_id=p_user)
  OR EXISTS(SELECT 1 FROM public.gm_campaign_staff s JOIN public.participant_profiles pp ON pp.id=p_profile AND pp.campaign_id=p_campaign
   WHERE s.campaign_id=p_campaign AND s.user_id=p_user AND s.active AND 'review'=ANY(s.permissions) AND (s.group_id IS NULL OR s.group_id=pp.group_id))
$f$;
REVOKE ALL ON FUNCTION public.gm_r95_can_review(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_r95_can_review(uuid,uuid,uuid) TO service_role;

DO $$ DECLARE s text; t text; BEGIN
 s:=pg_get_functiondef('public.gm_r73_decide(uuid,uuid,uuid,boolean)'::regprocedure);
 t:=replace(s,' IF NOT FOUND THEN RAISE EXCEPTION ''Not found'' USING errcode=''P0002''; END IF;',
  ' IF NOT FOUND THEN RAISE EXCEPTION ''Not found'' USING errcode=''P0002''; END IF;'||chr(10)||
  ' IF NOT public.gm_s42_review_allowed(p_user,p_campaign,q.profile_id) THEN RAISE EXCEPTION ''Forbidden'' USING errcode=''42501''; END IF;  -- R95 (L12)');
 IF t=s THEN RAISE EXCEPTION 'R95_VERSION_DRIFT: decide anchor not found' USING errcode='55000'; END IF;
 EXECUTE t;
 s:=pg_get_functiondef('public.gm_r73_get(uuid,uuid)'::regprocedure);
 t:=replace(s,'WHERE campaign_id=p_campaign AND status=''PENDING'' ORDER BY created_at LIMIT 50) q',
  'WHERE campaign_id=p_campaign AND status=''PENDING'' AND public.gm_r95_can_review(p_user,p_campaign,profile_id) ORDER BY created_at LIMIT 50) q');
 IF t=s THEN RAISE EXCEPTION 'R95_VERSION_DRIFT: pending list anchor not found' USING errcode='55000'; END IF;
 EXECUTE t;
END $$;
COMMIT;
