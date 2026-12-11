#!/bin/bash
# Same as local_pg16_harness.sh, but paths come from the environment (worker 5 load test):
#   PGSOCK=/tmp/pg16-w5 PGPORT=54335 MAX_R=51 tools/local_pg16_harness_env.sh
# MAX_R stops at that candidate number (inclusive).
cd "$(dirname "$0")/.."
PGBIN=${PGBIN:-/usr/lib/postgresql/16/bin}; PGSOCK=${PGSOCK:-/tmp/pg16}; PGPORT=${PGPORT:-54329}; MAX_R=${MAX_R:-9999}
PA="$PGBIN/psql -h $PGSOCK -p $PGPORT -U postgres -v ON_ERROR_STOP=1 -q"
# D10: create the Supabase API roles on a fresh cluster (same as local_pg16_harness.sh).
$PA -d postgres -c "DO \$r\$ BEGIN IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF; IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF; IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role NOLOGIN BYPASSRLS; END IF; END \$r\$" >/dev/null
$PA -c "drop database if exists gm" -c "create database gm" >/dev/null 2>&1
P="$PA -d gm"
$P -f tools/local_pg16_base.sql 2>&1 | grep ERROR
$P <<'SQL'
alter table auth.users add column banned_until timestamptz;
create table auth.sessions(id uuid primary key, user_id uuid, oauth_client_id uuid, not_after timestamptz);
create table auth.oauth_clients(id uuid primary key, deleted_at timestamptz, registration_type text, redirect_uris text, grant_types text, client_name text, client_type text, token_endpoint_auth_method text);
create table auth.oauth_consents(id uuid primary key default gen_random_uuid(), user_id uuid, client_id uuid, scopes text, revoked_at timestamptz);
create extension pgcrypto schema extensions;
grant usage on schema extensions to anon, authenticated, service_role;
grant execute on all functions in schema extensions to anon, authenticated, service_role;
-- Supabase default privileges: objects created in public get full rights for the API roles (migrations then revoke what must be private)
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
grant all on all tables in schema auth to service_role;
SQL
for f in $(ls supabase/migrations/*.sql | sort); do b=$(basename $f); case $b in *s27_scheduler_extensions_preflight*|*s29_pgnet_extensions_security*) continue;; esac; out=$($P -f $f 2>&1 | grep -E "ERROR|FATAL" | head -2); [ -n "$out" ] && { echo "MIGRATION FAIL $b: $out"; exit 1; }; done
for f in $(ls supabase/candidates/*.sql | sed 's|.*/r\([0-9]*\)_.*|\1 &|' | sort -n | awk -v m="$MAX_R" '$1<=m{print $2}'); do out=$($P -f $f 2>&1 | grep -E "ERROR|FATAL" | head -2); [ -n "$out" ] && { echo "CANDIDATE FAIL $(basename $f): $out"; exit 1; }; done
$PA -c "drop database if exists gm_tpl" -c "create database gm_tpl template gm" >/dev/null 2>&1 || echo TPL_FAIL
echo rebuilt
