-- Separate transactional repair: S29 recreated pg_net after S27 revocation.
-- Operator reviews all existing consumers before execution. No HTTP or cron call.
-- Never run without PG17 acceptance and authorization. No automatic migration.
BEGIN;
DO $guard$
BEGIN
 IF current_user <> 'postgres' THEN RAISE EXCEPTION 'R15_OPERATOR_REQUIRED'; END IF;
 IF EXISTS(SELECT 1 FROM cron.job WHERE active) THEN
  RAISE EXCEPTION 'R15_EXISTING_CRON_REVIEW_REQUIRED'; END IF;
END $guard$;
REVOKE USAGE ON SCHEMA net FROM PUBLIC,anon,authenticated;
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA net FROM PUBLIC,anon,authenticated;
REVOKE ALL ON ALL TABLES IN SCHEMA net FROM PUBLIC,anon,authenticated;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA net FROM PUBLIC,anon,authenticated;
DO $verify$
DECLARE role_name text;
BEGIN
 FOREACH role_name IN ARRAY ARRAY['anon','authenticated'] LOOP
  IF has_schema_privilege(role_name,'net','USAGE') OR EXISTS(
   SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
   WHERE n.nspname='net' AND has_function_privilege(role_name,p.oid,'EXECUTE')) OR EXISTS(
   SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
   WHERE n.nspname='net' AND c.relkind IN ('r','p','v','m','f')
   AND has_table_privilege(role_name,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')) THEN
   RAISE EXCEPTION 'R15_NETWORK_ACL_INHERITANCE_REVIEW'; END IF;
 END LOOP;
 IF NOT has_schema_privilege(current_user,'net','USAGE') OR
    NOT has_function_privilege(current_user,'net.http_post(text,jsonb,jsonb,jsonb,integer)','EXECUTE') OR
    NOT has_table_privilege(current_user,'net._http_response','SELECT') THEN
  RAISE EXCEPTION 'R15_OPERATOR_NETWORK_ACCESS_MISSING'; END IF;
END $verify$;
COMMIT;
