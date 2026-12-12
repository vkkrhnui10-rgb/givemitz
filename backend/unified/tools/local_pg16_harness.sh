#!/bin/bash
# Generic: GM_UNIFIED_DIR (default: this script's backend/unified), PGSOCK (default /tmp/pg16), PGPORT (default 54329), GM_DB (default gm).
cd "${GM_UNIFIED_DIR:-$(dirname "$(readlink -f "$0")")/..}" || exit 1
export PATH=/usr/lib/postgresql/16/bin:$PATH
DB=${GM_DB:-gm}
PA="psql -h ${PGSOCK:-/tmp/pg16} -p ${PGPORT:-54329} -U postgres -v ON_ERROR_STOP=1 -q"
$PA -c "drop database if exists ${DB}_tpl" -c "drop database if exists $DB" -c "create database $DB" >/dev/null 2>&1
P="$PA -d $DB"
# Supabase API roles are cluster-wide; create them once on a fresh cluster (no-op when they exist).
$PA -d postgres -c "DO \$r\$ BEGIN IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF; IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF; IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role NOLOGIN BYPASSRLS; END IF; END \$r\$" >/dev/null
$P -f tools/local_pg16_base.sql 2>&1 | grep ERROR
$P <<'SQL'
alter table auth.users add column banned_until timestamptz;
create table auth.sessions(id uuid primary key, user_id uuid, oauth_client_id uuid, not_after timestamptz);
create table auth.oauth_clients(id uuid primary key, deleted_at timestamptz, registration_type text, redirect_uris text, grant_types text, client_name text, client_type text, token_endpoint_auth_method text);
-- Supabase's auth.oauth_consents.id has no default.
create table auth.oauth_consents(id uuid primary key, user_id uuid, client_id uuid, scopes text, revoked_at timestamptz);
create extension pgcrypto schema extensions;
grant usage on schema extensions to anon, authenticated, service_role;
grant execute on all functions in schema extensions to anon, authenticated, service_role;
-- Supabase default privileges: objects created in public get full rights for the API roles (migrations then revoke what must be private)
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
-- Like Supabase: the API roles have NO privilege on auth tables (service_role cannot SELECT auth.users); only SECURITY
-- DEFINER functions owned by postgres read them (R68). Do not add an auth grant here: it hides 42501 failures.
revoke all on all tables in schema auth from anon, authenticated, service_role;
SQL
for f in $(ls supabase/migrations/*.sql | sort); do b=$(basename $f); case $b in *s27_scheduler_extensions_preflight*|*s29_pgnet_extensions_security*) continue;; esac; out=$($P -f $f 2>&1 | grep -E "ERROR|FATAL" | head -2); [ -n "$out" ] && { echo "MIGRATION FAIL $b: $out"; exit 1; }; done
for f in $(ls supabase/candidates/*.sql | sed 's|.*/r\([0-9]*\)_.*|\1 &|' | sort -n | cut -d' ' -f2); do out=$($P -f $f 2>&1 | grep -E "ERROR|FATAL" | head -2); [ -n "$out" ] && { echo "CANDIDATE FAIL $(basename $f): $out"; exit 1; }; done
$PA -c "drop database if exists ${DB}_tpl" -c "create database ${DB}_tpl template $DB" >/dev/null 2>&1 || echo TPL_FAIL
echo rebuilt
