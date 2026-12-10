#!/bin/bash
# For each screen query: (1) mean latency of 30 warm calls, (2) auto_explain (analyze, buffers) of all nested statements.
B=/usr/lib/postgresql/16/bin; P="$B/psql -h /tmp/pg16-w5 -p 54335 -U postgres -d ${DB:-gmload} -At"
out=${1:-screens_out}; mkdir -p $out
grep -v '^--' screens.sql | while IFS='|' read -r name sql; do
  printf '%s\n' "\\set ON_ERROR_STOP 1" "$sql;" > /tmp/w5q.sql
  $B/pgbench -h /tmp/pg16-w5 -p 54335 -U postgres -n -c 1 -t 30 -f /tmp/w5q.sql ${DB:-gmload} > $out/$name.bench 2>&1
  lat=$(grep -oP 'latency average = \K[\d.]+' $out/$name.bench); fail=$(grep -oP 'number of failed transactions: \K\d+' $out/$name.bench)
  bytes=$($P -c "$sql" 2>&1 | tail -1)
  : > /tmp/pg16-w5/log.txt
  # 8 warm calls first: PL/pgSQL switches to generic plans after 5 runs, which is what a pooled connection sees.
  $P -c "LOAD 'auto_explain'" -c "SET auto_explain.log_nested_statements=on" -c "SET auto_explain.log_analyze=on" -c "SET auto_explain.log_buffers=on" -c "$sql" -c "$sql" -c "$sql" -c "$sql" -c "$sql" -c "$sql" -c "$sql" -c "$sql" -c "SET auto_explain.log_min_duration=0" -c "$sql" >/dev/null 2>&1
  cp /tmp/pg16-w5/log.txt $out/$name.plans.log
  echo "$name|avg_ms=$lat|failed=$fail|bytes=$bytes"
done
