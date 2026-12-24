#!/usr/bin/env bash
# תרגיל גיבוי ושחזור מלא, על אשכול Postgres 16 מקומי וזמני משלכם בלבד (docs/BACKUP_RESTORE_HE.md).
# לא נוגע ב-staging, במסד אמיתי או במסד של המערכת המקומית המשותפת. אין כאן סיסמה ואין מפתח.
#
#   bash scripts/backup/drill.sh                      # אשכול חדש על 127.0.0.1:54411, נפח רקע, תרגיל, סיכום, מחיקת האשכול
#   GM_DRILL_SEED=/path/data.dump bash ...            # גם נתונים מקובץ data-only (למשל pg_dump --data-only של מסד מקומי אחר)
#   GM_DRILL_VOLUME="60 200 5" bash ...               # נפח רקע: קמפיינים, משתתפים לכל קמפיין, דיווחים מאושרים לכל משתתף ("0" = בלי)
#   GM_DRILL_KEEP=1 bash ...                          # לא למחוק את האשכול בסוף
#
# מה התרגיל עושה, עם זמן לכל שלב:
#  1. טביעת אצבע של כל טבלה ב-public וב-auth: מספר שורות ו-md5 של כל השורות ממוינות.
#  2. גיבוי א (הפקודה שבמסמך): pg_dump --schema=public --schema=auth --no-owner --no-privileges -Fc
#     גיבוי ב (כמו ב-Supabase CLI): סכמה מלאה (--schema-only) ונתונים (--data-only) כקובצי SQL.
#  3. מחיקה: dropdb של כל המסד.
#  4. שחזור ב: psql --single-transaction -v ON_ERROR_STOP=1, סכמה, SET session_replication_role = replica, נתונים.
#     השוואה שורה מול שורה מול טביעת האצבע.
#  5. מחיקה שוב, ושחזור א כמו במסמך: מיגרציות ומועמדים (scripts/sql-chain.sh), ואז pg_restore --data-only --disable-triggers.
#     פעם כמו שכתוב (בלי לעצור על שגיאה), ופעם אחרי ריקון הטבלאות שהמיגרציות ממלאות, בטרנזקציה אחת שעוצרת על שגיאה.
#     השוואה שורה מול שורה אחרי כל אחת.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
PORT="${GM_DRILL_PORT:-54411}"
DIR="${GM_DRILL_DIR:-/tmp/gm-load-drill}"
OUT="${GM_DRILL_OUT:-$DIR-out}"
VOLUME="${GM_DRILL_VOLUME:-60 200 5}"
case "$PORT" in 54397) echo "מסרב: 54397 הוא המסד המשותף של המערכת המקומית. התרגיל מוחק מסד, ורץ רק על אשכול משלכם."; exit 2;; esac
case "$(basename -- "$DIR")" in gm-load*) ;; *) echo "GM_DRILL_DIR חייב להתחיל ב-gm-load (כמו scripts/load/db.sh)"; exit 2;; esac
export PGHOST=127.0.0.1 PGPORT="$PORT" PGUSER=postgres
DB=gm_chain
P=(psql -X -q -v ON_ERROR_STOP=1)
mkdir -p "$OUT"
now() { date +%s.%N; }
declare -a ROWS=()
lap() { ROWS+=("| $1 | $(awk -v a="$2" -v b="$(now)" 'BEGIN{printf "%.1f", b-a}') | ${3:-} |"); }
say() { echo "== $*"; }

# ---------- אשכול ונתונים ----------
t=$(now); GM_LOAD_DIR="$DIR" GM_LOAD_PORT="$PORT" bash "$ROOT/scripts/load/db.sh" start | tail -2; lap "אשכול חדש עם כל המיגרציות והמועמדים (db.sh start, כולל בדיקות)" "$t"
if [ -n "${GM_DRILL_SEED:-}" ]; then
  t=$(now); pg_restore -d "$DB" --data-only --disable-triggers "$GM_DRILL_SEED" 2>"$OUT/seed.err" || true
  lap "טעינת נתונים מ-$(basename "$GM_DRILL_SEED")" "$t" "$(grep -c '^pg_restore: error' "$OUT/seed.err" || true) שגיאות (טבלאות שהמיגרציות כבר מילאו)"
fi
read -r VC VP VR <<<"$VOLUME"
if [ "${VC:-0}" != 0 ]; then
  t=$(now)
  ( cd "$ROOT" && PGDATABASE=$DB node --input-type=module -e "
    import { localPool, seedBackground } from './scripts/load/lib.mjs'
    const p = localPool(4); await seedBackground(p, { campaigns: $VC, people: $VP, reports: $VR }); await p.end()" )
  lap "נפח רקע: $VC קמפיינים × $VP משתתפים × $VR דיווחים מאושרים" "$t"
fi
"${P[@]}" -d "$DB" -c "vacuum analyze" >/dev/null
SIZE=$("${P[@]}" -At -d "$DB" -c "select pg_size_pretty(pg_database_size(current_database()))")
say "גודל המסד: $SIZE"

# ---------- טביעת אצבע: מספר שורות ו-md5 של כל השורות ממוינות, לכל טבלה ב-public וב-auth ----------
fingerprint() {
  "${P[@]}" -At -d "$1" <<'SQL'
select format('select %L||''|''||count(*)||''|''||coalesce(md5(string_agg(t::text, E''\n'' order by t::text)),''-'') from %I.%I t', n.nspname||'.'||c.relname, n.nspname, c.relname)
from pg_class c join pg_namespace n on n.oid=c.relnamespace
where c.relkind in ('r','p') and n.nspname in ('public','auth') order by n.nspname, c.relname
\gexec
SQL
}
t=$(now); fingerprint "$DB" > "$OUT/before.txt"; lap "טביעת אצבע לפני ($(wc -l < "$OUT/before.txt") טבלאות, $(awk -F'|' '{s+=$2} END{print s}' "$OUT/before.txt") שורות)" "$t"
compare() { # $1 = קובץ אחרי. מחזיר את מספר הטבלאות ששונות
  diff <(sort "$OUT/before.txt") <(sort "$1") > "$1.diff" || true
  grep -c '^[<>]' "$1.diff" || true
}

# ---------- גיבויים ----------
t=$(now); pg_dump -d "$DB" --schema=public --schema=auth --no-owner --no-privileges -Fc -f "$OUT/A.dump"
lap "גיבוי א: pg_dump --schema=public --schema=auth --no-owner --no-privileges -Fc" "$t" "$(du -h "$OUT/A.dump" | cut -f1)"
t=$(now); pg_dump -d "$DB" --schema-only -f "$OUT/schema.sql"; pg_dump -d "$DB" --data-only -f "$OUT/data.sql"
lap "גיבוי ב: pg_dump --schema-only, ואז pg_dump --data-only (כמו supabase db dump)" "$t" "סכמה $(du -h "$OUT/schema.sql" | cut -f1), נתונים $(du -h "$OUT/data.sql" | cut -f1)"
t=$(now); pg_restore --list "$OUT/A.dump" > /dev/null; lap "בדיקת קובץ הגיבוי: pg_restore --list" "$t"

# ---------- מחיקה ושחזור ב ----------
t=$(now); "${P[@]}" -d postgres -c "drop database $DB"; lap "מחיקה: drop database" "$t"
t=$(now); "${P[@]}" -d postgres -c "create database $DB encoding 'UTF8' lc_collate 'C' lc_ctype 'C' template template0"
psql -X -q --single-transaction -v ON_ERROR_STOP=1 -d "$DB" --file "$OUT/schema.sql" --command 'SET session_replication_role = replica' --file "$OUT/data.sql" > "$OUT/restoreB.log" 2>&1
lap "שחזור ב: psql --single-transaction -v ON_ERROR_STOP=1, סכמה, session_replication_role=replica, נתונים" "$t" "שגיאות: $(grep -c ERROR "$OUT/restoreB.log" || true)"
fingerprint "$DB" > "$OUT/afterB.txt"; DB_B=$(compare "$OUT/afterB.txt")
ROWS+=("| השוואה שורה מול שורה אחרי שחזור ב | | $([ "$DB_B" = 0 ] && echo "זהה בכל $(wc -l < "$OUT/afterB.txt") הטבלאות" || echo "$DB_B שורות שונות ב-diff: $OUT/afterB.txt.diff") |")

# ---------- מחיקה שוב, ושחזור א כמו במסמך ----------
t=$(now); "${P[@]}" -d postgres -c "drop database $DB"; lap "מחיקה שוב: drop database" "$t"
t=$(now); SQL_CHAIN_HOST=127.0.0.1 SQL_CHAIN_PORT="$PORT" bash "$ROOT/scripts/sql-chain.sh" > "$OUT/chain.log" 2>&1
lap "מסד חדש: כל המיגרציות והמועמדים (scripts/sql-chain.sh, כולל הבדיקות שלו)" "$t" "$(grep -E '^מיגרציות:' "$OUT/chain.log" | head -1)"
"${P[@]}" -d postgres -c "drop database if exists gm_schema_tpl" -c "create database gm_schema_tpl template $DB" >/dev/null
t=$(now); pg_restore -d "$DB" --data-only --disable-triggers "$OUT/A.dump" > "$OUT/restoreA1.log" 2>&1 || true
lap "שחזור א1, כמו במסמך: pg_restore --data-only --disable-triggers" "$t" "$(grep -c '^pg_restore: error' "$OUT/restoreA1.log" || true) שגיאות: $(grep -oE 'COPY failed for table "[a-z0-9_]+"' "$OUT/restoreA1.log" | sed 's/COPY failed for table //; s/"//g' | paste -sd, -)"
fingerprint "$DB" > "$OUT/afterA1.txt"; DA1=$(compare "$OUT/afterA1.txt")
ROWS+=("| השוואה שורה מול שורה אחרי שחזור א1 | | $([ "$DA1" = 0 ] && echo "זהה" || echo "$(grep -c '^>' "$OUT/afterA1.txt.diff") טבלאות שונות: $(grep '^>' "$OUT/afterA1.txt.diff" | cut -d'|' -f1 | sed 's/^> //' | paste -sd, -)") |")

"${P[@]}" -d postgres -c "drop database $DB" -c "create database $DB template gm_schema_tpl" >/dev/null
t=$(now)
"${P[@]}" -At -d "$DB" -c "select 'truncate '||string_agg(format('%I.%I', n.nspname, c.relname), ', ')||' cascade' from pg_class c join pg_namespace n on n.oid=c.relnamespace where c.relkind in ('r','p') and n.nspname in ('public','auth')" > "$OUT/truncate.sql"
psql -X -q --single-transaction -v ON_ERROR_STOP=1 -d "$DB" -f "$OUT/truncate.sql" >/dev/null
pg_restore -d "$DB" --data-only --disable-triggers --single-transaction --exit-on-error "$OUT/A.dump" > "$OUT/restoreA2.log" 2>&1 && A2=0 || A2=$?
lap "שחזור א2, מתוקן: ריקון כל הטבלאות ב-public וב-auth, ואז pg_restore --data-only --disable-triggers --single-transaction --exit-on-error" "$t" "קוד יציאה $A2"
fingerprint "$DB" > "$OUT/afterA2.txt"; DA2=$(compare "$OUT/afterA2.txt")
ROWS+=("| השוואה שורה מול שורה אחרי שחזור א2 | | $([ "$DA2" = 0 ] && echo "זהה בכל $(wc -l < "$OUT/afterA2.txt") הטבלאות" || echo "$DA2 שורות שונות ב-diff: $OUT/afterA2.txt.diff") |")
"${P[@]}" -d postgres -c "drop database if exists gm_schema_tpl" >/dev/null

echo
echo "## תרגיל גיבוי ושחזור, $(date -u +%FT%TZ), Postgres $("${P[@]}" -At -d postgres -c 'show server_version'), $(nproc) ליבות, מסד $SIZE"
echo "| שלב | שניות | הערה |"
echo "|---|---|---|"
printf '%s\n' "${ROWS[@]}"
echo
echo "קבצים: $OUT (לפני: before.txt, אחרי: after*.txt, הבדלים: *.diff)"
if [ -z "${GM_DRILL_KEEP:-}" ]; then GM_LOAD_DIR="$DIR" GM_LOAD_PORT="$PORT" bash "$ROOT/scripts/load/db.sh" stop; fi
