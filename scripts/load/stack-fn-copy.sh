#!/usr/bin/env bash
# ניסוי לפני/אחרי (חלק 8): עותק נוסף של campaign-api מהמערכת המקומית, על פורט משלו (9200-9299), עם הגדרה אחת שונה.
# לא נוגע בפונקציות שהמערכת מריצה ולא בשער. אותו קוד בדיוק ($GM_STACK_DIR/functions) ואותו קובץ הגדרות; שום ערך לא מודפס.
#
#   bash scripts/load/stack-fn-copy.sh start 9291 GIVEMITZ_R62_RATE_LIMIT=memory
#   GM_LOAD_FN_PORT=9291 node scripts/load/stack-capacity.mjs report 20 10,25
#   bash scripts/load/stack-fn-copy.sh stop 9291
set -euo pipefail
S="${GM_STACK_DIR:-/tmp/gm-stack}" DENO="${DENO:-/opt/gmtools/deno}" CMD="${1:-}" PORT="${2:-}"
[[ "$PORT" =~ ^92[0-9][0-9]$ ]] || { echo "פורט 9200-9299 בלבד"; exit 2; }
PID="/tmp/gm-load-8-fn-$PORT.pid"
case "$CMD" in
  start)
    shift 2
    for kv in "$@"; do [[ "$kv" =~ ^GIVEMITZ_[A-Z0-9_]+=[a-z]*$ ]] || { echo "רק הגדרות GIVEMITZ_ עם ערך פשוט: $kv"; exit 2; }; done
    cd "$S"
    env $(cat env) "$@" DENO_SERVE_ADDRESS="tcp:127.0.0.1:$PORT" DENO_CERT="$S/ca.pem" DENO_DIR="$S/deno" NO_PROXY='*' no_proxy='*' HTTPS_PROXY= HTTP_PROXY= https_proxy= http_proxy= \
      "$DENO" run -A --no-check --no-lock --import-map="$S/imports.json" "$S/functions/campaign-api/index.ts" > "/tmp/gm-load-8-fn-$PORT.log" 2>&1 &
    echo $! > "$PID"
    for _ in $(seq 1 60); do curl -s -o /dev/null --noproxy '*' "http://127.0.0.1:$PORT/" && { echo "עלה על $PORT"; exit 0; }; sleep 0.5; done
    echo "לא עלה"; tail -5 "/tmp/gm-load-8-fn-$PORT.log"; exit 1 ;;
  stop)
    if [ -f "$PID" ]; then P="$(cat "$PID")"; kill "$P" 2>/dev/null || true
      for _ in $(seq 1 20); do kill -0 "$P" 2>/dev/null || break; sleep 0.25; done; kill -9 "$P" 2>/dev/null || true; fi
    rm -f "$PID"; echo "נעצר $PORT" ;;
  *) echo "start|stop <port> [GIVEMITZ_X=value]"; exit 2 ;;
esac
