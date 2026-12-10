-- S27 staging preparation only: NO scheduler job and NO external request.
-- No credentials are created/read. Cron remains inactive until owner configures
-- matching Edge secret and encrypted Vault secret through Dashboard.
CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA pg_catalog;
CREATE EXTENSION IF NOT EXISTS pg_net;
-- Prevent caller-origin network requests via PostgREST. The only scheduled
-- caller will be trusted postgres, not anon/authenticated users.
REVOKE ALL ON FUNCTION net.http_post(text,jsonb,jsonb,jsonb,integer)
  FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION net.http_get(text,jsonb,jsonb,integer)
  FROM PUBLIC,anon,authenticated;
