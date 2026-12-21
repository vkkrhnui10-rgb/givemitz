-- R96 CANDIDATE (finish 3; delivers I5 of finish 2 to a database that already has R79). NOT APPLIED. Disposable PG first, then
-- staging after the owner's "כן".
-- Why a new candidate: R79 was applied on staging on 2026-12-20, and finish 2 (PR 22) then edited r79 in place to add I5. An applied
-- candidate is never edited, so that edit would never reach staging. Finish 3 restored r79 to the applied text, and this file adds I5:
-- an operator's read of a campaign that is not their own writes one gm_operator_audit row ('raffle.reviewed'), like R82's customer
-- view. Because the function now writes, it becomes VOLATILE. Exact text replacement on the R79 body, guard = md5 of prosrc.
-- Needs: R79, S43 (gm_operator_audit).
BEGIN;
DO $guard$ BEGIN
 IF to_regprocedure('public.gm_r79_raffle_review(uuid,uuid)') IS NULL OR to_regclass('public.gm_operator_audit') IS NULL THEN
  RAISE EXCEPTION 'R96_VERSION_DRIFT: R79 or gm_operator_audit missing' USING errcode='55000'; END IF;
 IF (SELECT md5(prosrc) FROM pg_proc WHERE oid='public.gm_r79_raffle_review(uuid,uuid)'::regprocedure)<>'9de9e0656edc835173bd5d03e8b28e11' THEN
  RAISE EXCEPTION 'R96_VERSION_DRIFT: gm_r79_raffle_review changed (or R96 already applied)' USING errcode='55000'; END IF;
END $guard$;

DO $$ DECLARE s text; t text; BEGIN
 s:=pg_get_functiondef('public.gm_r79_raffle_review(uuid,uuid)'::regprocedure);
 t:=replace(s,' IF NOT FOUND THEN RAISE EXCEPTION ''Campaign unavailable'' USING errcode=''42501''; END IF;',
  ' IF NOT FOUND THEN RAISE EXCEPTION ''Campaign unavailable'' USING errcode=''42501''; END IF;'||chr(10)||
  ' IF op AND NOT public.gm_s42_owner(p_actor,p_campaign) THEN  -- R96 (I5): an operator reading someone else''s campaign leaves a trace'||chr(10)||
  '  INSERT INTO public.gm_operator_audit(actor_id,action,metadata)'||chr(10)||
  '   VALUES (p_actor,''raffle.reviewed'',jsonb_build_object(''campaign_id'',c.id,''organization_id'',c.organization_id));'||chr(10)||
  ' END IF;');
 IF t=s THEN RAISE EXCEPTION 'R96_VERSION_DRIFT: campaign check not found' USING errcode='55000'; END IF;
 EXECUTE t;
END $$;
ALTER FUNCTION public.gm_r79_raffle_review(uuid,uuid) VOLATILE;
COMMIT;
