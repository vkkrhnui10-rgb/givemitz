#!/usr/bin/env bash
# מערכת שלמה על המחשב הזה: מסד זמני, PostgREST, כל פונקציות השרת והאתר. ראו README.md.
#   bash scripts/stack/stack.sh start | site | down (המסד נשאר) | stop | functions (הפעלה מחדש של הפונקציות בלבד)
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
export GM_STACK_DIR="${GM_STACK_DIR:-/tmp/gm-stack}" GM_STACK_HOST=gmlocal0000000000000.supabase.co
export GM_LOAD_DIR="${GM_LOAD_DIR:-/tmp/gm-load-stack}" GM_LOAD_PORT="${GM_LOAD_PORT:-54397}"
DENO="${DENO:-deno}" POSTGREST="${POSTGREST:-postgrest}" F="$ROOT/backend/unified/supabase/functions"
mkdir -p "$GM_STACK_DIR"; cd "$GM_STACK_DIR"
stop_pids() { for p in "$@"; do [ -f "$p" ] && { kill "$(cat "$p")" 2>/dev/null || true; }; rm -f "$p"; done; true; }
functions() {
  stop_pids fn-*.pid; local port=9100 map='{'
  # עותק מחוץ לתיקיית הפרויקט: שם Deno לא מחפש את החבילות ב-node_modules של האתר, כמו בשרת האמיתי
  rm -rf functions; cp -r "$F" functions
  DENO_DIR="$GM_STACK_DIR/deno" DENO_TLS_CA_STORE=system,mozilla "$DENO" cache -q --no-check --no-lock --import-map="$GM_STACK_DIR/imports.json" functions/*/index.ts
  for d in "$GM_STACK_DIR"/functions/*/; do n=$(basename "$d"); [[ $n == _* ]] && continue; port=$((port+1)); map+="\"$n\":$port,"
    env $(cat env) DENO_SERVE_ADDRESS="tcp:127.0.0.1:$port" DENO_CERT="$GM_STACK_DIR/ca.pem" DENO_DIR="$GM_STACK_DIR/deno" NO_PROXY='*' no_proxy='*' HTTPS_PROXY= HTTP_PROXY= https_proxy= http_proxy= \
      "$DENO" run -A --no-check --no-lock --import-map="$GM_STACK_DIR/imports.json" "$d/index.ts" > "fn-$n.log" 2>&1 & echo $! > "fn-$n.pid"; done
  echo "${map%,}}" > functions.json; }
case "${1:-}" in
start)
  [ -d "$GM_LOAD_DIR/data" ] || bash "$ROOT/scripts/load/db.sh" start
  export PGHOST=127.0.0.1 PGPORT=$GM_LOAD_PORT PGUSER=postgres PGDATABASE=gm_chain
  psql -Xq -v ON_ERROR_STOP=1 -f "$ROOT/scripts/stack/supabase-shape.sql"
  grep -q "$GM_STACK_HOST" /etc/hosts || echo "127.0.0.1 $GM_STACK_HOST challenges.cloudflare.com" >> /etc/hosts
  if [ ! -f cert.pem ]; then # רשות מקומית קטנה ותעודה שהיא חתמה עליה
    openssl req -x509 -newkey rsa:2048 -nodes -keyout ca.key -out ca.pem -days 30 -subj "/CN=GiveMitz local" -addext "basicConstraints=critical,CA:TRUE" 2>/dev/null
    openssl req -newkey rsa:2048 -nodes -keyout key.pem -out leaf.csr -subj "/CN=localhost" 2>/dev/null
    printf 'subjectAltName=DNS:localhost,DNS:%s,DNS:challenges.cloudflare.com\nbasicConstraints=CA:FALSE\n' "$GM_STACK_HOST" > leaf.ext
    openssl x509 -req -in leaf.csr -CA ca.pem -CAkey ca.key -CAcreateserial -days 30 -extfile leaf.ext -out cert.pem 2>/dev/null
  fi
  R() { openssl rand -hex 32; }
  [ -f secrets ] || printf 'JWT=%s\nJOB=%s\nREC=%s\nRT=%s\nPROOF=%s\n' "$(R)" "$(R)" "$(R)" "$(R)" "$(R)" > secrets; . ./secrets
  echo '{"imports":{"https://esm.sh/@supabase/supabase-js@2.57.4":"npm:@supabase/supabase-js@2.57.4"}}' > imports.json
  # הקוראים מבחוץ (טוקן הערוץ של החידון) נחתמים באותו סוד, כמו בפרויקט אמיתי
  cat > env <<X
SUPABASE_URL=https://$GM_STACK_HOST
SUPABASE_SERVICE_ROLE_KEY=$(node "$ROOT/scripts/stack/sign.mjs" "$JWT" service_role)
SUPABASE_ANON_KEY=sb_publishable_local
GIVEMITZ_PUBLISHABLE_KEY=sb_publishable_local
GIVEMITZ_ALLOWED_ORIGINS=https://localhost
GIVEMITZ_RECOVERY_DERIVATION_SECRET=$REC
GIVEMITZ_TURNSTILE_SECRET=local-turnstile
GIVEMITZ_SNAPSHOT_JOB_SECRET=$JOB
GIVEMITZ_QUIZ_RT_SECRET=$JWT
GIVEMITZ_PROOF_RETENTION_KEY=$PROOF
GIVEMITZ_ENABLE_RAFFLE_DRAWS=true
GIVEMITZ_R29_DAILY_RAFFLES_ENABLED=true
GIVEMITZ_R36_FINAL_RAFFLES_ENABLED=true
GIVEMITZ_R30_REWARD_SHOP_ENABLED=true
GIVEMITZ_R28_STUDIO_HISTORY_ENABLED=true
GIVEMITZ_R4_STUDIO_V2_SAVE_ENABLED=true
GIVEMITZ_R5_MILESTONES_ENABLED=true
GIVEMITZ_R13_STYLE_LIBRARY_ENABLED=true
GIVEMITZ_R21_RESULTS_ENABLED=true
GIVEMITZ_R33_BONUS_ENABLED=true
GIVEMITZ_R60_COMMERCE_ENABLED=true
GIVEMITZ_R60_ADMIN_ENABLED=true
GIVEMITZ_CITY_SNAPSHOTS_ENABLED=1
GIVEMITZ_ENVIRONMENT=staging
X
  cat > pgrst.conf <<X
db-uri = "postgres://postgres@127.0.0.1:$GM_LOAD_PORT/gm_chain"
db-schemas = "public"
db-anon-role = "anon"
jwt-secret = "$JWT"
server-host = "127.0.0.1"
server-port = 9000
db-pool = 10
X
  "$POSTGREST" pgrst.conf > pgrst.log 2>&1 & echo $! > pgrst.pid
  functions
  GM_STACK_JWT=$JWT GM_STACK_JOB_SECRET=$JOB GM_STACK_PGRST=9000 GM_STACK_FUNCTIONS="$(cat functions.json)" GM_STACK_SITE_DIR="$GM_STACK_DIR/site" \
    node "$ROOT/scripts/stack/gateway.mjs" > gateway.log 2>&1 & echo $! > gateway.pid
  for i in $(seq 1 60); do n=0; for p in $(tr -dc '0-9,\n' < functions.json | tr ',' ' '); do (echo > /dev/tcp/127.0.0.1/$p) 2>/dev/null && n=$((n+1)); done; [ $n -ge 13 ] && break; sleep 1; done
  echo "פונקציות פעילות: $n. האתר: https://localhost"
  ;;
site) # בונה את האתר מול השרת המקומי, עם אותן יכולות שפתוחות ב-staging
  . /dev/stdin <<< "$(grep VITE_GM_ACCEPTED_EXTRA "$ROOT/.env.staging")"
  cd "$ROOT"; VITE_GM_SUPABASE_URL="https://$GM_STACK_HOST" VITE_GM_PUBLISHABLE_KEY=sb_publishable_local VITE_GM_TURNSTILE_SITE_KEY=0x4AAAAAAALOCALTEST VITE_GM_ACCEPTED=quiz-live,extras,schools VITE_GM_ACCEPTED_EXTRA="$VITE_GM_ACCEPTED_EXTRA,account-deletion" npx vite build --outDir "$GM_STACK_DIR/site" --emptyOutDir 2>&1 | tail -1 ;;
functions) functions ;;
down) stop_pids fn-*.pid pgrst.pid gateway.pid ;;
stop) stop_pids fn-*.pid pgrst.pid gateway.pid; bash "$ROOT/scripts/load/db.sh" stop ;;
*) echo "שימוש: stack.sh start|site|functions|stop"; exit 2 ;;
esac
