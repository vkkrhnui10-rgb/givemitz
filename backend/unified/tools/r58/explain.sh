#!/bin/bash
# R58 EXPLAIN evidence on a DISPOSABLE local PG16 cluster: analytics cost for campaign 1 with 10, then 50, then 100 campaigns
# on the platform (120 participants each: 1,200 / 6,000 / 12,000). Cost must stay flat (per campaign, not per platform).
# Usage: PGSOCK=.. PGPORT=.. TPL=<template with R58> explain.sh > out.txt
set -e
cd "$(dirname "$0")"
S=${PGSOCK:-/tmp/pg16}; PT=${PGPORT:-54329}; DB=r58explain
PA="/usr/lib/postgresql/16/bin/psql -h $S -p $PT -U postgres -v ON_ERROR_STOP=1 -q"
$PA -c "drop database if exists $DB" -c "create database $DB template ${TPL:-gm_tpl}" >/dev/null
P="$PA -d $DB"
$P -c "alter table public.campaign_runs drop constraint gm_free_entitlement_bounds" >/dev/null
measure(){
 $P -c "vacuum analyze" >/dev/null
 echo "== platform: $($P -At -c "select count(*)||' campaigns, '||(select count(*) from participant_profiles)||' participants, '||(select count(*) from submissions)||' reports, '||(select count(*) from score_ledger)||' ledger rows' from campaigns")"
 $P -At <<'SQL'
SELECT 'campaign 1: '||(SELECT count(*) FROM participant_profiles WHERE campaign_id=c.id)||' participants, '||(SELECT count(*) FROM submissions WHERE campaign_id=c.id)||' reports' FROM campaigns c JOIN organizations o ON o.id=c.organization_id WHERE o.owner_id='d5800000-0000-4000-8000-000000000001';
DO $$ DECLARE o uuid:='d5800000-0000-4000-8000-000000000001'; c uuid; t0 timestamptz; i int; a jsonb; ms numeric; pm numeric; om numeric;
BEGIN
 SELECT ca.id INTO c FROM campaigns ca JOIN organizations og ON og.id=ca.organization_id WHERE og.owner_id=o;
 a:=gm_r58_analytics(o,c,31); -- warm
 t0:=clock_timestamp(); FOR i IN 1..20 LOOP a:=gm_r58_analytics(o,c,31); END LOOP; ms:=extract(epoch FROM clock_timestamp()-t0)*1000/20;
 t0:=clock_timestamp(); FOR i IN 1..20 LOOP a:=gm_r58_participants(o,c,'{"sort":"points","limit":50}'); END LOOP; pm:=extract(epoch FROM clock_timestamp()-t0)*1000/20;
 t0:=clock_timestamp(); FOR i IN 1..20 LOOP a:=gm_r58_org_overview(o); END LOOP; om:=extract(epoch FROM clock_timestamp()-t0)*1000/20;
 RAISE NOTICE 'avg ms over 20 calls: gm_r58_analytics=% gm_r58_participants(page 50)=% gm_r58_org_overview=%',round(ms,2),round(pm,2),round(om,2);
END $$;
SQL
 # The main pass of gm_r58_analytics and the participant page, as plain SQL for EXPLAIN (same predicates as the functions).
 $P -At <<'SQL'
\set QUIET on
SELECT ca.id AS c,(gm_r58_latest_run(ca.id)).id AS r FROM campaigns ca JOIN organizations og ON og.id=ca.organization_id WHERE og.owner_id='d5800000-0000-4000-8000-000000000001' \gset
EXPLAIN (ANALYZE,BUFFERS,COSTS OFF,TIMING OFF,SUMMARY ON)
SELECT s.profile_id,s.mission_id,s.status,(s.created_at AT TIME ZONE 'Asia/Jerusalem') lt,p.group_id
FROM submissions s JOIN participant_profiles p ON p.id=s.profile_id AND p.campaign_id=:'c'
WHERE s.run_id=:'r' AND p.archived_at IS NULL;
EXPLAIN (ANALYZE,BUFFERS,COSTS OFF,TIMING OFF,SUMMARY ON)
SELECT x.profile_id,sum(x.amount) FROM (SELECT profile_id,amount FROM score_ledger WHERE run_id=:'r' UNION ALL SELECT profile_id,delta FROM gm_score_adjustments WHERE run_id=:'r') x GROUP BY 1;
EXPLAIN (ANALYZE,BUFFERS,COSTS OFF,TIMING OFF,SUMMARY ON)
SELECT count(*) FROM participations pa JOIN participant_profiles p ON p.id=pa.profile_id AND p.campaign_id=pa.campaign_id WHERE pa.run_id=:'r' AND pa.campaign_id=:'c' AND p.archived_at IS NULL;
SQL
}
$P -v from=1 -v to=10 -f seed_r58.sql >/dev/null; measure
$P -v from=11 -v to=50 -f seed_r58.sql >/dev/null; measure
$P -v from=51 -v to=100 -f seed_r58.sql >/dev/null; measure
$PA -c "drop database if exists $DB" >/dev/null
