#!/bin/bash
# Review P2-R1-07 race on a DISPOSABLE local cluster only (a throwaway copy of gm_tpl, dropped at the end):
# 8 sessions approve 400 reports in batches (one transaction per batch, real COMMITs, so the deferred totals trigger runs as in
# production) while a 9th session adds a campaign-wide goal box and a group goal box in the middle. Afterwards the running totals
# must equal the ledger exactly (no lost update, no double count) and one tick gives the goal boxes to everyone in scope, once.
# Usage: PGSOCK=/tmp/pg16-x PGPORT=5xxxx backend/unified/tests/r56_goal_totals_race.sh   (prints R56_GOAL_RACE_PASS)
set -u
P="/usr/lib/postgresql/16/bin/psql -h ${PGSOCK:-/tmp/pg16} -p ${PGPORT:-54329} -U postgres -v ON_ERROR_STOP=1 -q"
DB=r56goalrace
TMP=$(mktemp -d /tmp/r56goal.XXXXXX)
$P -c "drop database if exists $DB" -c "create database $DB template ${TPL:-gm_tpl}" >/dev/null 2>&1 || { echo "R56_GOAL_RACE_FAIL: no template"; exit 1; }
cleanup(){ $P -c "drop database if exists $DB" >/dev/null 2>&1; rm -f "$TMP"/*.sql "$TMP"/*.out; rmdir "$TMP"; }
trap cleanup EXIT
Q="$P -d $DB -At"
OWNER=c5600000-0000-4000-8000-0000000000b1
$Q <<SQL >/dev/null
ALTER TABLE public.campaign_runs DROP CONSTRAINT gm_free_entitlement_bounds;
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES ('$OWNER','r56goal@example.invalid',now());
SET ROLE service_role;
DO \$s\$ DECLARE o uuid:='$OWNER'; c uuid; r uuid; p uuid; m uuid; g uuid[]; k int; i int; BEGIN
 c:=public.gm_create_campaign_s39(o,'{"name":"R56 goal race","org_kind":"youth","competition":"group","duration_hours":72,"start_mode":"now","groups":[{"name":"A","color":"sky"},{"name":"B","color":"sun"}],"tasks":[{"kind":"custom","title":"T","points":10,"repeat":"unlimited"}]}');
 SELECT id INTO m FROM public.missions WHERE campaign_id=c; UPDATE public.missions SET verify_mode='MANUAL' WHERE id=m;
 SELECT array_agg(id ORDER BY name) INTO g FROM public.campaign_groups WHERE campaign_id=c;
 r:=(public.gm_activate_free(o,c)->>'run_id')::uuid;
 UPDATE public.campaign_runs SET participant_limit=1000 WHERE id=r;
 FOR k IN 1..40 LOOP
  p:=public.gm_enroll_with_recovery(c,r,'Racer '||k,g[1+(k%2)],lpad(to_hex(k),64,'0'),lpad(to_hex(k+1000),64,'0'));
  FOR i IN 1..10 LOOP PERFORM public.gm_submit(c,r,m,p,lpad(to_hex(k),64,'0'),gen_random_uuid(),1,'{"quantity":1}'); END LOOP;
 END LOOP;
END \$s\$;
SQL
read C R <<<"$($Q -F' ' -c "select c.id, r.id from public.campaigns c join public.campaign_runs r on r.campaign_id=c.id where c.name='R56 goal race'")"
mapfile -t SUBS < <($Q -c "select id from public.submissions where campaign_id='$C' and status='PENDING' order by random()")
echo " pending reports: ${#SUBS[@]}"
# 8 sessions, batches of 5 (one COMMIT per batch)
for s in 0 1 2 3 4 5 6 7; do
 { echo "set role service_role;"; for ((b=s*5; b<${#SUBS[@]}; b+=40)); do echo "select public.gm_approve_batch('$OWNER',array['${SUBS[$b]}','${SUBS[$b+1]}','${SUBS[$b+2]}','${SUBS[$b+3]}','${SUBS[$b+4]}']::uuid[]);"; echo "select pg_sleep(0.02);"; done; } > "$TMP/s$s.sql"
done
for s in 0 1 2 3 4 5 6 7; do $Q -f "$TMP/s$s.sql" > "$TMP/s$s.out" 2>&1 & done
sleep 0.15
MID=$($Q -c "select count(*) from public.submissions where campaign_id='$C' and status='APPROVED'")
# the goal boxes arrive while approvals are committing (threshold 2000 of the final 4000; group goal 1500 of 2000 per group)
$Q -c "set role service_role" -c "select public.gm_r56_box_save('$OWNER','$C',null,null,'{\"design\":\"festive\",\"title\":\"Goal\",\"rewards\":[{\"kind\":\"text\",\"text\":\"יחד\"}],\"trigger\":{\"kind\":\"campaign_points\",\"value\":2000}}')" > "$TMP/box1.out" 2>&1
sleep 0.1
$Q -c "set role service_role" -c "select public.gm_r56_box_save('$OWNER','$C',null,null,'{\"design\":\"gold\",\"title\":\"Group\",\"rewards\":[{\"kind\":\"text\",\"text\":\"קבוצה\"}],\"trigger\":{\"kind\":\"group_goal\",\"value\":1500}}')" > "$TMP/box2.out" 2>&1
wait
APPROVED=$($Q -c "select count(*) from public.submissions where campaign_id='$C' and status='APPROVED'")
CHECK=$($Q -c "select (t.total=(select coalesce(sum(amount),0) from public.score_ledger where run_id='$R'))::text||' '||t.total||' '||
 (select bool_and((t.groups->>x.gid::text)::bigint=x.s) from (select group_id gid,sum(amount) s from public.score_ledger where run_id='$R' group by 1) x)::text
 from public.gm_r56_run_totals t where t.run_id='$R'")
REACHED=$($Q -c "select count(*) from public.gm_r56_goal_reached where run_id='$R'")
$Q -c "select public.gm_r58_tick(200)" >/dev/null
$Q -c "select public.gm_r58_tick(200)" >/dev/null
GOAL=$($Q -c "select count(*)||'/'||count(distinct profile_id) from public.gm_r56_box_grants g join public.gm_r56_boxes b on b.id=g.box_id where b.title='Goal' and g.run_id='$R'")
GROUP=$($Q -c "select count(*)||'/'||count(distinct profile_id) from public.gm_r56_box_grants g join public.gm_r56_boxes b on b.id=g.box_id where b.title='Group' and g.run_id='$R'")
echo " approved when the first goal box was saved: $MID/400"
echo " approved=$APPROVED totals_match_ledger total groups_match = $CHECK ; reached rows=$REACHED ; Goal grants/distinct=$GOAL ; Group grants/distinct=$GROUP"
if grep -qi error "$TMP"/*.out; then grep -hi error "$TMP"/*.out | head -3; echo "R56_GOAL_RACE_FAIL: session error"; exit 1; fi
if [ "$APPROVED" = 400 ] && [[ "$CHECK" == "true 4000 true" ]] && [ "$REACHED" = 3 ] && [ "$GOAL" = 40/40 ] && [ "$GROUP" = 40/40 ]; then echo "R56_GOAL_RACE_PASS"; else echo "R56_GOAL_RACE_FAIL"; exit 1; fi
