-- בדיקת הרשאות במסד נתונים מקומי (קריאה בלבד). חלק ה של משימת הסיום.
-- מריצים רק על מסד זמני שהוחלו עליו כל המיגרציות והמועמדים, למשל זה שבונה
-- backend/unified/tools/local_pg16_harness.sh. לא משנה שום דבר: רק שאילתות SELECT.
--   psql -h /tmp/pg16 -p 54329 -U postgres -d gm -f scripts/security/catalog-audit.sql
-- כל בדיקה מדפיסה שורה אחת: PASS או FAIL, שם הבדיקה ומספר הממצאים, ואחריה רשימת הממצאים אם יש.
\set QUIET on
\pset pager off
\pset footer off
\pset format unaligned
\pset fieldsep ' | '

\echo '== 1. פונקציות ב-public שאפשר להריץ כ-anon או authenticated'
WITH f AS (
  SELECT p.oid, p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' AS fn
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND (has_function_privilege('anon', p.oid, 'EXECUTE') OR has_function_privilege('authenticated', p.oid, 'EXECUTE'))
)
SELECT CASE WHEN count(*) = 0 THEN 'PASS' ELSE 'FAIL' END || ' | execute-anon-authenticated | ' || count(*) AS "תוצאה" FROM f;
SELECT p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' AS "פונקציה"
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND (has_function_privilege('anon', p.oid, 'EXECUTE') OR has_function_privilege('authenticated', p.oid, 'EXECUTE'))
ORDER BY 1;

\echo '== 2. פונקציות SECURITY DEFINER בלי search_path קבוע'
SELECT CASE WHEN count(*) = 0 THEN 'PASS' ELSE 'FAIL' END || ' | definer-search-path | ' || count(*) AS "תוצאה"
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public' AND p.prosecdef
  AND NOT EXISTS (SELECT 1 FROM unnest(coalesce(p.proconfig, '{}')) c WHERE c LIKE 'search_path=%');
SELECT p.proname AS "פונקציה" FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public' AND p.prosecdef
  AND NOT EXISTS (SELECT 1 FROM unnest(coalesce(p.proconfig, '{}')) c WHERE c LIKE 'search_path=%')
ORDER BY 1;

\echo '== 2א. ערכי search_path של פונקציות SECURITY DEFINER (מידע: עדיף ריק, public מותר כל עוד אין CREATE ב-public)'
SELECT c AS "search_path", count(*) AS "פונקציות"
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace, unnest(p.proconfig) c
WHERE n.nspname = 'public' AND p.prosecdef AND c LIKE 'search_path=%'
GROUP BY c ORDER BY 2 DESC;

\echo '== 3. טבלאות ב-public בלי RLS'
SELECT CASE WHEN count(*) = 0 THEN 'PASS' ELSE 'FAIL' END || ' | tables-rls | ' || count(*) AS "תוצאה"
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND NOT c.relrowsecurity;
SELECT c.relname AS "טבלה" FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND NOT c.relrowsecurity ORDER BY 1;

\echo '== 4. טבלאות ותצוגות ב-public עם הרשאה ל-anon או authenticated'
SELECT CASE WHEN count(*) = 0 THEN 'PASS' ELSE 'FAIL' END || ' | table-grants | ' || count(*) AS "תוצאה"
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
  AND (has_table_privilege('anon', c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
    OR has_table_privilege('authenticated', c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'));
SELECT c.relname AS "טבלה", c.relkind AS "סוג" FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
  AND (has_table_privilege('anon', c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
    OR has_table_privilege('authenticated', c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'))
ORDER BY 1;

\echo '== 5. sequences ב-public עם הרשאה ל-anon או authenticated'
SELECT CASE WHEN count(*) = 0 THEN 'PASS' ELSE 'FAIL' END || ' | sequence-grants | ' || count(*) AS "תוצאה"
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relkind = 'S'
  AND (has_sequence_privilege('anon', c.oid, 'USAGE,SELECT,UPDATE') OR has_sequence_privilege('authenticated', c.oid, 'USAGE,SELECT,UPDATE'));
SELECT c.relname AS "sequence", c.relacl::text AS "הרשאות" FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relkind = 'S'
  AND (has_sequence_privilege('anon', c.oid, 'USAGE,SELECT,UPDATE') OR has_sequence_privilege('authenticated', c.oid, 'USAGE,SELECT,UPDATE'))
ORDER BY 1;

\echo '== 6. הרשאת CREATE בסכמות ל-anon או authenticated'
SELECT CASE WHEN count(*) = 0 THEN 'PASS' ELSE 'FAIL' END || ' | schema-create | ' || count(*) AS "תוצאה"
FROM pg_namespace WHERE nspname IN ('public', 'extensions', 'auth', 'storage')
  AND (has_schema_privilege('anon', oid, 'CREATE') OR has_schema_privilege('authenticated', oid, 'CREATE'));

\echo '== 7. מדיניות RLS שפתוחה ל-anon, authenticated או public (מידע: כל אחת צריכה הצדקה)'
SELECT schemaname || '.' || tablename AS "טבלה", policyname AS "מדיניות", roles::text AS "תפקידים", cmd AS "פעולה"
FROM pg_policies
WHERE roles && ARRAY['anon', 'authenticated', 'public']::name[]
ORDER BY 1, 2;

\echo '== 8. דליים ציבוריים ב-storage (מידע)'
SELECT id AS "דלי", public AS "ציבורי", file_size_limit AS "גודל מרבי", allowed_mime_types::text AS "סוגים"
FROM storage.buckets ORDER BY 1;

\echo '== סיכום: מספר פונקציות, פונקציות SECURITY DEFINER וטבלאות'
SELECT (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public') AS "פונקציות",
       (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.prosecdef) AS "definer",
       (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relkind = 'r') AS "טבלאות";
