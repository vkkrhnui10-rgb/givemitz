-- R53 candidate: studio history (R28) also for schema-1 documents. NOT APPLIED. Disposable PG first.
-- 2026-12-10, Claude (worker 1). Needs R28 and R52. Never edits applied migration history.
-- Finding (stage 2, 10.12): R28 archived and served only schema-2 documents, while the new studio UI saves schema 1
-- through gm_s47_document, so "history" never worked in the studio flow.
--  * gm_r28_studio_history may now hold schema 1 or 2 (same 2.43 MB per-version cap).
--  * gm_r28_archive_studio archives the previous version of a schema-1 or schema-2 document (still 5 versions per
--    document and the same 12 MB per-campaign budget, oldest first).
--  * gm_r28_studio_history_read lists / returns versions of schema-1 or schema-2 documents. Permissions unchanged:
--    actor allowed (S46), campaign row lock, gm_s42_scope(...,'studio') group scoping, author only.
--  Versions saved before this candidate were not archived; history starts with the next save.
BEGIN;
DO $guard$ BEGIN
 IF to_regclass('public.gm_r28_studio_history') IS NULL THEN RAISE EXCEPTION 'R53_VERSION_DRIFT: R28 not applied' USING errcode='55000'; END IF;
 IF md5(pg_get_functiondef('public.gm_public_snapshot_payload_v2(uuid)'::regprocedure))<>'e26ec0aaae9bba76fe41e87852779151' THEN
  RAISE EXCEPTION 'R53_VERSION_DRIFT: R52 not applied' USING errcode='55000'; END IF;
 IF md5(pg_get_functiondef('public.gm_r28_archive_studio()'::regprocedure))<>'6ba4e975548140f2d6bc5eeb03151483'
  OR md5(pg_get_functiondef('public.gm_r28_studio_history_read(uuid,uuid,uuid,integer)'::regprocedure))<>'13ee37de62a3a1904f32084e9185c997' THEN
  RAISE EXCEPTION 'R53_VERSION_DRIFT: studio history functions changed' USING errcode='55000'; END IF;
 IF (SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conrelid='public.gm_r28_studio_history'::regclass AND conname='gm_r28_studio_history_document_check')
    IS DISTINCT FROM 'CHECK ((((document -> ''schema''::text) = ''2''::jsonb) AND (octet_length((document)::text) <= 2430000)))' THEN
  RAISE EXCEPTION 'R53_VERSION_DRIFT: history document check changed' USING errcode='55000'; END IF;
END $guard$;

ALTER TABLE public.gm_r28_studio_history DROP CONSTRAINT gm_r28_studio_history_document_check;
ALTER TABLE public.gm_r28_studio_history ADD CONSTRAINT gm_r53_studio_history_document_check
 CHECK (document->'schema' IN ('1'::jsonb,'2'::jsonb) AND octet_length(document::text)<=2430000);

CREATE OR REPLACE FUNCTION public.gm_r28_archive_studio()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE total_bytes bigint; victim_id uuid; victim_version integer; victim_bytes integer;
BEGIN
 -- R53: schema 1 (the new studio UI) and schema 2 are both archived.
 IF coalesce(OLD.document->'schema' NOT IN ('1'::jsonb,'2'::jsonb),true) OR NEW.version=OLD.version THEN RETURN NEW; END IF;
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
END $function$;

CREATE OR REPLACE FUNCTION public.gm_r28_studio_history_read(p_actor uuid, p_campaign uuid, p_id uuid, p_version integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE d jsonb; sc jsonb; g uuid; current_v integer; h public.gm_r28_studio_history%ROWTYPE;
BEGIN
 IF NOT public.gm_s46_actor_allowed(p_actor) THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 PERFORM 1 FROM public.campaigns WHERE id=p_campaign FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 sc:=public.gm_s42_scope(p_actor,p_campaign,'studio');g:=(sc->>'group_id')::uuid;
 SELECT version,document INTO current_v,d FROM public.gm_studio_documents WHERE id=p_id AND campaign_id=p_campaign AND author_id=p_actor AND group_id IS NOT DISTINCT FROM g FOR UPDATE;
 IF NOT FOUND OR coalesce(d->'schema' NOT IN ('1'::jsonb,'2'::jsonb),true) THEN RAISE EXCEPTION 'Document unavailable' USING errcode='42501'; END IF;
 IF p_version IS NULL THEN
  RETURN jsonb_build_object('id',p_id,'current_version',current_v,'revisions',
   (SELECT coalesce(jsonb_agg(jsonb_build_object('version',version,'name',name,'saved_at',saved_at) ORDER BY version DESC),'[]'::jsonb) FROM public.gm_r28_studio_history WHERE document_id=p_id));
 END IF;
 IF p_version<1 OR p_version>=current_v THEN RAISE EXCEPTION 'Invalid historical revision' USING errcode='22023'; END IF;
 SELECT * INTO h FROM public.gm_r28_studio_history WHERE document_id=p_id AND version=p_version;
 IF NOT FOUND THEN RAISE EXCEPTION 'Revision no longer retained' USING errcode='23514'; END IF;
 RETURN jsonb_build_object('id',p_id,'current_version',current_v,'version',h.version,'name',h.name,'document',h.document);
END $function$;

REVOKE ALL ON FUNCTION public.gm_r28_archive_studio() FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.gm_r28_studio_history_read(uuid,uuid,uuid,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_r28_studio_history_read(uuid,uuid,uuid,integer) TO service_role;

DO $verify$ BEGIN
 IF pg_get_functiondef('public.gm_r28_archive_studio()'::regprocedure) NOT LIKE '%''1''::jsonb,''2''::jsonb%'
  OR pg_get_functiondef('public.gm_r28_studio_history_read(uuid,uuid,uuid,integer)'::regprocedure) NOT LIKE '%''1''::jsonb,''2''::jsonb%'
  OR pg_get_functiondef('public.gm_r28_studio_history_read(uuid,uuid,uuid,integer)'::regprocedure) NOT LIKE '%gm_s42_scope(p_actor,p_campaign,''studio'')%'
  OR has_function_privilege('anon','public.gm_r28_studio_history_read(uuid,uuid,uuid,integer)','EXECUTE')
  OR has_function_privilege('authenticated','public.gm_r28_studio_history_read(uuid,uuid,uuid,integer)','EXECUTE')
  OR has_table_privilege('anon','public.gm_r28_studio_history','SELECT')
  OR NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgname='gm_r28_studio_history_archive' AND tgrelid='public.gm_studio_documents'::regclass) THEN
  RAISE EXCEPTION 'R53 verify failed' USING errcode='55000'; END IF;
END $verify$;
COMMIT;
