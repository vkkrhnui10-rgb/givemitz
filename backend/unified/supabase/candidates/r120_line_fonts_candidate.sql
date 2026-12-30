-- R120 CANDIDATE (30.12.2026). A line of a flyer may be in a font of its own.
-- Until now a line's font was only 'brand' or 'number' (the flyer's two fonts), so changing one line changed others too.
-- Now it may also be 'default' (the site's font) or the id of an approved, active font. Nothing else in the check changes,
-- and every flyer that was valid stays valid. The function is patched only if it is exactly the known version.
-- To undo: run the same replacement the other way round (lines with their own font would then be refused at saving).
BEGIN;
DO $r120$
DECLARE f regprocedure:=to_regprocedure('public.gm_r4_pro_valid(jsonb)'); src text; def text;
 was constant text:='l->>''font'' IN (''brand'',''number'')';
 now_ constant text:='(l->>''font'' IN (''brand'',''number'',''default'') OR (l->>''font'' ~ ''^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'' AND EXISTS(SELECT 1 FROM public.gm_studio_assets q WHERE q.id::text=l->>''font'' AND q.kind=''font'' AND q.active)))';
BEGIN
 IF f IS NULL THEN RAISE EXCEPTION 'R120_VERSION_DRIFT' USING errcode='55000'; END IF;
 SELECT prosrc INTO src FROM pg_proc WHERE oid=f;
 IF md5(src)<>'498e0b8bad484aa75151223837fba721' OR (length(src)-length(replace(src,was,'')))<>length(was) THEN RAISE EXCEPTION 'R120_VERSION_DRIFT' USING errcode='55000'; END IF;
 def:=replace(pg_get_functiondef(f),was,now_);
 EXECUTE def;
END $r120$;
COMMIT;
