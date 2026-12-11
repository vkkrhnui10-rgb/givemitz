#!/bin/bash
# Runs every tests/*_pg17.sql on a fresh copy of gm_tpl (DISPOSABLE local cluster only). Files without their own BEGIN
# ("run in an enclosing transaction") are wrapped in BEGIN ... ROLLBACK. Usage: PGSOCK=.. PGPORT=.. run_pg17_all.sh
cd "$(dirname "$0")/../.." || exit 1
P="/usr/lib/postgresql/16/bin/psql -h ${PGSOCK:-/tmp/pg16} -p ${PGPORT:-54329} -U postgres -v ON_ERROR_STOP=1 -q"
pass=0; fail=0
for t in tests/*_pg17.sql; do
  $P -c "drop database if exists w1t" -c "create database w1t template ${TPL:-gm_tpl}" >/dev/null 2>&1
  if grep -qE '^BEGIN;' "$t"; then out=$($P -d w1t -At -f "$t" 2>&1); rc=$?; how=own; else out=$(printf 'BEGIN;\n\\i %s\nROLLBACK;\n' "$t" | $P -d w1t -At 2>&1); rc=$?; how=wrapped; fi
  if [ $rc -eq 0 ]; then pass=$((pass+1)); echo " PASS $t ($how) :: $(echo "$out" | grep -oE '[A-Z0-9_ ]*PASS[A-Z0-9_]*' | tail -1)"
  else fail=$((fail+1)); echo " FAIL $t ($how) :: $(echo "$out" | grep ERROR | head -1 | cut -c1-200)"; fi
done
left=$($P -d w1t -At -c "select count(*) from public.campaigns")
$P -c "drop database if exists w1t" >/dev/null 2>&1
echo " TOTAL pass=$pass fail=$fail (campaigns left in the last copy after rollback: $left)"
