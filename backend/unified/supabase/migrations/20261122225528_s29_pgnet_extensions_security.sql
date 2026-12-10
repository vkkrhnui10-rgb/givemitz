-- S29: pg_net is not consumed by GiveMitz until protected Vault/Edge secrets exist.
-- This changes only the extension registration schema; net functions stay in net.
-- Do not touch if a scheduled job was created by another operator.
DO $guard$ BEGIN
 IF EXISTS(SELECT 1 FROM cron.job) THEN
  RAISE EXCEPTION 'Cron jobs exist: operator review required before pg_net relocation';
 END IF;
END $guard$;
DROP EXTENSION pg_net;
CREATE EXTENSION pg_net WITH SCHEMA extensions;
DO $guard$ BEGIN
 IF (SELECT n.nspname FROM pg_extension e JOIN pg_namespace n ON n.oid=e.extnamespace
     WHERE e.extname='pg_net')<>'extensions' OR
    to_regprocedure('net.http_post(text,jsonb,jsonb,jsonb,integer)') IS NULL THEN
  RAISE EXCEPTION 'pg_net relocation verification failed';
 END IF;
END $guard$;