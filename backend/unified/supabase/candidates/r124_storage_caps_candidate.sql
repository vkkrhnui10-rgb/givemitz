-- R124 CANDIDATE (31.12.2026, security review H1). One free account could open drafts without end and fill the database.
-- (1) An owner has at most 30 campaigns in DRAFT. Running and ended campaigns do not count, and existing drafts are not touched.
-- (2) The studio designs (with their history) in campaigns that were not paid for take at most 60 MB for one owner.
-- Two trigger functions, nothing existing is replaced. To undo: drop the two triggers.
BEGIN;
DO $g$ BEGIN
 IF to_regprocedure('public.gm_r124_draft_cap()') IS NOT NULL OR to_regprocedure('public.gm_r124_studio_cap()') IS NOT NULL
  OR to_regclass('public.gm_r28_studio_history') IS NULL OR to_regclass('public.gm_studio_documents') IS NULL THEN
  RAISE EXCEPTION 'R124_VERSION_DRIFT' USING errcode='55000'; END IF;
END $g$;
CREATE FUNCTION public.gm_r124_draft_cap() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $f$
DECLARE v_owner uuid; n integer;
BEGIN
 SELECT o.owner_id INTO v_owner FROM public.organizations o WHERE o.id=NEW.organization_id;
 IF v_owner IS NULL THEN RETURN NEW; END IF;
 -- two creations at the same moment are counted one after the other
 PERFORM pg_advisory_xact_lock(hashtextextended('gm:r124:'||v_owner::text,0));
 SELECT count(*) INTO n FROM public.campaigns c JOIN public.organizations o ON o.id=c.organization_id WHERE o.owner_id=v_owner AND c.status='DRAFT';
 IF n>=30 THEN RAISE EXCEPTION 'Draft limit reached' USING errcode='23514'; END IF;
 RETURN NEW;
END $f$;
CREATE FUNCTION public.gm_r124_studio_cap() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $f$
DECLARE v_owner uuid; v_plan text; total bigint;
BEGIN
 SELECT o.owner_id,c.plan_code INTO v_owner,v_plan FROM public.campaigns c JOIN public.organizations o ON o.id=c.organization_id WHERE c.id=NEW.campaign_id;
 IF v_owner IS NULL OR coalesce(v_plan,'free')<>'free' THEN RETURN NEW; END IF;
 -- a design that does not grow is always saved, so a full account can still correct and shrink
 IF TG_OP='UPDATE' AND octet_length(NEW.document::text)<=octet_length(OLD.document::text) THEN RETURN NEW; END IF;
 -- pg_column_size is the size on disk and does not read the pictures
 SELECT coalesce(sum(pg_column_size(d.document)),0)+coalesce(sum((SELECT sum(pg_column_size(h.document)) FROM public.gm_r28_studio_history h WHERE h.document_id=d.id)),0) INTO total
  FROM public.gm_studio_documents d JOIN public.campaigns c ON c.id=d.campaign_id JOIN public.organizations o ON o.id=c.organization_id
  WHERE o.owner_id=v_owner AND coalesce(c.plan_code,'free')='free' AND d.id<>NEW.id;
 IF total+pg_column_size(NEW.document)>60000000 THEN RAISE EXCEPTION 'Studio storage limit reached' USING errcode='23514'; END IF;
 RETURN NEW;
END $f$;
REVOKE ALL ON FUNCTION public.gm_r124_draft_cap(),public.gm_r124_studio_cap() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER gm_r124_draft_cap BEFORE INSERT ON public.campaigns FOR EACH ROW WHEN (NEW.status='DRAFT') EXECUTE FUNCTION public.gm_r124_draft_cap();
CREATE TRIGGER gm_r124_studio_cap BEFORE INSERT OR UPDATE OF document ON public.gm_studio_documents FOR EACH ROW EXECUTE FUNCTION public.gm_r124_studio_cap();
COMMIT;
