#!/usr/bin/env bash
# שרשרת SQL על Postgres 16 זמני: כל המיגרציות, אחר כך כל הקבצים המועמדים, ואז כל בדיקה ב-candidates/tests.
# אין כאן שום סוד ושום חיבור לשרת אמיתי. המסד נמחק בסוף.
#
# שימוש מקומי:   bash scripts/sql-chain.sh
#   מרים אשכול Postgres 16 זמני בתיקייה זמנית (initdb), על socket מקומי בלבד, ומוחק אותו ביציאה.
# שימוש ב-CI:     SQL_CHAIN_HOST=localhost SQL_CHAIN_PORT=5432 SQL_CHAIN_PASSWORD=postgres bash scripts/sql-chain.sh
#   משתמש בשירות postgres:16 של הג'וב (מסד זמני שנמחק עם הג'וב). מסרב לרוץ מול כתובת שאינה localhost/127.0.0.1.
# משתנים נוספים: PG_BIN (תיקיית initdb/pg_ctl), SQL_CHAIN_REPORT (קובץ דוח Markdown, ברירת מחדל: לא נכתב).
#
# סדר המועמדים: לפי המספר שבשם (r3, r4, r5, r13 ... r84). זה הסדר שבו הוחלו על staging ובו בנויה הטבלה ב-candidates/PENDING.md;
# הסקריפט בודק שכל קובץ שהטבלה מזכירה קיים ושהטבלה עצמה באותו סדר, ונכשל אם לא.
# קבצי ההכנה s27_scheduler_extensions_preflight ו-s29_pgnet_extensions_security מדולגים: הם בודקים הרחבות של Supabase
# (pg_cron, pg_net) שאין במסד זמני, בדיוק כמו ב-backend/unified/tools/local_pg16_harness.sh.
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SB="$ROOT/backend/unified/supabase"
MIG="$SB/migrations"
CAND="$SB/candidates"
TESTS="$CAND/tests"
BASE_SQL="$ROOT/backend/unified/tools/local_pg16_base.sql"
DB=gm_chain
REPORT="${SQL_CHAIN_REPORT:-}"

say() { printf '%s\n' "$*"; }
die() { say "שגיאה: $*"; exit 2; }

[ -d "$MIG" ] && [ -d "$CAND" ] && [ -f "$BASE_SQL" ] || die "לא נמצאו התיקיות של backend/unified/supabase"

# ---------- הרמת Postgres ----------
TMP=""
AS=()
cleanup() {
  if [ -n "$TMP" ]; then
    "${AS[@]}" "$PG_BIN/pg_ctl" -D "$TMP/data" -m immediate stop >/dev/null 2>&1 || true
    rm -rf -- "$TMP"
  fi
}
trap cleanup EXIT

if [ -n "${SQL_CHAIN_HOST:-}" ]; then
  case "$SQL_CHAIN_HOST" in localhost|127.0.0.1|::1) ;; *) die "SQL_CHAIN_HOST חייב להיות localhost (מסד זמני בלבד), התקבל: $SQL_CHAIN_HOST";; esac
  export PGHOST="$SQL_CHAIN_HOST" PGPORT="${SQL_CHAIN_PORT:-5432}" PGUSER="${SQL_CHAIN_USER:-postgres}"
  [ -n "${SQL_CHAIN_PASSWORD:-}" ] && export PGPASSWORD="$SQL_CHAIN_PASSWORD"
  for i in $(seq 1 30); do pg_isready -q && break; sleep 1; done
  pg_isready -q || die "השרת ב-$PGHOST:$PGPORT לא עונה"
else
  if [ -z "${PG_BIN:-}" ]; then
    for d in /usr/lib/postgresql/16/bin /usr/local/opt/postgresql@16/bin /opt/homebrew/opt/postgresql@16/bin; do [ -x "$d/initdb" ] && PG_BIN="$d" && break; done
  fi
  [ -n "${PG_BIN:-}" ] && [ -x "$PG_BIN/initdb" ] || die "לא נמצא initdb של Postgres 16. התקינו postgresql-16 או הגדירו PG_BIN"
  TMP="$(mktemp -d "${TMPDIR:-/tmp}/sql-chain.XXXXXX")"
  AS=()
  # initdb מסרב לרוץ כ-root: במכונה שבה רצים כ-root (מכולה), מריצים את השרת כמשתמש postgres
  if [ "$(id -u)" = 0 ]; then id postgres >/dev/null 2>&1 || die "רץ כ-root ואין משתמש postgres"; chown postgres "$TMP"; AS=(runuser -u postgres --); fi
  "${AS[@]}" "$PG_BIN/initdb" -D "$TMP/data" -U postgres -A trust --no-sync -E UTF8 --locale=C >"$TMP/initdb.log" 2>&1 || { cat "$TMP/initdb.log"; die "initdb נכשל"; }
  # socket בלבד, בלי האזנה ב-TCP
  "${AS[@]}" "$PG_BIN/pg_ctl" -D "$TMP/data" -l "$TMP/pg.log" -w -o "-c listen_addresses='' -k $TMP -p 54399 -c fsync=off -c synchronous_commit=off -c full_page_writes=off" start >/dev/null \
    || { cat "$TMP/pg.log"; die "Postgres לא עלה"; }
  export PGHOST="$TMP" PGPORT=54399 PGUSER=postgres
fi
unset PGDATABASE

SERVER_VER="$(psql -X -At -d postgres -c 'show server_version_num')" || die "אין חיבור למסד"
[ "${SERVER_VER:0:2}" = "16" ] || die "נדרש Postgres 16, השרת הוא $SERVER_VER"

PSQL=(psql -X -v ON_ERROR_STOP=1 -q)
ADMIN=(env PGOPTIONS="-c client_min_messages=warning" psql -X -v ON_ERROR_STOP=1 -q)
run_file() { # db file -> מדפיס שגיאות, מחזיר קוד יציאה של psql
  "${PSQL[@]}" -d "$1" -f "$2" 2>&1
}

# ---------- מסד בסיס (תחליף ל-Supabase: סכמות auth/storage/net/cron ותפקידי API) ----------
"${ADMIN[@]}" -d postgres -c "drop database if exists ${DB}_t" -c "drop database if exists $DB" -c "create database $DB encoding 'UTF8' lc_collate 'C' lc_ctype 'C' template template0" >/dev/null || die "יצירת המסד נכשלה"
"${ADMIN[@]}" -d postgres -c "DO \$r\$ BEGIN IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF; IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF; IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role NOLOGIN BYPASSRLS; END IF; END \$r\$" >/dev/null || die "יצירת התפקידים נכשלה"
out="$(run_file "$DB" "$BASE_SQL")" || { say "$out"; die "קובץ הבסיס נכשל"; }
out="$("${PSQL[@]}" -d "$DB" 2>&1 <<'SQL'
alter table auth.users add column banned_until timestamptz;
create table auth.sessions(id uuid primary key, user_id uuid, oauth_client_id uuid, not_after timestamptz);
create table auth.oauth_clients(id uuid primary key, deleted_at timestamptz, registration_type text, redirect_uris text, grant_types text, client_name text, client_type text, token_endpoint_auth_method text);
create table auth.oauth_consents(id uuid primary key, user_id uuid, client_id uuid, scopes text, revoked_at timestamptz);
create extension pgcrypto schema extensions;
grant usage on schema extensions to anon, authenticated, service_role;
grant execute on all functions in schema extensions to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
revoke all on all tables in schema auth from anon, authenticated, service_role;
SQL
)" || { say "$out"; die "הכנת סכמת auth נכשלה"; }

FAILS=0
declare -a ROWS=()
row() { ROWS+=("$1"); }

# ---------- מיגרציות ----------
n_mig=0
say "== מיגרציות ($MIG)"
for f in $(ls "$MIG"/*.sql | sort); do
  b="$(basename "$f")"
  case "$b" in *s27_scheduler_extensions_preflight*|*s29_pgnet_extensions_security*) say "  דילוג (הכנת הרחבות Supabase): $b"; continue;; esac
  if out="$(run_file "$DB" "$f")" && ! grep -qE '^(psql:.*)?(ERROR|FATAL)' <<<"$out"; then n_mig=$((n_mig+1)); else
    say "FAIL מיגרציה $b"; say "$out" | grep -E 'ERROR|FATAL' | head -3; row "| מיגרציה | $b | FAIL |"; FAILS=$((FAILS+1)); break; fi
done
say "  הוחלו $n_mig מיגרציות"

# ---------- סדר המועמדים ----------
MAX_R="${SQL_CHAIN_MAX_R:-9999}"  # לבדיקת עבר: לעצור אחרי מועמד מסוים (כולל)
mapfile -t CANDS < <(ls "$CAND"/*.sql | sed 's|.*/r\([0-9]*\)_.*|\1 &|' | sort -n | awk -v m="$MAX_R" '$1<=m{print $2}')
# הטבלה ב-PENDING.md: כל קובץ שמוזכר קיים, ובאותו סדר מספרי
mapfile -t LISTED < <(grep -oE '`r[0-9]+_[a-z0-9_]+_candidate\.sql`' "$CAND/PENDING.md" | tr -d '`' | awk '!s[$0]++')
prev=-1
for l in "${LISTED[@]}"; do
  [ -f "$CAND/$l" ] || { say "FAIL ב-PENDING.md מוזכר $l אבל הקובץ לא קיים"; FAILS=$((FAILS+1)); }
  n="$(sed 's/^r\([0-9]*\)_.*/\1/' <<<"$l")"
  [ "$n" -gt "$prev" ] || { say "FAIL הסדר בטבלה של PENDING.md לא עולה ב-$l"; FAILS=$((FAILS+1)); }
  prev="$n"
done

n_cand=0
if [ "$FAILS" -eq 0 ]; then
  say "== מועמדים (${#CANDS[@]} קבצים, לפי המספר)"
  for f in "${CANDS[@]}"; do
    b="$(basename "$f")"
    # R123 שינה בכוונה את השם שמוצג בתפיסה היומית. r71_test בודק את ההתנהגות הקודמת, ולכן רץ על המסד כפי שהיה רגע לפני R123.
    [ "$b" = r123_name_privacy_games_candidate.sql ] && { "${ADMIN[@]}" -d postgres -c "drop database if exists ${DB}_b123" -c "create database ${DB}_b123 template $DB" >/dev/null || die "העתקת המסד נכשלה"; }
    if out="$(run_file "$DB" "$f")" && ! grep -qE '^(psql:.*)?(ERROR|FATAL)' <<<"$out"; then n_cand=$((n_cand+1)); else
      say "FAIL מועמד $b"; say "$out" | grep -E 'ERROR|FATAL' | head -3; row "| מועמד | $b | FAIL |"; FAILS=$((FAILS+1)); break; fi
  done
  say "  הוחלו $n_cand מועמדים"
fi

# ---------- בדיקות ----------
n_pass=0; n_test=0
if [ "$FAILS" -eq 0 ]; then
  "${ADMIN[@]}" -d postgres -c "create database ${DB}_t template $DB" >/dev/null || die "יצירת תבנית נכשלה"
  say "== בדיקות ($TESTS), כל אחת על עותק נקי של השרשרת המלאה"
  for t in $(ls "$TESTS"/*.sql 2>/dev/null | sort -V); do
    b="$(basename "$t")"; n_test=$((n_test+1))
    from="${DB}_t"; [ "$b" = r71_test.sql ] && [ "$MAX_R" -ge 123 ] && from="${DB}_b123"
    "${ADMIN[@]}" -d postgres -c "drop database if exists ${DB}_x" -c "create database ${DB}_x template $from" >/dev/null || die "העתקת המסד נכשלה"
    t0=$(date +%s)
    # שתי הבדיקות האלה כותבות current_date בתור "היום של הקמפיין" (שעון ישראל). בשעון UTC הן נכשלו בין חצות ל-2-3 בלילה.
    tz=UTC; case "$b" in r88_behavior_test.sql|r97_test.sql) tz=Asia/Jerusalem;; esac
    out="$(cd "$TESTS" && PGTZ=$tz "${PSQL[@]}" -d "${DB}_x" -f "$t" 2>&1)"; rc=$?
    secs=$(( $(date +%s) - t0 ))
    if [ $rc -eq 0 ] && grep -q 'PASS' <<<"$out" && ! grep -qE 'ERROR|FATAL' <<<"$out"; then
      say "PASS $b (${secs}s)"; n_pass=$((n_pass+1)); row "| בדיקה | $b | PASS |"
    else
      say "FAIL $b (${secs}s)"; say "$out" | grep -E 'ERROR|FATAL|CONTEXT' | head -4 | sed 's/^/    /'; row "| בדיקה | $b | FAIL |"; FAILS=$((FAILS+1))
    fi
  done
  "${ADMIN[@]}" -d postgres -c "drop database if exists ${DB}_x" -c "drop database if exists ${DB}_t" -c "drop database if exists ${DB}_b123" >/dev/null || true
fi

# ---------- בדיקות ישנות (רשות): backend/unified/tests/*_pg17.sql ----------
# SQL_CHAIN_EXTRA=1 מריץ גם אותן על השרשרת המלאה, לידיעה בלבד (לא מכשיל). SQL_CHAIN_EXTRA=strict מכשיל עליהן.
# הן נכתבו לשרשרת "עד המועמד שלהן", כך שכישלון כאן יכול לנבוע ממועמד מאוחר יותר ששינה התנהגות בכוונה.
declare -a EXTRA_ROWS=()
x_pass=0; x_test=0
if [ -n "${SQL_CHAIN_EXTRA:-}" ] && [ "$n_cand" -eq "${#CANDS[@]}" ]; then
  "${ADMIN[@]}" -d postgres -c "drop database if exists ${DB}_t" -c "create database ${DB}_t template $DB" >/dev/null || die "יצירת תבנית נכשלה"
  say "== בדיקות ישנות (backend/unified/tests/*_pg17.sql)"
  for t in $(ls "$ROOT"/backend/unified/tests/*_pg17.sql | sort -V); do
    b="$(basename "$t")"; x_test=$((x_test+1))
    "${ADMIN[@]}" -d postgres -c "drop database if exists ${DB}_x" -c "create database ${DB}_x template ${DB}_t" >/dev/null || die "העתקת המסד נכשלה"
    one=(); grep -qiE '^[[:space:]]*BEGIN[[:space:]]*;' "$t" || one=(-1)  # קבצים בלי BEGIN משלהם נכתבו לרוץ בתוך טרנזקציה
    out="$(cd "$(dirname "$t")" && timeout 300 "${PSQL[@]}" "${one[@]}" -d "${DB}_x" -f "$t" 2>&1)"; rc=$?
    if [ $rc -eq 0 ] && ! grep -qE 'ERROR|FATAL' <<<"$out"; then say "PASS $b"; x_pass=$((x_pass+1)); EXTRA_ROWS+=("| $b | PASS | |")
    else e="$(grep -m1 -E 'ERROR|FATAL' <<<"$out" | sed 's/^psql:[^:]*:\([0-9]*\): /שורה \1: /; s/|/\\|/g' | cut -c1-160)"; say "FAIL $b: $e"; [ -n "${SQL_CHAIN_VERBOSE:-}" ] && grep -E 'ERROR|CONTEXT|line [0-9]' <<<"$out" | head -6 | sed 's/^/    /'; EXTRA_ROWS+=("| $b | FAIL | $e |")
      [ "${SQL_CHAIN_EXTRA}" = strict ] && FAILS=$((FAILS+1)); fi
  done
  "${ADMIN[@]}" -d postgres -c "drop database if exists ${DB}_x" -c "drop database if exists ${DB}_t" >/dev/null || true
fi

# ---------- מועמדים בלי בדיקה ----------
# בדיקה "מכסה" מועמד כשהשם שלה מתחיל במספר שלו או בטווח (r73_r76 מכסה 73 עד 76).
covered=" "
for t in "$TESTS"/*.sql; do
  b="$(basename "$t" .sql)"
  nums=($(grep -oE 'r[0-9]+' <<<"$b" | tr -d r))
  if [ ${#nums[@]} -ge 2 ]; then for n in $(seq "${nums[0]}" "${nums[1]}"); do covered+="$n "; done
  elif [ ${#nums[@]} -eq 1 ]; then covered+="${nums[0]} "; fi
done
declare -a UNTESTED=()
for f in "${CANDS[@]}"; do
  n="$(basename "$f" | sed 's/^r\([0-9]*\)_.*/\1/')"
  [[ "$covered" == *" $n "* ]] || UNTESTED+=("$(basename "$f")")
done

say ""
say "== סיכום"
say "מיגרציות: $n_mig | מועמדים: $n_cand מתוך ${#CANDS[@]} | בדיקות: $n_pass מתוך $n_test עברו"
say "מועמדים בלי בדיקה ב-candidates/tests (${#UNTESTED[@]}): ${UNTESTED[*]:-אין}"

if [ -n "$REPORT" ]; then
  {
    say "## שרשרת SQL (Postgres $SERVER_VER)"
    say ""
    say "- מיגרציות שהוחלו: $n_mig"
    say "- מועמדים שהוחלו: $n_cand מתוך ${#CANDS[@]}"
    say "- בדיקות שעברו: $n_pass מתוך $n_test"
    say ""
    say "| סוג | קובץ | תוצאה |"; say "|---|---|---|"
    for r in "${ROWS[@]}"; do say "$r"; done
    say ""
    say "### מועמדים בלי בדיקה ב-candidates/tests (${#UNTESTED[@]})"
    for u in "${UNTESTED[@]}"; do say "- \`$u\`"; done
    if [ "$x_test" -gt 0 ]; then
      say ""
      say "### בדיקות ישנות על השרשרת המלאה (לידיעה, $x_pass מתוך $x_test עברו)"
      say "נכתבו ל\"שרשרת עד המועמד שלהן\". כישלון כאן לא מכשיל את הג'וב."
      say ""
      say "| קובץ | תוצאה | שגיאה |"; say "|---|---|---|"
      for r in "${EXTRA_ROWS[@]}"; do say "$r"; done
    fi
  } >"$REPORT"
fi

if [ "$FAILS" -gt 0 ]; then say "נכשל: $FAILS"; exit 1; fi
say "הכול עבר"
