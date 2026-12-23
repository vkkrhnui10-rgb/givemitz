#!/usr/bin/env bash
# מרים את המסד הזמני: חדש אם אין, ואותו מסד עם הנתונים שלו אם הוא רק נעצר.
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
(echo > "/dev/tcp/127.0.0.1/$GM_LOAD_PORT") 2>/dev/null && exit 0
[ -d "$GM_LOAD_DIR/data" ] || exec bash "$HERE/load/db.sh" start
BIN=$(dirname "$(ls /usr/lib/postgresql/*/bin/pg_ctl | tail -1)"); rm -f "$GM_LOAD_DIR/data/postmaster.pid"
as() { if [ "$(id -u)" = 0 ]; then su postgres -s /bin/bash -c "$1"; else bash -c "$1"; fi; }
as "$BIN/pg_ctl -D $GM_LOAD_DIR/data -l $GM_LOAD_DIR/pg.log -w -o '-c listen_addresses=127.0.0.1 -p $GM_LOAD_PORT -k $GM_LOAD_DIR -c fsync=off -c synchronous_commit=off -c full_page_writes=off -c max_connections=200 -c shared_preload_libraries=pg_stat_statements' start" >/dev/null
