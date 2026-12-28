-- R117 CANDIDATE (28.12.2026). NOT APPLIED. Only a published campaign has a public address for search engines.
-- Staging has the first text of R44: gm_public_search_page answered for every status except DRAFT and CANCELLED, so a campaign in
-- TRIAL, TRIAL_ENDED or PAID_READY had a page with its name. R44's file was corrected later; this brings an older database to it.
-- On a database that already has the corrected text nothing changes. One function, same signature and grants. No table changes.
BEGIN;
DO $g$ BEGIN
 IF (SELECT md5(regexp_replace(regexp_replace(prosrc,'--[^\n]*','','g'),'\s+','','g')) FROM pg_proc WHERE oid=to_regprocedure('public.gm_public_search_page(text)'))
  NOT IN ('e95a0b0d0cc32615dc16a706e3b6f1d9','553a813766d5468a6e505fa5a66eeeb6') OR to_regprocedure('public.gm_public_search_page(text)') IS NULL THEN
  RAISE EXCEPTION 'R117_VERSION_DRIFT: public.gm_public_search_page' USING errcode='55000'; END IF;
END $g$;
CREATE OR REPLACE FUNCTION public.gm_public_search_page(p_slug text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $f$
 SELECT jsonb_build_object('slug',c.slug,'name',c.name,'description',coalesce(c.description,''),'status',c.status,
        'indexable',(c.search_indexable AND c.status IN ('FREE_ACTIVE','LIVE','ENDED')))
 FROM public.campaigns c
 WHERE c.slug=p_slug AND c.status IN ('FREE_ACTIVE','LIVE','ENDED')
$f$;
COMMIT;
