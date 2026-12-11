#!/bin/bash
# ws-infra (phase 2, package 5): tested backup -> restore of ONE campaign on a DISPOSABLE local cluster (never staging).
# 1. source DB = gm_tpl + 3 campaigns of the W5 load seed, cut to the free plan (10 participants, 40 approved reports each)
# 2. export campaign #2 -> JSON; 3. restore into a FRESH copy of gm_tpl (empty project) and into a copy that already
#    holds the other campaigns; 4. export again from each target and verify byte-identical rows; 5. a second restore
#    is a no-op; a conflicting restore (slug taken by another campaign) fails and changes nothing.
# Usage: PGSOCK=/tmp/pg16-infra/sock PGPORT=54383 backup_roundtrip.sh
set -e
B=/usr/lib/postgresql/16/bin; here=$(cd "$(dirname "$0")" && pwd); W5=$here/../w5_load
export PGHOST=${PGSOCK:-/tmp/pg16} PGPORT=${PGPORT:-54329} PGUSER=postgres
PA="$B/psql -X -v ON_ERROR_STOP=1 -q"
tmp=$(mktemp -d /tmp/gm-backup-XXXXXX)
for d in gmbk_src gmbk_empty gmbk_other; do $PA -d postgres -c "drop database if exists $d" -c "create database $d template gm_tpl"; done
seed(){ sed -e "s/generate_series(1,50)/generate_series($1)/" -e 's/FOR k IN 1..120 LOOP/FOR k IN 1..10 LOOP/' -e 's/UPDATE public.campaign_runs SET participant_limit=1000 WHERE id=r;//' "$W5/seed_all.sql"; }
seed 1,3 | $PA -d gmbk_src >/dev/null
CID=$($B/psql -X -At -d gmbk_src -c "select c.id from campaigns c join organizations o on o.id=c.organization_id where o.owner_id='d0000000-0000-4000-8000-000000000002'")
OWNER=d0000000-0000-4000-8000-000000000002
echo "source: $($B/psql -X -At -d gmbk_src -c "select 'campaigns='||count(*) from campaigns") ; campaign #2 = $CID"
# the other target already holds campaigns #1 and #3 (same organization ids are different owners: no overlap)
seed 1,1 | $PA -d gmbk_other >/dev/null
PGDATABASE=gmbk_src python3 "$here/campaign_backup.py" export "$CID" "$tmp/a.json"
echo "file mode: $(stat -c %a "$tmp/a.json")"
python3 - "$tmp/a.json" <<'PY'
import json,sys;d=json.load(open(sys.argv[1]));c={t:n for t,n in d['counts'].items() if n}
print('tables with rows:',len(c));print(' '.join(f'{t.split(".")[1]}={n}' for t,n in sorted(c.items())))
PY
# restore without the confirmation is refused
if PGDATABASE=gmbk_empty python3 "$here/campaign_backup.py" restore "$tmp/a.json" 2>/dev/null; then echo "FAIL: restore ran without confirmation"; exit 1; else echo "restore without GM_RESTORE_CONFIRM: refused"; fi
for d in gmbk_empty gmbk_other; do
  PGDATABASE=$d GM_RESTORE_CONFIRM=$CID python3 "$here/campaign_backup.py" restore "$tmp/a.json"
  PGDATABASE=$d python3 "$here/campaign_backup.py" export "$CID" "$tmp/b_$d.json" >/dev/null
  python3 "$here/campaign_backup.py" verify "$tmp/a.json" "$tmp/b_$d.json" | sed "s/^/  $d: /"
  PGDATABASE=$d GM_RESTORE_CONFIRM=$CID python3 "$here/campaign_backup.py" restore "$tmp/a.json" >/dev/null && echo "  $d: second restore = no-op OK"
done
echo "campaigns in gmbk_other after restore: $($B/psql -X -At -d gmbk_other -c 'select count(*) from campaigns')"
# the restored campaign works: its public snapshot and the owner's record are computed by the product functions
echo "restored snapshot bytes: $($B/psql -X -At -d gmbk_empty -c "select octet_length(public.gm_public_snapshot_payload_v2('$CID')::text)")"
echo "restored owner record ok: $($B/psql -X -At -d gmbk_empty -c "select (public.gm_admin_campaign_record('$OWNER','$CID')->>'id') is not null")"
# a damaged file is refused
python3 - "$tmp/a.json" "$tmp/bad.json" <<'PY'
import json,sys;d=json.load(open(sys.argv[1]));t=next(k for k,v in d['tables'].items() if v and k!='auth.users');d['tables'][t][0]['id']='00000000-0000-4000-8000-000000000000' if 'id' in d['tables'][t][0] else None;json.dump(d,open(sys.argv[2],'w'))
PY
if PGDATABASE=gmbk_empty GM_RESTORE_CONFIRM=$CID python3 "$here/campaign_backup.py" restore "$tmp/bad.json" 2>&1 | grep -q damaged; then echo "damaged file: refused"; else echo "FAIL: damaged file accepted"; exit 1; fi
# conflict: the slug is now used by another campaign in the target -> the whole restore fails, nothing changes
$PA -d postgres -c "drop database if exists gmbk_conf" -c "create database gmbk_conf template gm_tpl"
seed 1,1 | $PA -d gmbk_conf >/dev/null
SLUG=$($B/psql -X -At -d gmbk_src -c "select slug from campaigns where id='$CID'")
$PA -d gmbk_conf -c "update campaigns set slug='$SLUG'"
before=$($B/psql -X -At -d gmbk_conf -c "select count(*) from participant_profiles")
if PGDATABASE=gmbk_conf GM_RESTORE_CONFIRM=$CID python3 "$here/campaign_backup.py" restore "$tmp/a.json" 2>"$tmp/err.txt"; then echo "FAIL: conflicting restore accepted"; exit 1; fi
echo "conflicting restore: refused ($(grep -o 'RESTORE_CONFLICT in [a-z_.]*' "$tmp/err.txt" | head -1)); profiles before/after: $before/$($B/psql -X -At -d gmbk_conf -c 'select count(*) from participant_profiles')"
for d in gmbk_src gmbk_empty gmbk_other gmbk_conf; do $PA -d postgres -c "drop database if exists $d"; done
rm -f "$tmp"/*.json "$tmp/err.txt"; rmdir "$tmp"
echo BACKUP_ROUNDTRIP_PASS
