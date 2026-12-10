-- R38 candidate (local acceptance only; not deployed). 2026-12-04, Claude (product/architecture owner).
-- Approved product template "יום המעשים הטובים" = theme key 'goodday'.
-- The allowed theme list is enforced in FOUR places (one constraint + three function bodies). All four change
-- together, in one transaction, with the S37 drift guard: refuse to patch a function body that is not exactly
-- the expected version (one occurrence of the old list, the old list present, the new value absent).
-- No data change, no grant change, no new object. Rollback (operator, manual): the same patch reversed; valid only
-- while no campaign uses 'goodday' (re-adding the old constraint fails otherwise, by design).
BEGIN;

ALTER TABLE public.campaigns DROP CONSTRAINT campaigns_theme_key_check;
ALTER TABLE public.campaigns ADD CONSTRAINT campaigns_theme_key_check
  CHECK (theme_key IN ('midnight','mint','sunrise','branch','happy','night','luxury','garden','blank','goodday'));

DO $patch$
DECLARE
 fn regprocedure;
 src text;
 old_list constant text := $a$'luxury','garden','blank')$a$;
 new_list constant text := $a$'luxury','garden','blank','goodday')$a$;
BEGIN
 FOREACH fn IN ARRAY ARRAY[
   'public.gm_create_campaign(uuid,jsonb)'::regprocedure,
   'public.gm_update_campaign_brand(uuid,uuid,integer,jsonb)'::regprocedure,
   'public.gm_update_campaign_s39(uuid,uuid,integer,jsonb)'::regprocedure]
 LOOP
  src := pg_get_functiondef(fn);
  IF (length(src) - length(replace(src, old_list, ''))) <> length(old_list) OR position('goodday' IN src) > 0 THEN
   RAISE EXCEPTION 'R38_THEME_LIST_VERSION_DRIFT: %', fn USING errcode = '55000';
  END IF;
  EXECUTE replace(src, old_list, new_list);
 END LOOP;
END $patch$;

-- CREATE OR REPLACE keeps the existing grants; re-assert the intended ones explicitly (no widening).
REVOKE ALL ON FUNCTION public.gm_create_campaign(uuid,jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.gm_update_campaign_brand(uuid,uuid,integer,jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.gm_update_campaign_s39(uuid,uuid,integer,jsonb) FROM PUBLIC, anon, authenticated;

COMMIT;
