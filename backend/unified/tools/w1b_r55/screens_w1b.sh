#!/bin/bash
# W1 round 2: W5's main-screen measurement (tools/w5_load/screens.tpl, campaign i=7, participant k=5) on a DISPOSABLE
# local PG16 DB. Per screen: mean of 30 warm calls (pgbench, one connection), and shared buffers of one call made after
# 8 warm calls on one connection (generic plans, what a pooled connection uses), from EXPLAIN (ANALYZE, BUFFERS).
# Usage: PGSOCK=/tmp/pg16-w1 PGPORT=54331 screens_w1b.sh <db>
B=/usr/lib/postgresql/16/bin; S=${PGSOCK:-/tmp/pg16}; PT=${PGPORT:-54329}; DB=$1
P="$B/psql -h $S -p $PT -U postgres -d $DB -At"
W5=$(cd "$(dirname "$0")/../w5_load" && pwd)
read O C R PR <<< $($P -F' ' -c "select o.owner_id, z.c, z.r, z.p from zz_load_map z join campaigns ca on ca.id=z.c join organizations o on o.id=ca.organization_id where z.i=7 and z.k=5")
G=$($P -c "select id from campaign_groups where campaign_id='$C' order by created_at limit 1")
TOK=$(python3 -c "import hashlib;print(hashlib.md5(b'7:5').hexdigest()+hashlib.md5(b'5:7').hexdigest())")
q=$(mktemp)
sed -e "s#\$O#$O#g; s#\$C#$C#g; s#\$R#$R#g; s#\$PR#$PR#g; s#\$G#$G#g; s#\$TOK#$TOK#g" "$W5/screens.tpl" | grep -v '^--' | while IFS='|' read -r name sql; do
  printf '%s\n' "$sql;" > $q
  lat=$($B/pgbench -h $S -p $PT -U postgres -n -c 1 -t 30 -f $q $DB 2>&1 | grep -oP 'latency average = \K[\d.]+')
  buf=$($P -c "$sql" -c "$sql" -c "$sql" -c "$sql" -c "$sql" -c "$sql" -c "$sql" -c "$sql" -c "explain (analyze, buffers) $sql" 2>/dev/null | grep -m1 -oP 'Buffers: shared \K.*' | python3 -c "import re,sys;t=sys.stdin.read();print(sum(int(x) for x in re.findall(r'(?:hit|read)=(\d+)',t)) if t.strip() else '-')")
  printf '%-22s avg_ms=%-8s buffers=%s\n' "$name" "$lat" "$buf"
done
rm -f $q
