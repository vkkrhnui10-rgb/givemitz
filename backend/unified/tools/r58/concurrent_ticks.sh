#!/bin/bash
# R58: two scheduler ticks at the same moment never run the same automation twice. DISPOSABLE local cluster only.
# Needs a template with all candidates through R58 (TPL, default gm_tpl). Usage: PGSOCK=.. PGPORT=.. concurrent_ticks.sh
set -e
cd "$(dirname "$0")/../.."
S=${PGSOCK:-/tmp/pg16}; PT=${PGPORT:-54329}; DB=r58conc
PA="/usr/lib/postgresql/16/bin/psql -h $S -p $PT -U postgres -v ON_ERROR_STOP=1 -q"
$PA -c "drop database if exists $DB" -c "create database $DB template ${TPL:-gm_tpl}" >/dev/null
P="$PA -d $DB -At"
# Fixture: one running campaign, a "joined -> +5" rule, 120 participants joining => 120 queued bonus items.
$P >/dev/null <<'SQL'
ALTER TABLE public.campaign_runs DROP CONSTRAINT gm_free_entitlement_bounds;
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES ('c5810000-0000-4000-8000-000000000001','r58conc@example.invalid',now());
DO $$ DECLARE o uuid:='c5810000-0000-4000-8000-000000000001'; c uuid; r uuid; k int; BEGIN
 c:=public.gm_create_campaign_s39(o,'{"name":"R58 conc","org_kind":"youth","competition":"none","duration_hours":72,"start_mode":"now","tasks":[{"kind":"custom","title":"T","points":1,"repeat":"unlimited"}]}');
 r:=(public.gm_activate_free(o,c)->>'run_id')::uuid; UPDATE public.campaign_runs SET participant_limit=1000 WHERE id=r;
 PERFORM public.gm_r58_rule_save(o,c,'save','{"name":"ברוכים הבאים","trigger":"participant_joined","action":"grant_bonus","action_params":{"points":5}}');
 FOR k IN 1..120 LOOP PERFORM public.gm_enroll_idempotent(c,r,'p'||k,NULL,md5('a'||k)||md5('b'||k),md5('c'||k)||md5('d'||k),md5('e'||k)||md5('f'||k)); END LOOP;
END $$;
SQL
echo "queued: $($P -c "select count(*) from public.gm_r58_queue where status='due'")"
# Two sessions tick at the same time, 5 rounds each, 30 items per tick.
for i in 1 2; do ( for j in 1 2 3 4 5; do $P -c "select public.gm_r58_tick(30)" ; done > /tmp/r58conc_$i.log ) & done; wait
echo "tick session 1: $(tr '\n' ' ' < /tmp/r58conc_1.log | grep -oE '"done": [0-9]+' | awk '{s+=$2} END {print s}') done"
echo "tick session 2: $(tr '\n' ' ' < /tmp/r58conc_2.log | grep -oE '"done": [0-9]+' | awk '{s+=$2} END {print s}') done"
$P <<'SQL'
SELECT 'items done='||count(*) FILTER (WHERE status='done')||' due='||count(*) FILTER (WHERE status='due')||' other='||count(*) FILTER (WHERE status NOT IN ('done','due')) FROM public.gm_r58_queue;
SELECT 'runs='||count(*)||' distinct items run='||count(DISTINCT queue_id)||' failed='||count(*) FILTER (WHERE status='failed') FROM public.gm_r58_runs;
SELECT 'bonus rows='||count(*)||' profiles with more than one bonus='||(SELECT count(*) FROM (SELECT profile_id FROM public.gm_score_adjustments GROUP BY 1 HAVING count(*)>1) z) FROM public.gm_score_adjustments;
SELECT CASE WHEN (SELECT count(*) FROM public.gm_score_adjustments)=120 AND (SELECT count(*) FROM public.gm_r58_runs)=120
  AND NOT EXISTS(SELECT 1 FROM public.gm_score_adjustments GROUP BY profile_id HAVING count(*)>1) THEN 'R58_CONCURRENT_TICKS_PASS' ELSE 'R58_CONCURRENT_TICKS_FAIL' END;
SQL
$PA -c "drop database if exists $DB" >/dev/null
