-- R2 branding storage candidate. Existing Supabase Storage URLs remain valid.
CREATE TABLE public.gm_r2_public_media (
 campaign_id uuid NOT NULL REFERENCES public.campaigns(id) ON DELETE RESTRICT,
 owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
 request_id uuid NOT NULL, kind text NOT NULL CHECK(kind IN ('cover','logo')),
 object_key text NOT NULL UNIQUE, public_url text NOT NULL UNIQUE,
 content_type text NOT NULL CHECK(content_type IN ('image/png','image/jpeg','image/webp')),
 bytes integer NOT NULL CHECK(bytes BETWEEN 1 AND 2097152 AND (kind<>'logo' OR bytes<=524288)),
 sha256 text NOT NULL CHECK(sha256 ~ '^[a-f0-9]{64}$'),
 attempts integer NOT NULL DEFAULT 1 CHECK(attempts BETWEEN 1 AND 3),
 ready boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(campaign_id,request_id)
);
ALTER TABLE public.gm_r2_public_media ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.gm_r2_public_media FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT,INSERT,UPDATE ON public.gm_r2_public_media TO service_role;
CREATE INDEX gm_r2_media_owner_day ON public.gm_r2_public_media(owner_id,created_at);
CREATE FUNCTION public.gm_r2_media_reserve(p_owner uuid,p_campaign uuid,p_request uuid,p_kind text,p_type text,p_bytes integer,p_hash text,p_origin text)
RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE m public.gm_r2_public_media%ROWTYPE; k text;
BEGIN
 IF NOT public.gm_s46_actor_allowed(p_owner) THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501';END IF;
 -- Reuse the existing authenticated-owner and media-size gate.
 k:=public.gm_admin_media_path(p_owner,p_campaign,p_kind,p_type,p_bytes);
 IF p_request IS NULL OR p_hash IS NULL OR p_hash !~ '^[a-f0-9]{64}$' OR p_origin IS NULL OR p_origin !~ '^https://[a-z0-9]([a-z0-9.-]*[a-z0-9])?\.[a-z0-9-]+$' OR length(p_origin)>253 THEN RAISE EXCEPTION 'Invalid media' USING errcode='22023';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('gm-r2-owner:'||p_owner::text,0));
 SELECT * INTO m FROM public.gm_r2_public_media WHERE campaign_id=p_campaign AND request_id=p_request FOR UPDATE;
 IF FOUND THEN
  IF m.owner_id<>p_owner OR m.kind<>p_kind OR m.content_type<>p_type OR m.bytes<>p_bytes OR m.sha256<>p_hash OR m.public_url<>p_origin||'/'||m.object_key THEN RAISE EXCEPTION 'Request conflict' USING errcode='23505';END IF;
  IF NOT m.ready THEN
   IF m.attempts>=3 THEN RAISE EXCEPTION 'Retry limit' USING errcode='23514';END IF;
   UPDATE public.gm_r2_public_media SET attempts=attempts+1 WHERE campaign_id=p_campaign AND request_id=p_request RETURNING * INTO m;
  END IF;
 ELSE
  IF (SELECT count(*) FROM public.gm_r2_public_media WHERE owner_id=p_owner AND created_at>=now()-interval '24 hours')>=60 OR (SELECT count(*) FROM public.gm_r2_public_media WHERE campaign_id=p_campaign)>=200 THEN RAISE EXCEPTION 'Media limit' USING errcode='23514';END IF;
  INSERT INTO public.gm_r2_public_media(campaign_id,owner_id,request_id,kind,object_key,public_url,content_type,bytes,sha256) VALUES(p_campaign,p_owner,p_request,p_kind,k,p_origin||'/'||k,p_type,p_bytes,p_hash) RETURNING * INTO m;
 END IF;
 RETURN jsonb_build_object('key',m.object_key,'public_url',m.public_url,'ready',m.ready);
END $$;
CREATE FUNCTION public.gm_r2_media_commit(p_owner uuid,p_campaign uuid,p_request uuid,p_key text,p_hash text)
RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE m public.gm_r2_public_media%ROWTYPE;
BEGIN
 IF NOT public.gm_s46_actor_allowed(p_owner) OR NOT EXISTS(SELECT 1 FROM public.campaigns c JOIN public.organizations o ON o.id=c.organization_id WHERE c.id=p_campaign AND o.owner_id=p_owner) THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501';END IF;
 UPDATE public.gm_r2_public_media SET ready=true WHERE campaign_id=p_campaign AND owner_id=p_owner AND request_id=p_request AND object_key=p_key AND sha256=p_hash RETURNING * INTO m;
 IF NOT FOUND THEN RAISE EXCEPTION 'Invalid media' USING errcode='22023';END IF;
 RETURN jsonb_build_object('public_url',m.public_url,'path',m.object_key,'provider','r2');
END $$;
REVOKE ALL ON FUNCTION public.gm_r2_media_reserve(uuid,uuid,uuid,text,text,integer,text,text),public.gm_r2_media_commit(uuid,uuid,uuid,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_r2_media_reserve(uuid,uuid,uuid,text,text,integer,text,text),public.gm_r2_media_commit(uuid,uuid,uuid,text,text) TO service_role;
CREATE OR REPLACE FUNCTION public.gm_s39_validate_media(p_campaign uuid,p_kind text,p_url text)
RETURNS text LANGUAGE plpgsql STABLE SET search_path='' AS $f$
DECLARE prefix text; bucket text; path text; meta jsonb; max_bytes integer;
BEGIN
 IF p_url IS NULL THEN RETURN NULL; END IF;
 IF EXISTS(SELECT 1 FROM public.gm_r2_public_media m WHERE m.campaign_id=p_campaign AND m.kind=p_kind AND m.public_url=p_url AND m.ready) THEN RETURN p_url; END IF;
 bucket:=CASE p_kind WHEN 'logo' THEN 'givemitz-campaign-logos' ELSE 'givemitz-campaign-media' END;
 prefix:='https://npzqmbtnmmdonupjpvlz.supabase.co/storage/v1/object/public/'||bucket||'/';
 IF p_kind NOT IN ('cover','logo') OR left(p_url,length(prefix))<>prefix THEN RAISE EXCEPTION 'Invalid media URL' USING errcode='22023'; END IF;
 path:=substr(p_url,length(prefix)+1);
 IF path !~ ('^campaigns/'||p_campaign::text||'/'||p_kind||'-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(webp|jpg|png)$') THEN RAISE EXCEPTION 'Invalid media path' USING errcode='22023'; END IF;
 SELECT metadata INTO meta FROM storage.objects WHERE bucket_id=bucket AND name=path;
 max_bytes:=CASE p_kind WHEN 'cover' THEN 2097152 ELSE 524288 END;
 IF NOT FOUND OR (meta->>'size') IS NULL OR (meta->>'size')::bigint NOT BETWEEN 1 AND max_bytes OR (meta->>'mimetype') IS DISTINCT FROM (CASE split_part(path,'.',2) WHEN 'webp' THEN 'image/webp' WHEN 'jpg' THEN 'image/jpeg' WHEN 'png' THEN 'image/png' END) THEN RAISE EXCEPTION 'Uploaded media unavailable or invalid' USING errcode='22023'; END IF;
 RETURN p_url;
END $f$;
