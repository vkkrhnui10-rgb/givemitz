-- Source-guarded addition of safe campaign branding to the immutable CDN config.
-- Never publish participant names or any contact/credential data in config.
DO $migration$
DECLARE src text; anchor text:=$a$'config',jsonb_build_object('campaign_id',c.id,'strategy',c.strategy,$a$;
BEGIN
 src:=pg_get_functiondef('public.gm_public_snapshot_payload(uuid)'::regprocedure);
 IF md5(src)<>'2057a1e23f18b5aefcee94c7fdc60a7c' OR
   (length(src)-length(replace(src,anchor,'')))<>length(anchor) THEN
  RAISE EXCEPTION 'S37_BRAND_PUBLIC_PROJECTION_VERSION_DRIFT' USING errcode='55000';
 END IF;
 src:=replace(src,anchor,$a$'config',jsonb_build_object('campaign_id',c.id,'strategy',c.strategy,
      'description',c.description,'theme_key',c.theme_key,'name_privacy',c.name_privacy,$a$);
 EXECUTE src;
END $migration$;
REVOKE ALL ON FUNCTION public.gm_public_snapshot_payload(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_public_snapshot_payload(uuid) TO service_role;
