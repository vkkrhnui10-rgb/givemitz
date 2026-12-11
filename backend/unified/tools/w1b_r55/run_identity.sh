#!/bin/bash
# W1 round 2, R55 identity proof on a DISPOSABLE local PG16 cluster (never staging).
# Prereq: template DB gm_tpl = 46 migrations + candidates through R54, WITHOUT R55:
#   PGSOCK=/tmp/pg16-w1 PGPORT=54331 MAX_R=54 tools/local_pg16_harness_env.sh
# Usage: PGSOCK=/tmp/pg16-w1 PGPORT=54331 tools/w1b_r55/run_identity.sh
set -e; cd "$(dirname "$0")"
P="/usr/lib/postgresql/16/bin/psql -h ${PGSOCK:-/tmp/pg16} -p ${PGPORT:-54329} -U postgres -v ON_ERROR_STOP=1 -q"
R55=../../supabase/candidates/r55_scale_locks_indexes_candidate.sql
$P -c "drop database if exists w55s" -c "create database w55s template ${TPL:-gm_tpl}"
$P -d w55s -At -f seed_compare.sql | grep '^seeded'
# Variant without ties: same data, every ledger time made unique (microsecond offsets).
$P -c "drop database if exists w55u" -c "create database w55u template w55s"
$P -d w55u -c "SET session_replication_role=replica; UPDATE public.score_ledger l SET created_at=l.created_at-(x.rn*interval '1 microsecond') FROM (SELECT id,row_number() OVER (ORDER BY id) rn FROM public.score_ledger) x WHERE x.id=l.id; RESET session_replication_role;"
for v in s u; do
  for side in b a; do $P -c "drop database if exists w55${v}${side}" -c "create database w55${v}${side} template w55${v}"; done
  $P -d w55${v}a -f $R55
  echo "== data variant $v ($([ $v = s ] && echo 'ties: 3 ledger rows per instant' || echo 'no ties'))"
  echo "md5 of the four replaced functions after R55:"; $P -d w55${v}a -At -c "select p.oid::regprocedure||' '||md5(pg_get_functiondef(p.oid)) from pg_proc p where proname in ('gm_approve_batch','gm_s45_team_dashboard','gm_public_snapshot_payload','gm_public_snapshot_payload_v2') order by 1"
  $P -d w55${v}b -At -f outputs.sql > /tmp/w55_${v}_before.txt; $P -d w55${v}a -At -f outputs.sql > /tmp/w55_${v}_after.txt
  echo "outputs: $(wc -l < /tmp/w55_${v}_before.txt) (function,input) pairs; lines that differ before/after:"
  diff /tmp/w55_${v}_before.txt /tmp/w55_${v}_after.txt | grep '^[<>]' || echo "  none (IDENTICAL)"
  echo "v1 feed check before:"; $P -d w55${v}b -At -f v1_feed_check.sql
  echo "v1 feed check after:";  $P -d w55${v}a -At -f v1_feed_check.sql
  echo "v2 feed path after:";   $P -d w55${v}a -At -f v2_fallback_check.sql
  $P -d w55${v}b -At -f approve_compare.sql > /tmp/w55_${v}_appr_before.txt; $P -d w55${v}a -At -f approve_compare.sql > /tmp/w55_${v}_appr_after.txt
  echo "approve batch (results + resulting ledgers), before/after diff:"; diff /tmp/w55_${v}_appr_before.txt /tmp/w55_${v}_appr_after.txt && { echo "  IDENTICAL"; cat /tmp/w55_${v}_appr_after.txt; }
  echo "all outputs (after):"; cat /tmp/w55_${v}_after.txt
done
