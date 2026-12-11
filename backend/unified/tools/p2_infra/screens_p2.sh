#!/bin/bash
# ws-infra (phase 2, package 4): main screens with R56-R60 + R62 present, on the W5 load fixture, at 50 and at 100
# campaigns (seed_all.sql, then seed_51_100.sql). "Flat" = the shared-buffer count of one call for campaign i=7 does not
# grow when the platform doubles. DISPOSABLE local cluster only (template gm_tpl from tools/local_pg16_harness.sh).
# Usage: PGSOCK=/tmp/pg16-infra/sock PGPORT=54383 screens_p2.sh
set -e
B=/usr/lib/postgresql/16/bin; S=${PGSOCK:-/tmp/pg16}; PT=${PGPORT:-54329}; DB=gmload_p2
here=$(cd "$(dirname "$0")" && pwd); W5=$here/../w5_load
PA="$B/psql -h $S -p $PT -U postgres -v ON_ERROR_STOP=1 -q"
$PA -c "drop database if exists $DB" -c "create database $DB template gm_tpl"
P="$PA -d $DB"
$P -c "alter table public.campaign_runs drop constraint gm_free_entitlement_bounds"   # load-only: 120 participants on a free run
cd "$W5"
measure(){ # $1 label
  $P -c "vacuum analyze"
  echo "== $1: $($P -At -c "select 'campaigns='||(select count(*) from campaigns)||' profiles='||(select count(*) from participant_profiles)||' submissions='||(select count(*) from submissions)||' ledger='||(select count(*) from score_ledger)")"
  read O C R PR <<< $($P -At -F' ' -c "select o.owner_id, z.c, z.r, z.p from zz_load_map z join campaigns ca on ca.id=z.c join organizations o on o.id=ca.organization_id where z.i=7 and z.k=5")
  TOK=$(python3 -c "import hashlib;print(hashlib.md5(b'7:5').hexdigest()+hashlib.md5(b'5:7').hexdigest())")
  q=$(mktemp)
  sed -e "s#\$O#$O#g; s#\$C#$C#g; s#\$R#$R#g; s#\$PR#$PR#g; s#\$TOK#$TOK#g" "$here/screens_p2.tpl" | grep -v '^--' | while IFS='|' read -r name sql; do
    printf '%s\n' "$sql;" > $q
    lat=$($B/pgbench -h $S -p $PT -U postgres -n -c 1 -t 30 -f $q $DB 2>&1 | grep -oP 'latency average = \K[\d.]+')
    buf=$($B/psql -h $S -p $PT -U postgres -d $DB -At -c "$sql" -c "$sql" -c "$sql" -c "$sql" -c "$sql" -c "$sql" -c "$sql" -c "$sql" -c "explain (analyze, buffers) $sql" 2>/dev/null | grep -m1 -oP 'Buffers: shared \K.*' | python3 -c "import re,sys;t=sys.stdin.read();print(sum(int(x) for x in re.findall(r'(?:hit|read)=(\d+)',t)) if t.strip() else '-')")
    printf '  %-26s avg_ms=%-8s buffers=%s\n' "$name" "$lat" "$buf"
  done
  rm -f $q
}
$P -f seed_all.sql > /dev/null
$P <<'SQL'
create table public.zz_load_map as
select substr(o.owner_id::text,25)::int i, substr(pp.alias, length('משתתף ')+1)::int k, ca.id c,
  (select id from public.campaign_runs r where r.campaign_id=ca.id and r.status='ACTIVE' limit 1) r,
  (select id from public.missions m where m.campaign_id=ca.id limit 1) m, pp.id p
from public.campaigns ca join public.organizations o on o.id=ca.organization_id join public.participant_profiles pp on pp.campaign_id=ca.id;
create unique index on public.zz_load_map(i,k);
SQL
$P -f studio_seed.sql > /dev/null
measure "50 campaigns"
$P -f seed_51_100.sql > /dev/null
measure "100 campaigns"
[ -n "$KEEP" ] || $PA -c "drop database if exists $DB"
