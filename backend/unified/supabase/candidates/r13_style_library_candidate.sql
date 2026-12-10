-- CANDIDATE ONLY: apply on disposable PG17 after R3/R4/R5 acceptance. No images or organization assets.
BEGIN;
CREATE FUNCTION public.gm_r13_profile_valid(p jsonb) RETURNS boolean LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $$
BEGIN
 IF NOT coalesce(public.gm_r4_keys(p,ARRAY['schema','name','layout','alignment','frame','emphasis','treatment','palette']) AND octet_length(p::text)<=4096 AND p->'schema'='1'::jsonb AND jsonb_typeof(p->'name')='string' AND length(p->>'name') BETWEEN 1 AND 80 AND p->>'name'~'[^[:space:]]' AND p->>'name'!~'[[:cntrl:]]' AND p->>'layout' IN ('photo-top','photo-bottom','photo-full','graphic') AND p->>'alignment' IN ('center','right','left') AND p->>'treatment' IN ('dark','light','solid') AND public.gm_r4_keys(p->'frame',ARRAY['enabled','inset','width']) AND jsonb_typeof(p->'frame'->'enabled')='boolean' AND public.gm_r4_num(p->'frame'->'inset',.025,.075) AND public.gm_r4_num(p->'frame'->'width',2,8) AND public.gm_r4_keys(p->'emphasis',ARRAY['value','headline']) AND public.gm_r4_num(p->'emphasis'->'value',.85,1.25) AND public.gm_r4_num(p->'emphasis'->'headline',.85,1.2) AND public.gm_r4_keys(p->'palette',ARRAY['bg','accent']) AND public.gm_r4_hex(p->'palette'->'bg') AND public.gm_r4_hex(p->'palette'->'accent'),false) THEN RETURN false; END IF;
 RETURN true;
END $$;
CREATE TABLE public.gm_r13_style_library(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),profile jsonb NOT NULL CHECK(public.gm_r13_profile_valid(profile)),version integer NOT NULL DEFAULT 1 CHECK(version>0),active boolean NOT NULL DEFAULT false,updated_at timestamptz NOT NULL DEFAULT clock_timestamp());
ALTER TABLE public.gm_r13_style_library ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.gm_r13_style_library FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE ON public.gm_r13_style_library TO service_role;
CREATE INDEX gm_r13_style_active_id ON public.gm_r13_style_library(id) WHERE active;
CREATE FUNCTION public.gm_r13_style_library_rpc(p_actor uuid,p_campaign uuid,p_action text,p_id uuid,p_version integer,p_profile jsonb,p_active boolean) RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE r public.gm_r13_style_library%ROWTYPE;
BEGIN
 IF NOT public.gm_s46_actor_allowed(p_actor) THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 IF p_action='list' THEN
  PERFORM public.gm_s42_scope(p_actor,p_campaign,'studio');
 ELSIF p_action IN ('control-list','save') THEN PERFORM public.gm_s46_operator(p_actor);
 ELSE RAISE EXCEPTION 'Invalid action' USING errcode='22023';END IF;
 IF p_action IN ('list','control-list') THEN
  RETURN (SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.id),'[]'::jsonb) FROM (SELECT id,version,active,profile FROM public.gm_r13_style_library WHERE (p_action='control-list' OR active) AND (p_id IS NULL OR id>p_id) ORDER BY id LIMIT 50)t);
 END IF;
 IF p_active IS NULL OR NOT public.gm_r13_profile_valid(p_profile) OR p_id IS NULL OR p_version IS NULL OR p_version<0 OR p_version>=2147483647 THEN RAISE EXCEPTION 'Invalid style' USING errcode='22023';END IF;
 IF p_version=0 THEN
  PERFORM pg_advisory_xact_lock(hashtextextended('givemitz:style-library',53103));
  SELECT * INTO r FROM public.gm_r13_style_library WHERE id=p_id FOR UPDATE;
  IF FOUND THEN
   IF r.version=1 AND r.profile=p_profile AND r.active=p_active THEN RETURN jsonb_build_object('id',r.id,'version',r.version,'active',r.active,'profile',r.profile);END IF;
   RAISE EXCEPTION 'Style conflict' USING errcode='23505';
  END IF;
  IF (SELECT count(*) FROM public.gm_r13_style_library)>=500 THEN RAISE EXCEPTION 'Library full' USING errcode='23514';END IF;
  INSERT INTO public.gm_r13_style_library(id,profile,active) VALUES(p_id,p_profile,p_active) RETURNING * INTO r;
 ELSE
  UPDATE public.gm_r13_style_library SET profile=p_profile,active=p_active,version=version+1,updated_at=clock_timestamp() WHERE id=p_id AND version=p_version RETURNING * INTO r;
  IF NOT FOUND THEN
   SELECT * INTO r FROM public.gm_r13_style_library WHERE id=p_id FOR UPDATE;
   IF NOT FOUND OR r.version<>p_version+1 OR r.profile IS DISTINCT FROM p_profile OR r.active IS DISTINCT FROM p_active THEN RAISE EXCEPTION 'Style conflict' USING errcode='23505';END IF;
  END IF;
 END IF;
 RETURN jsonb_build_object('id',r.id,'version',r.version,'active',r.active,'profile',r.profile);
END $$;
REVOKE ALL ON FUNCTION public.gm_r13_profile_valid(jsonb),public.gm_r13_style_library_rpc(uuid,uuid,text,uuid,integer,jsonb,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_r13_profile_valid(jsonb),public.gm_r13_style_library_rpc(uuid,uuid,text,uuid,integer,jsonb,boolean) TO service_role;
COMMIT;
