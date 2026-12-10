#!/bin/bash
# W5 local load test (PG16, never staging). Prereq: cluster on /tmp/pg16-w5:54335 with roles anon/authenticated/service_role,
# and template DB gm_tpl built by:  PGSOCK=/tmp/pg16-w5 PGPORT=54335 MAX_R=51 ../local_pg16_harness_env.sh
# Run from this folder:  ./bench_sequence.sh base ;  ./bench_sequence.sh proto approve_batch_w5proto.sql snap_v1_w5proto.sql ...
# Screens (EXPLAIN ANALYZE BUFFERS of each main screen, generic plans):  ./gen_screens.sh gmload_base > screens.sql; DB=gmload_base ./run_screens.sh out_dir
# Usage: bench_sequence.sh <label> [prototype.sql ...]   (throwaway DB gmload_<label> on the W5 cluster only)
set -e
L=$1; shift; B=/usr/lib/postgresql/16/bin; DB=gmload_$L; out=seq_$L; mkdir -p $out
PA="$B/psql -h /tmp/pg16-w5 -p 54335 -U postgres -v ON_ERROR_STOP=1 -q"
$PA -c "drop database if exists $DB" -c "create database $DB template gm_tpl"
P="$PA -d $DB"
$P -c "alter table public.campaign_runs drop constraint gm_free_entitlement_bounds"   # load-only: allow 120 participants on a free run
s=$(date +%s); $P -f seed_all.sql > $out/seed.log 2>&1; echo "seed_s=$(( $(date +%s)-s ))" > $out/summary.txt
$P <<'SQL'
create table public.zz_load_map as
select substr(o.owner_id::text,25)::int i, substr(pp.alias, length('משתתף ')+1)::int k, ca.id c,
  (select id from public.campaign_runs r where r.campaign_id=ca.id and r.status='ACTIVE' limit 1) r,
  (select id from public.missions m where m.campaign_id=ca.id limit 1) m, pp.id p
from public.campaigns ca join public.organizations o on o.id=ca.organization_id join public.participant_profiles pp on pp.campaign_id=ca.id;
create unique index on public.zz_load_map(i,k);
SQL
$P -f studio_seed.sql >/dev/null
for f in "$@"; do $P -f $f >/dev/null; echo "prototype $f" >> $out/summary.txt; done
$P -c "vacuum analyze"
$P -At -c "select 'data campaigns='||(select count(*) from campaigns)||' profiles='||(select count(*) from participant_profiles)||' submissions='||(select count(*) from submissions)||' ledger='||(select count(*) from score_ledger)" >> $out/summary.txt
run(){ n=$1; c=$2; t=$3; shift 3; a0=$($P -At -c "select count(*) from submissions where status='APPROVED'"); $B/pgbench -h /tmp/pg16-w5 -p 54335 -U postgres -n -c $c -j $([ $c -ge 4 ] && echo 4 || echo $c) -T $t "$@" $DB > $out/$n.txt 2>&1 || true
  echo "$n c=$c T=$t $(grep -oP 'number of transactions actually processed: \K\d+' $out/$n.txt) tx, failed=$(grep -oP 'number of failed transactions: \K\d+' $out/$n.txt), aborted_clients=$(grep -c 'aborted in command' $out/$n.txt), lat_avg_ms=$(grep -oP 'latency average = \K[\d.]+' $out/$n.txt | head -1), tps=$(grep -oP 'tps = \K[\d.]+' $out/$n.txt | head -1), approvals=$(( $($P -At -c "select count(*) from submissions where status='APPROVED'") - a0 ))" >> $out/summary.txt; }
run submit 16 20 -f submit.pgb
run queue 16 15 -f queue.pgb
run snapshot 16 15 -f snapshot.pgb
run progress 16 15 -f progress.pgb
run dashboard 16 15 -f dashboard.pgb
run approve_same_campaign 4 5 -f approve_same.pgb
run approve_random 16 10 -f approve.pgb
run approve_distinct_c1 1 3 -f approve_distinct.pgb
run approve_distinct 16 3 -f approve_distinct.pgb
$P -c "vacuum analyze"
run mixed 16 30 -r -f submit.pgb@80 -f queue.pgb@6 -f approve.pgb@4 -f snapshot.pgb@2 -f progress.pgb@8
$P -At -c "select 'data after: submissions='||(select count(*) from submissions)||' pending='||(select count(*) from submissions where status='PENDING')||' ledger='||(select count(*) from score_ledger)" >> $out/summary.txt
cat $out/summary.txt
