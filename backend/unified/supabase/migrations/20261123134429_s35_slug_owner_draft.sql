-- S35 GiveMitz: editable human-readable slugs for draft campaigns only.
-- No direct browser grants, no CORS changes, and no live permalink mutation.
-- The public.campaigns.slug UNIQUE constraint is authoritative under races.
CREATE OR REPLACE FUNCTION public.gm_set_draft_campaign_slug(
  p_owner uuid, p_campaign uuid, p_slug text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_existing public.campaigns%ROWTYPE;
BEGIN
 IF p_owner IS NULL OR p_campaign IS NULL OR p_slug IS NULL OR
    char_length(p_slug) NOT BETWEEN 6 AND 100 OR
    p_slug !~ '^[a-z0-9-]{6,100}$' THEN
  RAISE EXCEPTION 'Invalid campaign slug' USING errcode='22023';
 END IF;
 -- Owner-scoped row lock prevents slug changes racing an activation.
 SELECT c.* INTO v_existing
 FROM public.campaigns c JOIN public.organizations o ON o.id=c.organization_id
 WHERE c.id=p_campaign AND o.owner_id=p_owner
 FOR UPDATE OF c;
 IF NOT FOUND THEN RAISE EXCEPTION 'Campaign unavailable' USING errcode='42501'; END IF;
 -- Allow an idempotent retry even if the first response was lost and the
 -- campaign was activated since then, but NEVER change a live permalink.
 IF v_existing.slug=p_slug THEN
  RETURN jsonb_build_object('campaign_id',p_campaign,'slug',v_existing.slug,'unchanged',true);
 END IF;
 IF v_existing.status<>'DRAFT' THEN
  RAISE EXCEPTION 'Campaign permalink is locked after publication' USING errcode='23514';
 END IF;
 UPDATE public.campaigns SET slug=p_slug,updated_at=clock_timestamp() WHERE id=p_campaign;
 INSERT INTO public.audit_events(organization_id,campaign_id,actor_id,action,subject_id,metadata)
 VALUES(v_existing.organization_id,p_campaign,p_owner,'campaign.slug.updated',p_campaign,
    jsonb_build_object('from',v_existing.slug,'to',p_slug));
 RETURN jsonb_build_object('campaign_id',p_campaign,'slug',p_slug,'unchanged',false);
END $$;
REVOKE ALL ON FUNCTION public.gm_set_draft_campaign_slug(uuid,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_set_draft_campaign_slug(uuid,uuid,text) TO service_role;
