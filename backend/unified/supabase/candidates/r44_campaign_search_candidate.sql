-- R44 candidate (local acceptance only; not deployed; not PG17-tested). 2026-12-10, Claude (product/architecture owner).
-- Approved requirement: a campaign owner can choose "הופעה בגוגל" (appear in search). Default OFF.
-- NOT the same as the existing campaigns.public_listing (default true, a different concept); this adds its own opt-in.
--  * campaigns.search_indexable boolean NOT NULL DEFAULT false, search_changed_at timestamptz.
--  * gm_set_campaign_search(owner, campaign, on): only the owning organization's owner, and only while the campaign is
--    FREE_ACTIVE / LIVE / ENDED (never a draft or a trial). Turning it off is always allowed.
--  * gm_public_search_page(slug) and gm_public_search_listing(): read-only helpers for the campaign-seo Edge function.
--    They return campaign-level text only (name, description, status, dates). No participants, no names, no scores.
--  * All three: SECURITY INVOKER, search_path='', EXECUTE for service_role only. No grant widening, no cron.
-- Requires nothing newer than core. A drift guard stops the script if the column already exists.
BEGIN;
DO $guard$
BEGIN
 IF to_regclass('public.campaigns') IS NULL OR to_regclass('public.organizations') IS NULL THEN
  RAISE EXCEPTION 'R44_VERSION_DRIFT: campaigns or organizations missing' USING errcode='55000'; END IF;
 IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='campaigns' AND column_name IN ('search_indexable','search_changed_at')) THEN
  RAISE EXCEPTION 'R44_VERSION_DRIFT: search columns already exist' USING errcode='55000'; END IF;
END $guard$;

ALTER TABLE public.campaigns
 ADD COLUMN search_indexable boolean NOT NULL DEFAULT false,
 ADD COLUMN search_changed_at timestamptz;
CREATE INDEX campaigns_search_listing_idx ON public.campaigns (updated_at DESC) WHERE search_indexable;

CREATE FUNCTION public.gm_set_campaign_search(p_owner uuid, p_campaign uuid, p_on boolean) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $f$
DECLARE r record;
BEGIN
 IF p_owner IS NULL OR p_campaign IS NULL OR p_on IS NULL THEN RAISE EXCEPTION 'INVALID_ARGUMENT' USING errcode='22023'; END IF;
 UPDATE public.campaigns c SET search_indexable=p_on, search_changed_at=clock_timestamp()
  FROM public.organizations o
  WHERE c.id=p_campaign AND o.id=c.organization_id AND o.owner_id=p_owner
    AND (NOT p_on OR c.status IN ('FREE_ACTIVE','LIVE','ENDED'))
  RETURNING c.id, c.slug, c.search_indexable INTO r;
 IF NOT FOUND THEN RAISE EXCEPTION 'SEARCH_NOT_ALLOWED' USING errcode='42501'; END IF;
 RETURN jsonb_build_object('campaign_id',r.id,'slug',r.slug,'search_indexable',r.search_indexable);
END $f$;

CREATE FUNCTION public.gm_public_search_page(p_slug text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $f$
 SELECT jsonb_build_object('slug',c.slug,'name',c.name,'description',coalesce(c.description,''),'status',c.status,
        'indexable',(c.search_indexable AND c.status IN ('FREE_ACTIVE','LIVE','ENDED')))
 FROM public.campaigns c
 -- L2 (finish 2, part ה; R44 not applied, fixed in place): only published campaigns answer; TRIAL, TRIAL_ENDED, PAID_READY
 -- and any other status get no row, so /c/<slug> is a real 404 with noindex (as the function's header promises)
 WHERE c.slug=p_slug AND c.status IN ('FREE_ACTIVE','LIVE','ENDED')
$f$;

CREATE FUNCTION public.gm_public_search_listing(p_limit integer DEFAULT 5000) RETURNS TABLE(slug text, lastmod timestamptz)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $f$
 SELECT c.slug, greatest(c.updated_at, coalesce(c.search_changed_at, c.updated_at))
 FROM public.campaigns c
 WHERE c.search_indexable AND c.status IN ('FREE_ACTIVE','LIVE','ENDED')
 ORDER BY 2 DESC LIMIT least(greatest(coalesce(p_limit,5000),1),5000)
$f$;

REVOKE ALL ON FUNCTION public.gm_set_campaign_search(uuid,uuid,boolean), public.gm_public_search_page(text), public.gm_public_search_listing(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.gm_set_campaign_search(uuid,uuid,boolean), public.gm_public_search_page(text), public.gm_public_search_listing(integer) TO service_role;
COMMIT;
