-- S48: campaign-wide brand settings, separate from private design documents.
CREATE TABLE public.gm_campaign_brand (
 campaign_id uuid PRIMARY KEY REFERENCES public.campaigns(id) ON DELETE CASCADE,
 brand jsonb CHECK(brand IS NULL OR (jsonb_typeof(brand)='object' AND octet_length(brand::text)<=2430000)),
 version integer NOT NULL CHECK(version>0), updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE public.gm_campaign_brand ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.gm_campaign_brand FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE ON public.gm_campaign_brand TO service_role;
CREATE FUNCTION public.gm_s48_brand_valid(b jsonb) RETURNS boolean LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE k text;
BEGIN
 IF jsonb_typeof(b) IS DISTINCT FROM 'object' OR octet_length(b::text)>2430000 OR NOT(b ?& ARRAY['schema','theme','palette','fontId','numberFontId','logo','background']) OR (SELECT count(*) FROM jsonb_object_keys(b))<>7 OR b->'schema'<>'1'::jsonb OR NOT coalesce(b->>'theme' IN ('youth','torah','community','school','premium','bright','minimal','night'),false) THEN RETURN false; END IF;
 IF jsonb_typeof(b->'palette') IS DISTINCT FROM 'object' OR NOT (b->'palette' ?& ARRAY['bg','accent']) OR (SELECT count(*) FROM jsonb_object_keys(b->'palette'))<>2 OR NOT coalesce(b->'palette'->>'bg' ~ '^#[0-9a-fA-F]{6}$' AND b->'palette'->>'accent' ~ '^#[0-9a-fA-F]{6}$',false) THEN RETURN false; END IF;
 FOREACH k IN ARRAY ARRAY['fontId','numberFontId'] LOOP
  IF b->k<>'null'::jsonb AND (jsonb_typeof(b->k) IS DISTINCT FROM 'string' OR NOT EXISTS(SELECT 1 FROM public.gm_studio_assets WHERE id=(b->>k)::uuid AND kind='font' AND active)) THEN RETURN false; END IF;
 END LOOP;
 RETURN coalesce(public.gm_s47_image_valid(b->'logo') AND public.gm_s47_image_valid(b->'background'),false);
EXCEPTION WHEN invalid_parameter_value OR invalid_text_representation OR numeric_value_out_of_range THEN RETURN false;
END $$;
CREATE FUNCTION public.gm_s48_brand(p_actor uuid,p_campaign uuid,p_action text,p_version integer,p_brand jsonb) RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE sc jsonb;r public.gm_campaign_brand%ROWTYPE;can_edit boolean;org uuid;
BEGIN
 IF NOT public.gm_s46_actor_allowed(p_actor) THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501';END IF;
 SELECT organization_id INTO org FROM public.campaigns WHERE id=p_campaign FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501';END IF;
 sc:=public.gm_s42_scope(p_actor,p_campaign,'studio');can_edit:=public.gm_s42_owner(p_actor,p_campaign);
 SELECT * INTO r FROM public.gm_campaign_brand WHERE campaign_id=p_campaign FOR UPDATE;
 IF p_action='get' THEN RETURN jsonb_build_object('brand',r.brand,'version',coalesce(r.version,0),'can_edit',can_edit);END IF;
 IF p_action IS DISTINCT FROM 'save' OR p_version IS NULL OR p_version NOT BETWEEN 0 AND 2147483646 THEN RAISE EXCEPTION 'Invalid brand action' USING errcode='22023';END IF;
 IF NOT can_edit THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501';END IF;
 IF p_brand IS NOT NULL AND NOT public.gm_s48_brand_valid(p_brand) THEN RAISE EXCEPTION 'Invalid brand' USING errcode='22023';END IF;
 IF r.version=p_version+1 AND r.brand IS NOT DISTINCT FROM p_brand THEN RETURN jsonb_build_object('brand',r.brand,'version',r.version,'can_edit',true);END IF;
 IF coalesce(r.version,0)<>p_version THEN RAISE EXCEPTION 'Brand version conflict' USING errcode='23514';END IF;
 INSERT INTO public.gm_campaign_brand(campaign_id,brand,version,updated_by) VALUES(p_campaign,p_brand,p_version+1,p_actor)
 ON CONFLICT(campaign_id) DO UPDATE SET brand=excluded.brand,version=excluded.version,updated_by=excluded.updated_by,updated_at=clock_timestamp() RETURNING * INTO r;
 INSERT INTO public.audit_events(organization_id,campaign_id,actor_id,action,subject_id,metadata) VALUES(org,p_campaign,p_actor,'studio.brand.updated',p_campaign,jsonb_build_object('version',r.version,'reset',p_brand IS NULL));
 RETURN jsonb_build_object('brand',r.brand,'version',r.version,'can_edit',true);
END $$;
REVOKE ALL ON FUNCTION public.gm_s48_brand_valid(jsonb),public.gm_s48_brand(uuid,uuid,text,integer,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_s48_brand_valid(jsonb),public.gm_s48_brand(uuid,uuid,text,integer,jsonb) TO service_role;
