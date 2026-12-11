#!/bin/bash
# Review P2-R1-07: average gm_approve latency (pgbench, one approval per transaction, COMMIT included) on a 20,000-row ledger.
# Scenarios: S0 no boxes; S1 one unmet campaign_points box; S2 one unmet group_goal box; S3 a reached campaign_points box.
# Usage: PGSOCK=.. PGPORT=.. TPL=<template db with the candidates to measure> LABEL=before|after perf_goal_run.sh
# DISPOSABLE local cluster only: builds perf_<label>_seed from $TPL, and one copy per scenario; drops them all at the end.
set -u
BIN=/usr/lib/postgresql/16/bin
P="$BIN/psql -h ${PGSOCK} -p ${PGPORT} -U postgres -v ON_ERROR_STOP=1 -q"
L=${LABEL:-x}; SEED=perf_${L}_seed; HERE=$(dirname "$(readlink -f "$0")")
$P -c "drop database if exists $SEED" -c "create database $SEED template ${TPL}" >/dev/null
start=$(date +%s); $P -d $SEED -f "$HERE/perf_goal_seed.sql" | tail -1; echo " seed took $(( $(date +%s)-start ))s"
OWNER=c5600000-0000-4000-8000-0000000000c1
cat > /tmp/perf_goal_$L.pgb <<PGB
WITH x AS (DELETE FROM public.perf_q WHERE id=(SELECT id FROM public.perf_q ORDER BY n LIMIT 1 FOR UPDATE SKIP LOCKED) RETURNING id)
SELECT public.gm_approve('$OWNER',(SELECT id FROM x));
PGB
for S in S0 S1 S2 S3; do
 DB=perf_${L}_${S,,}
 $P -c "drop database if exists $DB" -c "create database $DB template $SEED" >/dev/null
 case $S in
  S1) BOX='{"design":"gold","title":"camp","rewards":[{"kind":"text","text":"x"}],"trigger":{"kind":"campaign_points","value":100000000}}';;
  S2) BOX='{"design":"gold","title":"grp","rewards":[{"kind":"text","text":"x"}],"trigger":{"kind":"group_goal","value":100000000}}';;
  S3) BOX='{"design":"gold","title":"done","rewards":[{"kind":"text","text":"x"}],"trigger":{"kind":"campaign_points","value":1000}}';;
  *) BOX='';;
 esac
 [ -n "$BOX" ] && $P -d $DB -c "set role service_role" -c "select public.gm_r56_box_save('$OWNER',(select id from public.campaigns where name='perf'),null,null,'$BOX')" >/dev/null
 [ "$S" = S3 ] && $P -d $DB -c "select public.gm_r58_tick(1000)" -c "select public.gm_r58_tick(1000)" -c "select public.gm_r58_tick(1000)" >/dev/null 2>&1
 $P -d $DB -c "vacuum analyze" >/dev/null
 LAT=$($BIN/pgbench -h ${PGSOCK} -p ${PGPORT} -U postgres -n -c 1 -t 300 -f /tmp/perf_goal_$L.pgb $DB 2>&1 | grep -E "latency average" | grep -oE '[0-9.]+ ms')
 LEFT=$($P -d $DB -At -c "select count(*) from public.perf_q")
 echo " $L $S avg gm_approve latency (300 approvals, commit included) = $LAT (pending left $LEFT)"
 $P -c "drop database if exists $DB" >/dev/null
done
$P -c "drop database if exists $SEED" >/dev/null; rm -f /tmp/perf_goal_$L.pgb
