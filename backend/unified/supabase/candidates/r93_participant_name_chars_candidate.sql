-- R93 CANDIDATE (finish 3, part א: L17). NOT APPLIED. Disposable PG first, then staging after the owner's "כן".
-- A participant's name (participant_profiles.alias) was checked for length only (1..50). Control characters, direction overrides
-- (RLO/LRO/LRE/RLE/PDF/isolates/LRM/RLM/ALM) and invisible characters (zero-width space, word joiner, BOM, soft hyphen) were stored
-- and shown on public boards and the projector screen. A BEFORE INSERT / UPDATE OF alias trigger refuses them with 22023
-- 'Invalid alias' (campaign-api answers INVALID_INPUT, as for a bad length). Zero-width joiner and non-joiner stay allowed
-- (emoji sequences, other scripts). No applied function is replaced, so no md5 guard; existing names are not touched.
-- NOT done here (product decision, see the PR): refusing names that look like an e-mail address or a phone number.
-- Needs: core migrations only.
BEGIN;
DO $guard$ BEGIN
 IF to_regclass('public.participant_profiles') IS NULL THEN RAISE EXCEPTION 'R93_VERSION_DRIFT: participant_profiles missing' USING errcode='55000'; END IF;
 IF to_regprocedure('public.gm_r93_alias_check()') IS NOT NULL THEN RAISE EXCEPTION 'R93_VERSION_DRIFT: already applied' USING errcode='55000'; END IF;
END $guard$;

CREATE FUNCTION public.gm_r93_alias_check() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $f$
BEGIN
 IF NEW.alias ~ '[[:cntrl:]]' OR NEW.alias ~ '[\u00AD\u061C\u200B\u200E\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]' THEN
  RAISE EXCEPTION 'Invalid alias' USING errcode='22023'; END IF;
 RETURN NEW;
END $f$;
REVOKE ALL ON FUNCTION public.gm_r93_alias_check() FROM PUBLIC,anon,authenticated;

CREATE TRIGGER gm_r93_alias_check BEFORE INSERT OR UPDATE OF alias ON public.participant_profiles
 FOR EACH ROW EXECUTE FUNCTION public.gm_r93_alias_check();
COMMIT;
