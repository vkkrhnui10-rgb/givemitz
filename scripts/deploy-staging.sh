#!/usr/bin/env bash
# פריסת כל פונקציות השרת לסביבת הבדיקה בלבד. הטוקן מודבק כשמבקשים אותו: לא נראה על המסך, לא נשמר ולא עובר בפקודה.
set -euo pipefail
cd "$(dirname "$0")/.."
REF=npzqmbtnmmdonupjpvlz # staging. Never a production project.
names=()
for d in backend/unified/supabase/functions/*/; do n=$(basename "$d"); [[ $n == _* ]] || names+=("$n"); done
if [ -z "${SUPABASE_ACCESS_TOKEN:-}" ]; then read -rsp "הדביקו את הטוקן של Supabase ולחצו Enter (לא יראו אותו על המסך): " SUPABASE_ACCESS_TOKEN; echo; fi
[ -n "$SUPABASE_ACCESS_TOKEN" ] || { echo "לא הודבק טוקן. לא נפרס כלום."; exit 1; }
export SUPABASE_ACCESS_TOKEN
echo "פורס ${#names[@]} פונקציות מגרסה $(git rev-parse --short HEAD)..."
npx -y supabase@3.7.0 functions deploy "${names[@]}" --workdir backend/unified --remote="$REF" --no-verify-jwt --use-api --yes
echo "הפריסה הסתיימה."
