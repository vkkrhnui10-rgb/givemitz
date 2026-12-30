-- R121 CANDIDATE (30.12.2026). A class can say which school (or branch) it belongs to.
-- In a city campaign every school or branch is a group. To have classes inside schools, a group gets an optional 'unit':
-- the name of the school it is in. Group names stay unique in a campaign, so two schools' classes need different names.
-- The limit of 40 groups does not change. Nothing shows the unit yet; screens come separately.
-- The function is patched only if it is exactly the known version. To undo: run the two replacements the other way round,
-- then DROP the column (the school of each class is then lost).
BEGIN;
ALTER TABLE public.campaign_groups ADD COLUMN unit text CHECK (unit IS NULL OR length(unit) BETWEEN 1 AND 80);
DO $r121$
DECLARE f regprocedure:=to_regprocedure('public.gm_update_campaign_s39(uuid,uuid,integer,jsonb)'); src text; def text;
 keys_was constant text:='k NOT IN (''id'',''name'',''color'')';
 keys_now constant text:='k NOT IN (''id'',''name'',''color'',''unit'')';
 end_was constant text:='IF gid=ANY(ids) THEN';
 end_now constant text:='IF x?''unit'' THEN
    IF jsonb_typeof(x->''unit'') NOT IN (''string'',''null'') OR length(btrim(coalesce(x->>''unit'','''')))>80 THEN RAISE EXCEPTION ''Invalid group'' USING errcode=''22023''; END IF;
    UPDATE public.campaign_groups SET unit=nullif(btrim(x->>''unit''),'''') WHERE id=gid AND campaign_id=c.id;
   END IF;
   IF gid=ANY(ids) THEN';
BEGIN
 IF f IS NULL THEN RAISE EXCEPTION 'R121_VERSION_DRIFT' USING errcode='55000'; END IF;
 SELECT prosrc INTO src FROM pg_proc WHERE oid=f;
 IF md5(src)<>'b24c8c41bfa069e8f824b62c7a38a112'
  OR (length(src)-length(replace(src,keys_was,'')))<>length(keys_was)
  OR (length(src)-length(replace(src,end_was,'')))<>length(end_was) THEN RAISE EXCEPTION 'R121_VERSION_DRIFT' USING errcode='55000'; END IF;
 def:=replace(replace(pg_get_functiondef(f),keys_was,keys_now),end_was,end_now);
 EXECUTE def;
END $r121$;
COMMIT;
