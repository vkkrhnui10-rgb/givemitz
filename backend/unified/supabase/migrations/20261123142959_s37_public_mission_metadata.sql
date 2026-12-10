-- S37 public mission config: surface only owner-approved campaign rule fields,
-- never participant aliases, credentials, audit reasons or raw reports.
-- SOURCE-EXACT: fail closed if the authoritative PostgreSQL function changed.
DO $migration$
DECLARE src text; patched text;
 anchor1 text:=$x$'impact_unit',impact_unit,'field_schema',field_schema,'verify_mode',verify_mode)$x$;
 anchor2 text:=$x$from (select id,title,impact_unit,field_schema,verify_mode,created_at$x$;
BEGIN
 src:=pg_get_functiondef('public.gm_public_snapshot_payload(uuid)'::regprocedure);
 IF md5(src)<>'abddae241956864a152e22142454d3b5' OR
   (length(src)-length(replace(src,anchor1,'')))<>length(anchor1) OR
   (length(src)-length(replace(src,anchor2,'')))<>length(anchor2) THEN
  RAISE EXCEPTION 'S37_PUBLIC_PROJECTION_SOURCE_DRIFT' USING errcode='55000';
 END IF;
 patched:=replace(src,anchor1,
  $x$'impact_unit',impact_unit,'field_schema',field_schema,'verify_mode',verify_mode,
    'description',description,'repeat_mode',repeat_mode,'daily_limit',daily_limit,
    'scheduled_from',scheduled_from,'is_special',is_special)$x$);
 patched:=replace(patched,anchor2,
  $x$from (select id,title,impact_unit,field_schema,verify_mode,description,
      repeat_mode,daily_limit,scheduled_from,is_special,created_at$x$);
 EXECUTE patched;
END $migration$;
REVOKE ALL ON FUNCTION public.gm_public_snapshot_payload(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_public_snapshot_payload(uuid) TO service_role;
