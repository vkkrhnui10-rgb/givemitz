-- R28 candidate only; apply after R4/R5 on disposable PG17. Not a migration.
BEGIN;
CREATE TABLE public.gm_r28_studio_history (
 document_id uuid NOT NULL REFERENCES public.gm_studio_documents(id) ON DELETE CASCADE,
 version integer NOT NULL CHECK (version>0),
 name text NOT NULL CHECK (length(name) BETWEEN 1 AND 100),
 document jsonb NOT NULL CHECK (document->'schema'='2'::jsonb AND octet_length(document::text)<=2430000),
 saved_at timestamptz NOT NULL,
 archived_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 byte_count integer GENERATED ALWAYS AS (octet_length(document::text)) STORED,
 PRIMARY KEY(document_id,version)
);
ALTER TABLE public.gm_r28_studio_history ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.gm_r28_studio_history FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT,INSERT,DELETE ON public.gm_r28_studio_history TO service_role;
-- Existing gm_s47_document takes the campaign row lock before any write. All
-- supported history-producing writes must use that RPC (no direct table writes).
CREATE FUNCTION public.gm_r28_archive_studio() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
DECLARE total_bytes bigint; victim_id uuid; victim_version integer; victim_bytes integer;
BEGIN
 IF OLD.document->'schema' IS DISTINCT FROM '2'::jsonb OR NEW.version=OLD.version THEN RETURN NEW; END IF;
 IF NEW.version<>OLD.version+1 OR NEW.id<>OLD.id OR NEW.campaign_id<>OLD.campaign_id OR NEW.author_id<>OLD.author_id OR NEW.group_id IS DISTINCT FROM OLD.group_id THEN
  RAISE EXCEPTION 'Invalid document revision' USING errcode='23514';
 END IF;
 INSERT INTO public.gm_r28_studio_history(document_id,version,name,document,saved_at)
 VALUES(OLD.id,OLD.version,OLD.name,OLD.document,OLD.updated_at);
 DELETE FROM public.gm_r28_studio_history h WHERE h.document_id=OLD.id AND h.version IN
  (SELECT x.version FROM public.gm_r28_studio_history x WHERE x.document_id=OLD.id ORDER BY x.version DESC OFFSET 5);
 SELECT coalesce(sum(h.byte_count),0) INTO total_bytes FROM public.gm_r28_studio_history h
  JOIN public.gm_studio_documents d ON d.id=h.document_id WHERE d.campaign_id=OLD.campaign_id;
 WHILE total_bytes>12000000 LOOP
  SELECT h.document_id,h.version,h.byte_count INTO STRICT victim_id,victim_version,victim_bytes
   FROM public.gm_r28_studio_history h JOIN public.gm_studio_documents d ON d.id=h.document_id
   WHERE d.campaign_id=OLD.campaign_id ORDER BY h.archived_at,h.document_id,h.version LIMIT 1;
  DELETE FROM public.gm_r28_studio_history WHERE document_id=victim_id AND version=victim_version;
  total_bytes:=total_bytes-victim_bytes;
 END LOOP;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.gm_r28_archive_studio() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_r28_archive_studio() TO service_role;
CREATE TRIGGER gm_r28_studio_history_archive AFTER UPDATE ON public.gm_studio_documents
 FOR EACH ROW EXECUTE FUNCTION public.gm_r28_archive_studio();
CREATE FUNCTION public.gm_r28_studio_history_read(p_actor uuid,p_campaign uuid,p_id uuid,p_version integer) RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE d jsonb; sc jsonb; g uuid; current_v integer; h public.gm_r28_studio_history%ROWTYPE;
BEGIN
 IF NOT public.gm_s46_actor_allowed(p_actor) THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 PERFORM 1 FROM public.campaigns WHERE id=p_campaign FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 sc:=public.gm_s42_scope(p_actor,p_campaign,'studio');g:=(sc->>'group_id')::uuid;
 SELECT version,document INTO current_v,d FROM public.gm_studio_documents WHERE id=p_id AND campaign_id=p_campaign AND author_id=p_actor AND group_id IS NOT DISTINCT FROM g FOR UPDATE;
 IF NOT FOUND OR d->'schema' IS DISTINCT FROM '2'::jsonb THEN RAISE EXCEPTION 'Document unavailable' USING errcode='42501'; END IF;
 IF p_version IS NULL THEN
  RETURN jsonb_build_object('id',p_id,'current_version',current_v,'revisions',
   (SELECT coalesce(jsonb_agg(jsonb_build_object('version',version,'name',name,'saved_at',saved_at) ORDER BY version DESC),'[]'::jsonb) FROM public.gm_r28_studio_history WHERE document_id=p_id));
 END IF;
 IF p_version<1 OR p_version>=current_v THEN RAISE EXCEPTION 'Invalid historical revision' USING errcode='22023'; END IF;
 SELECT * INTO h FROM public.gm_r28_studio_history WHERE document_id=p_id AND version=p_version;
 IF NOT FOUND THEN RAISE EXCEPTION 'Revision no longer retained' USING errcode='23514'; END IF;
 RETURN jsonb_build_object('id',p_id,'current_version',current_v,'version',h.version,'name',h.name,'document',h.document);
END $$;
REVOKE ALL ON FUNCTION public.gm_r28_studio_history_read(uuid,uuid,uuid,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_r28_studio_history_read(uuid,uuid,uuid,integer) TO service_role;
COMMIT;
