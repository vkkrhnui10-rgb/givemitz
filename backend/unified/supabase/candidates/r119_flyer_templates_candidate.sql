-- R119 CANDIDATE (30.12.2026, owner approved for staging). Flyer templates made in the editor itself.
-- A person listed in gm_template_editors keeps a finished flyer as a template; everyone who may use a campaign's studio
-- sees the active ones and takes a copy. Never stored in a template: a campaign's logo and its numbers.
-- The permission is narrow on purpose: it opens templates only, not the operator console.
-- Adds two tables and one function; changes nothing that exists. To undo: drop the three.
BEGIN;
DO $g$ BEGIN
 IF to_regclass('public.gm_studio_documents') IS NULL OR to_regclass('public.gm_operator_audit') IS NULL
  OR to_regprocedure('public.gm_s42_scope(uuid,uuid,text)') IS NULL OR to_regprocedure('public.gm_s46_actor_allowed(uuid)') IS NULL
  OR to_regprocedure('public.gm_r4_pro_valid(jsonb)') IS NULL
  OR to_regclass('public.gm_flyer_templates') IS NOT NULL OR to_regclass('public.gm_template_editors') IS NOT NULL THEN
  RAISE EXCEPTION 'R119_VERSION_DRIFT' USING errcode='55000'; END IF;
END $g$;
CREATE TABLE public.gm_template_editors (
 user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE, active boolean NOT NULL DEFAULT true, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE public.gm_flyer_templates (
 id uuid PRIMARY KEY, author_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
 name text NOT NULL CHECK (length(name) BETWEEN 1 AND 60),
 moment text NOT NULL CHECK (moment IN ('daily','open','end','holiday','happy','elegant')),
 document jsonb NOT NULL CHECK (jsonb_typeof(document)='object' AND octet_length(document::text)<=900000),
 active boolean NOT NULL DEFAULT false, version integer NOT NULL DEFAULT 1 CHECK (version>0),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(), updated_at timestamptz NOT NULL DEFAULT clock_timestamp());
CREATE INDEX gm_flyer_templates_author ON public.gm_flyer_templates(author_id);
ALTER TABLE public.gm_template_editors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gm_flyer_templates ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.gm_template_editors,public.gm_flyer_templates FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.gm_template_editors,public.gm_flyer_templates TO service_role;

-- list: names only (the pictures are read one by one, when a card comes into view). save: p_document NULL keeps the
-- stored one, so a rename or hiding sends no pictures.
CREATE FUNCTION public.gm_r119_template(p_actor uuid,p_campaign uuid,p_action text,p_id uuid,p_version integer,p_name text,p_moment text,p_active boolean,p_document jsonb)
RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE editor boolean; t public.gm_flyer_templates%ROWTYPE;
BEGIN
 IF NOT public.gm_s46_actor_allowed(p_actor) THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 PERFORM public.gm_s42_scope(p_actor,p_campaign,'studio');
 editor:=EXISTS(SELECT 1 FROM public.gm_template_editors WHERE user_id=p_actor AND active);
 IF p_action='list' THEN
  RETURN jsonb_build_object('can_edit',editor,'items',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',q.id,'name',q.name,'moment',q.moment,'active',q.active,'version',q.version) ORDER BY q.created_at DESC,q.id),'[]')
   FROM public.gm_flyer_templates q WHERE q.active OR editor));
 END IF;
 IF p_id IS NULL OR p_action IS NULL OR p_action NOT IN ('get','save','delete') THEN RAISE EXCEPTION 'Invalid template action' USING errcode='22023'; END IF;
 IF p_action='get' THEN
  SELECT * INTO t FROM public.gm_flyer_templates WHERE id=p_id AND (active OR editor);
  IF NOT FOUND THEN RAISE EXCEPTION 'Template unavailable' USING errcode='42501'; END IF;
  RETURN jsonb_build_object('id',t.id,'version',t.version,'document',t.document);
 END IF;
 IF NOT editor THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 IF p_version IS NULL OR p_version<0 THEN RAISE EXCEPTION 'Invalid version' USING errcode='22023'; END IF;
 -- One writer at a time, so the limit below holds.
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('gm_flyer_templates',0));
 SELECT * INTO t FROM public.gm_flyer_templates WHERE id=p_id FOR UPDATE;
 IF p_action='delete' THEN
  IF t.id IS NULL THEN RAISE EXCEPTION 'Template unavailable' USING errcode='42501'; END IF;
  IF t.version<>p_version THEN RAISE EXCEPTION 'Version conflict' USING errcode='23514'; END IF;
  DELETE FROM public.gm_flyer_templates WHERE id=t.id;
  INSERT INTO public.gm_operator_audit(actor_id,action,metadata) VALUES(p_actor,'template.deleted',jsonb_build_object('id',t.id,'name',t.name));
  RETURN jsonb_build_object('id',t.id,'deleted',true);
 END IF;
 IF p_name IS NULL OR length(btrim(p_name)) NOT BETWEEN 1 AND 60 OR p_moment IS NULL OR p_moment NOT IN ('daily','open','end','holiday','happy','elegant') OR p_active IS NULL
  OR (p_document IS NULL AND t.id IS NULL) THEN RAISE EXCEPTION 'Invalid template' USING errcode='22023'; END IF;
 IF p_document IS NOT NULL AND NOT coalesce(p_document->'schema'='2'::jsonb AND p_document->'base'->'logo'='null'::jsonb AND octet_length(p_document::text)<=900000 AND public.gm_r4_pro_valid(p_document),false) THEN
  RAISE EXCEPTION 'Invalid template' USING errcode='22023'; END IF;
 IF t.id IS NULL THEN
  IF p_version<>0 THEN RAISE EXCEPTION 'Template unavailable' USING errcode='42501'; END IF;
  IF (SELECT count(*) FROM public.gm_flyer_templates)>=60 THEN RAISE EXCEPTION 'Template quota' USING errcode='23514'; END IF;
  INSERT INTO public.gm_flyer_templates(id,author_id,name,moment,document,active) VALUES(p_id,p_actor,btrim(p_name),p_moment,p_document,p_active) RETURNING * INTO t;
 ELSE
  -- The same request again after a lost answer is the same save; a different edit of an old version is refused.
  IF t.version=p_version+1 AND t.name=btrim(p_name) AND t.moment=p_moment AND t.active=p_active AND t.document=coalesce(p_document,t.document) THEN
   RETURN jsonb_build_object('id',t.id,'name',t.name,'moment',t.moment,'active',t.active,'version',t.version); END IF;
  IF t.version<>p_version THEN RAISE EXCEPTION 'Version conflict' USING errcode='23514'; END IF;
  UPDATE public.gm_flyer_templates SET name=btrim(p_name),moment=p_moment,active=p_active,document=coalesce(p_document,document),version=version+1,updated_at=clock_timestamp() WHERE id=t.id RETURNING * INTO t;
 END IF;
 INSERT INTO public.gm_operator_audit(actor_id,action,metadata) VALUES(p_actor,'template.saved',jsonb_build_object('id',t.id,'name',t.name,'active',t.active,'version',t.version));
 RETURN jsonb_build_object('id',t.id,'name',t.name,'moment',t.moment,'active',t.active,'version',t.version);
END $$;
REVOKE ALL ON FUNCTION public.gm_r119_template(uuid,uuid,text,uuid,integer,text,text,boolean,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_r119_template(uuid,uuid,text,uuid,integer,text,text,boolean,jsonb) TO service_role;
COMMIT;
