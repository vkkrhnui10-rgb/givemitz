-- S47: private, group-bound design documents; no achievement numbers are persisted.
CREATE TABLE public.gm_studio_documents (
 id uuid PRIMARY KEY, campaign_id uuid NOT NULL REFERENCES public.campaigns(id) ON DELETE CASCADE,
 author_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE, group_id uuid,
 name text NOT NULL CHECK (length(name) BETWEEN 1 AND 100),
 document jsonb NOT NULL CHECK (jsonb_typeof(document)='object' AND octet_length(document::text)<=2430000),
 version integer NOT NULL DEFAULT 1 CHECK(version>0), created_at timestamptz NOT NULL DEFAULT clock_timestamp(), updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 FOREIGN KEY(group_id,campaign_id) REFERENCES public.campaign_groups(id,campaign_id) ON DELETE CASCADE
);
ALTER TABLE public.gm_studio_documents ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.gm_studio_documents FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.gm_studio_documents TO service_role;
CREATE INDEX gm_studio_documents_scope ON public.gm_studio_documents(campaign_id,author_id,group_id,updated_at DESC,id);
CREATE FUNCTION public.gm_s47_image_valid(v jsonb) RETURNS boolean LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $$
DECLARE s text; b bytea; prefix text;
BEGIN
 IF v='null'::jsonb THEN RETURN true; END IF;
 IF jsonb_typeof(v) IS DISTINCT FROM 'string' THEN RETURN false; END IF;
 s:=v#>>'{}'; IF length(s)>1200000 OR s !~ '^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$' THEN RETURN false;END IF;
 prefix:=split_part(s,',',1);b:=decode(split_part(s,',',2),'base64');
 IF prefix='data:image/png;base64' THEN RETURN substring(b FROM 1 FOR 8)=decode('89504e470d0a1a0a','hex'); END IF;
 IF prefix='data:image/jpeg;base64' THEN RETURN substring(b FROM 1 FOR 3)=decode('ffd8ff','hex');END IF;
 RETURN substring(b FROM 1 FOR 4)=decode('52494646','hex') AND substring(b FROM 9 FOR 4)=decode('57454250','hex');
EXCEPTION WHEN invalid_parameter_value OR invalid_text_representation THEN RETURN false;
END $$;
CREATE FUNCTION public.gm_s47_design_valid(d jsonb) RETURNS boolean LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE l jsonb;k text;ids text[]:=ARRAY[]::text[];x numeric;y numeric;w numeric;h numeric;sz numeric;
BEGIN
 IF jsonb_typeof(d) IS DISTINCT FROM 'object' OR octet_length(d::text)>2430000 OR NOT(d ?& ARRAY['schema','type','theme','format','content','palette','fontId','numberFontId','background','logo','layers']) OR (SELECT count(*) FROM jsonb_object_keys(d))<>11 OR d->'schema'<>'1'::jsonb OR d->>'type' NOT IN ('teaser','launch','encourage','daily-summary','achievement','countdown','goal','thanks') OR d->>'theme' NOT IN ('youth','torah','community','school','premium','bright','minimal','night') OR d->>'format' NOT IN ('square','portrait','story') THEN RETURN false; END IF;
 IF d->>'type' IS NULL OR d->>'theme' IS NULL OR d->>'format' IS NULL THEN RETURN false;END IF;
 IF jsonb_typeof(d->'content') IS DISTINCT FROM 'object' OR NOT (d->'content' ?& ARRAY['title','headline','footer','badge']) OR (SELECT count(*) FROM jsonb_object_keys(d->'content'))<>4 THEN RETURN false; END IF;
 FOREACH k IN ARRAY ARRAY['title','headline','footer','badge'] LOOP
 IF jsonb_typeof(d->'content'->k) IS DISTINCT FROM 'string' OR length(d->'content'->>k)>(CASE k WHEN 'headline' THEN 160 WHEN 'badge' THEN 40 ELSE 100 END) THEN RETURN false; END IF;
 END LOOP;
 IF jsonb_typeof(d->'palette') IS DISTINCT FROM 'object' OR (SELECT count(*) FROM jsonb_object_keys(d->'palette'))<>2 OR NOT coalesce(d->'palette'->>'bg' ~ '^#[0-9a-fA-F]{6}$' AND d->'palette'->>'accent' ~ '^#[0-9a-fA-F]{6}$',false) THEN RETURN false; END IF;
 FOREACH k IN ARRAY ARRAY['fontId','numberFontId'] LOOP
 IF d->k<>'null'::jsonb AND (jsonb_typeof(d->k) IS DISTINCT FROM 'string' OR NOT EXISTS(SELECT 1 FROM public.gm_studio_assets WHERE id=(d->>k)::uuid AND kind='font' AND active)) THEN RETURN false; END IF;
 END LOOP;
 IF NOT public.gm_s47_image_valid(d->'background') OR NOT public.gm_s47_image_valid(d->'logo') THEN RETURN false; END IF;
 IF jsonb_typeof(d->'layers') IS DISTINCT FROM 'array' OR jsonb_array_length(d->'layers')<>9 THEN RETURN false; END IF;
 FOR l IN SELECT value FROM jsonb_array_elements(d->'layers') LOOP
 IF jsonb_typeof(l) IS DISTINCT FROM 'object' OR NOT(l ?& ARRAY['id','x','y','w','h','size','color','align','weight','visible']) OR (SELECT count(*) FROM jsonb_object_keys(l))<>10 OR NOT coalesce(l->>'id' IN ('title','headline','value','unit','second','third','footer','badge','logo') AND l->>'align' IN ('left','right','center') AND l->>'color' ~ '^#[0-9a-fA-F]{6}$' AND l->'weight' IN ('400'::jsonb,'700'::jsonb,'900'::jsonb) AND jsonb_typeof(l->'visible')='boolean',false) OR l->>'id'=ANY(ids) THEN RETURN false; END IF;
 ids:=array_append(ids,l->>'id');
 FOREACH k IN ARRAY ARRAY['x','y','w','h','size'] LOOP IF jsonb_typeof(l->k) IS DISTINCT FROM 'number' THEN RETURN false; END IF;END LOOP;
 x:=(l->>'x')::numeric;y:=(l->>'y')::numeric;w:=(l->>'w')::numeric;h:=(l->>'h')::numeric;sz:=(l->>'size')::numeric;
 IF NOT (w BETWEEN .08 AND 1 AND h BETWEEN .025 AND .6 AND x BETWEEN w/2-.00000001 AND 1-w/2+.00000001 AND y BETWEEN h/2-.00000001 AND 1-h/2+.00000001 AND sz BETWEEN 18 AND 360) THEN RETURN false; END IF;
 END LOOP;
 RETURN true;
EXCEPTION WHEN invalid_parameter_value OR invalid_text_representation OR numeric_value_out_of_range THEN RETURN false;
END $$;
CREATE FUNCTION public.gm_s47_document(p_actor uuid,p_campaign uuid,p_action text,p_id uuid,p_version integer,p_name text,p_document jsonb) RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE sc jsonb;g uuid;doc public.gm_studio_documents%ROWTYPE;total bigint;n integer;
BEGIN
 IF NOT public.gm_s46_actor_allowed(p_actor) THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501';END IF;
 PERFORM 1 FROM public.campaigns WHERE id=p_campaign FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501';END IF;
 sc:=public.gm_s42_scope(p_actor,p_campaign,'studio');g:=(sc->>'group_id')::uuid;
 IF p_action='list' THEN RETURN (SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q.updated_at DESC,q.id),'[]') FROM (SELECT id,name,version,updated_at FROM public.gm_studio_documents WHERE campaign_id=p_campaign AND author_id=p_actor AND group_id IS NOT DISTINCT FROM g ORDER BY updated_at DESC,id LIMIT 20) q);END IF;
 IF p_id IS NULL OR p_action IS NULL OR p_action NOT IN ('get','save','delete') THEN RAISE EXCEPTION 'Invalid document action' USING errcode='22023';END IF;
 SELECT * INTO doc FROM public.gm_studio_documents WHERE id=p_id AND campaign_id=p_campaign AND author_id=p_actor AND group_id IS NOT DISTINCT FROM g FOR UPDATE;
 IF p_action='get' THEN IF NOT FOUND THEN RAISE EXCEPTION 'Document unavailable' USING errcode='42501';END IF;RETURN jsonb_build_object('id',doc.id,'name',doc.name,'version',doc.version,'document',doc.document);END IF;
 IF p_version IS NULL OR p_version<0 THEN RAISE EXCEPTION 'Invalid version' USING errcode='22023';END IF;
 IF p_action='delete' THEN
 IF doc.id IS NULL THEN RAISE EXCEPTION 'Document unavailable' USING errcode='42501';END IF;
 IF doc.version<>p_version THEN RAISE EXCEPTION 'Version conflict' USING errcode='23514';END IF;
 DELETE FROM public.gm_studio_documents WHERE id=doc.id;RETURN jsonb_build_object('id',doc.id,'deleted',true);
 END IF;
 IF p_name IS NULL OR length(btrim(p_name)) NOT BETWEEN 1 AND 100 OR NOT coalesce(public.gm_s47_design_valid(p_document),false) THEN RAISE EXCEPTION 'Invalid design' USING errcode='22023';END IF;
 IF doc.id IS NULL AND p_version<>0 THEN RAISE EXCEPTION 'Document unavailable' USING errcode='42501';END IF;
 -- Identical retry after a lost response is idempotent; a stale different edit is rejected.
 IF doc.id IS NOT NULL AND doc.version=p_version+1 AND doc.name=btrim(p_name) AND doc.document=p_document THEN RETURN jsonb_build_object('id',doc.id,'name',doc.name,'version',doc.version);END IF;
 IF doc.id IS NOT NULL AND doc.version<>p_version THEN RAISE EXCEPTION 'Version conflict' USING errcode='23514';END IF;
 SELECT count(*),coalesce(sum(octet_length(document::text)),0) INTO n,total FROM public.gm_studio_documents WHERE campaign_id=p_campaign AND id<>p_id;
 IF n>=20 OR total+octet_length(p_document::text)>12000000 THEN RAISE EXCEPTION 'Document quota' USING errcode='23514';END IF;
 IF doc.id IS NULL THEN INSERT INTO public.gm_studio_documents(id,campaign_id,author_id,group_id,name,document) VALUES(p_id,p_campaign,p_actor,g,btrim(p_name),p_document) RETURNING * INTO doc;
 ELSE UPDATE public.gm_studio_documents SET name=btrim(p_name),document=p_document,version=version+1,updated_at=clock_timestamp() WHERE id=doc.id RETURNING * INTO doc;END IF;
 RETURN jsonb_build_object('id',doc.id,'name',doc.name,'version',doc.version);
EXCEPTION WHEN unique_violation THEN RAISE EXCEPTION 'Document unavailable' USING errcode='42501';
END $$;
REVOKE ALL ON FUNCTION public.gm_s47_image_valid(jsonb),public.gm_s47_design_valid(jsonb),public.gm_s47_document(uuid,uuid,text,uuid,integer,text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_s47_image_valid(jsonb),public.gm_s47_design_valid(jsonb),public.gm_s47_document(uuid,uuid,text,uuid,integer,text,jsonb) TO service_role;
