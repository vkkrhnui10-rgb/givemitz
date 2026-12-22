#!/usr/bin/env bash
# מסד זמני למבחני העומס: Postgres 16 מקומי, על 127.0.0.1 בלבד, עם כל המיגרציות וכל המועמדים (דרך scripts/sql-chain.sh).
# אין כאן שום סוד ושום חיבור לשרת אמיתי. המסד חי בתיקייה זמנית עד "stop".
#
#   bash scripts/load/db.sh start   # מרים אשכול, מחיל את השרשרת המלאה, מדפיס את משתני החיבור
#   bash scripts/load/db.sh stop    # עוצר ומוחק את האשכול
#
# המסד: gm_chain (השם ש-sql-chain.sh יוצר). pg_stat_statements פעיל (track=all), כדי למדוד גם שאילתות בתוך פונקציות.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
DIR="${GM_LOAD_DIR:-${TMPDIR:-/tmp}/gm-load-db}"
PORT="${GM_LOAD_PORT:-54398}"
if [ -z "${PG_BIN:-}" ]; then
  for d in /usr/lib/postgresql/16/bin /usr/local/opt/postgresql@16/bin /opt/homebrew/opt/postgresql@16/bin; do [ -x "$d/initdb" ] && PG_BIN="$d" && break; done
fi
[ -n "${PG_BIN:-}" ] || { echo "לא נמצא Postgres 16 (PG_BIN)"; exit 2; }
AS=(); [ "$(id -u)" = 0 ] && AS=(runuser -u postgres --)

case "${1:-}" in
  start)
    [ -d "$DIR/data" ] && { echo "כבר קיים: $DIR (הריצו stop קודם)"; exit 2; }
    mkdir -p "$DIR"; [ "$(id -u)" = 0 ] && chown postgres "$DIR"
    "${AS[@]}" "$PG_BIN/initdb" -D "$DIR/data" -U postgres -A trust --no-sync -E UTF8 --locale=C >"$DIR/initdb.log" 2>&1
    "${AS[@]}" "$PG_BIN/pg_ctl" -D "$DIR/data" -l "$DIR/pg.log" -w -o "-c listen_addresses=127.0.0.1 -p $PORT -k $DIR -c fsync=off -c synchronous_commit=off -c full_page_writes=off -c max_connections=200 -c shared_preload_libraries=pg_stat_statements -c pg_stat_statements.track=all -c pg_stat_statements.max=10000" start >/dev/null
    SQL_CHAIN_HOST=127.0.0.1 SQL_CHAIN_PORT="$PORT" bash "$ROOT/scripts/sql-chain.sh" > "$DIR/chain.log" 2>&1 || { tail -20 "$DIR/chain.log"; exit 1; }
    psql -X -q -h 127.0.0.1 -p "$PORT" -U postgres -d gm_chain -c "create extension if not exists pg_stat_statements"
    grep -E "^מיגרציות:" "$DIR/chain.log"
    echo "PGHOST=127.0.0.1 PGPORT=$PORT PGUSER=postgres PGDATABASE=gm_chain"
    ;;
  stop)
    [ -d "$DIR/data" ] && "${AS[@]}" "$PG_BIN/pg_ctl" -D "$DIR/data" -m immediate stop >/dev/null 2>&1 || true
    # מוחקים רק תיקייה שהסקריפט הזה יצר: שם שמתחיל ב-gm-load, עם data או initdb.log בפנים
    case "$(basename -- "$DIR")" in gm-load*) ;; *) echo "מסרב למחוק $DIR: השם לא מתחיל ב-gm-load"; exit 2;; esac
    [ -f "$DIR/initdb.log" ] || { echo "מסרב למחוק $DIR: זו לא תיקייה של db.sh"; exit 2; }
    rm -rf -- "$DIR"; echo "נמחק: $DIR"
    ;;
  *) echo "שימוש: bash scripts/load/db.sh start|stop"; exit 2;;
esac
