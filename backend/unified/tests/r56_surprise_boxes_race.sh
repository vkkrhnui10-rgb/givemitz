#!/bin/bash
# R56 two-session races on a DISPOSABLE local cluster only (a throwaway copy of gm_tpl, dropped at the end):
#  1. two devices open the same box at the same instant with DIFFERENT request ids -> exactly one opening (one audit row),
#     both answers carry the same content, the box points exist once.
#  2. two approvals of the same participant cross the same level at the same instant -> exactly one automatic grant.
# Usage: PGSOCK=/tmp/pg16-x PGPORT=5xxxx backend/unified/tests/r56_surprise_boxes_race.sh   (prints R56_RACE_PASS)
set -u
P="/usr/lib/postgresql/16/bin/psql -h ${PGSOCK:-/tmp/pg16} -p ${PGPORT:-54329} -U postgres -v ON_ERROR_STOP=1 -q"
DB=r56race
$P -c "drop database if exists $DB" -c "create database $DB template ${TPL:-gm_tpl}" >/dev/null 2>&1 || { echo "R56_RACE_FAIL: no template"; exit 1; }
cleanup(){ $P -c "drop database if exists $DB" >/dev/null 2>&1; }
trap cleanup EXIT
Q="$P -d $DB -At"
$Q <<'SQL' >/dev/null
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES ('c5600000-0000-4000-8000-0000000000a1','r56race@example.invalid',now());
SET ROLE service_role;
DO $s$ DECLARE o uuid:='c5600000-0000-4000-8000-0000000000a1'; c uuid; r uuid; p uuid; m uuid; b uuid; g uuid; s uuid; BEGIN
 c:=public.gm_create_campaign_s39(o,'{"name":"R56 race","org_kind":"youth","competition":"none","duration_hours":24,"start_mode":"now","tasks":[{"kind":"custom","title":"T","points":30,"repeat":"unlimited"}]}');
 SELECT id INTO m FROM public.missions WHERE campaign_id=c;
 UPDATE public.missions SET verify_mode='MANUAL' WHERE id=m;
 b:=(public.gm_r56_box_save(o,c,NULL,NULL,'{"design":"gift","title":"race","rewards":[{"kind":"points","amount":7},{"kind":"text","text":"same for both"}],"trigger":{"kind":"manual"}}')->'box'->>'id')::uuid;
 PERFORM public.gm_r56_box_save(o,c,NULL,NULL,'{"design":"gold","title":"level","rewards":[{"kind":"points","amount":1}],"trigger":{"kind":"level","value":1}}');
 r:=(public.gm_activate_free(o,c)->>'run_id')::uuid;
 p:=public.gm_enroll_with_recovery(c,r,'Racer',NULL,repeat('a',64),repeat('d',64));
 g:=(public.gm_r56_box_grant(o,c,b,p,gen_random_uuid())->>'grant_id')::uuid;
 -- two pending reports of 30 points each: either approval alone crosses level 1 (50) only together with the other one
 s:=public.gm_submit(c,r,m,p,repeat('a',64),gen_random_uuid(),1,'{"quantity":1}');
 s:=public.gm_submit(c,r,m,p,repeat('a',64),gen_random_uuid(),1,'{"quantity":1}');
 s:=public.gm_submit(c,r,m,p,repeat('a',64),gen_random_uuid(),1,'{"quantity":1}');
 PERFORM set_config('r56.dummy','1',false);
END $s$;
SQL
read C R PR G <<<"$($Q -F' ' -c "select c.id, r.id, p.id, g.id from public.campaigns c join public.campaign_runs r on r.campaign_id=c.id join public.participant_profiles p on p.campaign_id=c.id join public.gm_r56_box_grants g on g.profile_id=p.id")"
OWNER=c5600000-0000-4000-8000-0000000000a1
# approve one report first (30 points), leaving two pending: each of the two parallel approvals reaches 60 >= 50
S0=$($Q -c "select id from public.submissions where profile_id='$PR' and status='PENDING' order by created_at limit 1")
$Q -c "set role service_role; select public.gm_approve('$OWNER','$S0')" >/dev/null
mapfile -t SUBS < <($Q -c "select id from public.submissions where profile_id='$PR' and status='PENDING' order by created_at")
# 1. parallel opens with different request ids (each session waits on a shared advisory lock so they start together)
$Q -c "select pg_advisory_lock(5656)" -c "select pg_sleep(1.5)" -c "select pg_advisory_unlock(5656)" >/dev/null &
sleep 0.3
for i in 1 2; do
 $Q -c "set role service_role" -c "select pg_advisory_lock_shared(5656)" -c "select public.gm_r56_open_box('$C','$R','$PR','$(printf 'a%.0s' {1..64})','$G',gen_random_uuid())::text" > /tmp/r56race_open_$i.out 2>&1 &
done
# 2. parallel approvals of the two pending reports
for i in 0 1; do
 $Q -c "set role service_role" -c "select pg_advisory_lock_shared(5656)" -c "select public.gm_approve('$OWNER','${SUBS[$i]}')" > /tmp/r56race_appr_$i.out 2>&1 &
done
wait
OPENED=$($Q -c "select count(*) from public.audit_events where subject_id='$G' and action='box.opened'")
REPLAYED=$(grep -h '"replayed"' /tmp/r56race_open_*.out | grep -c '"replayed": true')
FRESH=$(grep -h '"replayed"' /tmp/r56race_open_*.out | grep -c '"replayed": false')
SAME=$(grep -ho '"content": \[[^]]*\]' /tmp/r56race_open_*.out | sort -u | wc -l)
POINTS=$($Q -c "select count(*) from public.gm_score_adjustments where request_id='$G'")
LEVEL=$($Q -c "select count(*) from public.gm_r56_box_grants g join public.gm_r56_boxes b on b.id=g.box_id where g.profile_id='$PR' and b.title='level'")
APPROVED=$($Q -c "select count(*) from public.submissions where profile_id='$PR' and status='APPROVED'")
echo " open: openings=$OPENED fresh=$FRESH replayed=$REPLAYED distinct_contents=$SAME box_points_rows=$POINTS"
echo " level: approved_reports=$APPROVED automatic_level_grants=$LEVEL"
cat /tmp/r56race_*.out | grep -i error && { echo "R56_RACE_FAIL: session error"; exit 1; }
rm -f /tmp/r56race_*.out
if [ "$OPENED" = 1 ] && [ "$FRESH" = 1 ] && [ "$REPLAYED" = 1 ] && [ "$SAME" = 1 ] && [ "$POINTS" = 1 ] && [ "$APPROVED" = 3 ] && [ "$LEVEL" = 1 ]; then echo R56_RACE_PASS; else echo R56_RACE_FAIL; exit 1; fi
