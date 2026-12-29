# גיבוי ושחזור (Supabase Free)

ב-Supabase Free אין שחזור לנקודת זמן (PITR), והגיבויים היומיים שלהם לא ניתנים להורדה. לכן שומרים עותקים בעצמכם. שתי שכבות:

1. **גיבוי מלא של כל המסד** (פעם בשבוע, ותמיד לפני החלה של candidate או פריסה).
2. **גיבוי של קמפיין אחד** כקובץ JSON, כדי להחזיר קמפיין אחד בלי לגעת באחרים.

הכלים לא מכילים סיסמה או מפתח. מחרוזת החיבור נכנסת רק דרך משתנה סביבה, במחשב שלכם.

## 0. גיבוי לילי אוטומטי (כבוי עד שמדליקים)
`.github/workflows/nightly-backup.yml` מריץ כל לילה את `scripts/backup/nightly.sh`: גיבוי מלא, הצפנה (AES-256) עוד לפני שמשהו נכתב לדיסק, בדיקה שהקובץ נפתח ושלם, והעלאה לדלי פרטי ב-Cloudflare R2. קובץ נמחק אחרי 28 ימים, אבל 7 האחרונים תמיד נשארים. עבודה שנייה (`scripts/backup/limits.sql`) בודקת את המרחק מגבולות החבילה החינמית. כישלון, או מעבר של 70%, צובע את הריצה באדום ו-GitHub שולח מייל.

**הפעלה (הלל בלבד מדביק סודות):**
1. Cloudflare › R2: דלי **פרטי** בשם `givemitz-backups` (בלי Public access), ומפתח API עם Object Read & Write לדלי הזה בלבד.
2. GitHub › Settings › Environments › New environment: `backup`, ורק הענף `claude/integration` מורשה.
3. סודות **בתוך הסביבה `backup`**: `GM_BACKUP_DB_URL` (Session pooler, של סביבת האמת), `GM_BACKUP_PASSPHRASE` (20 תווים ומעלה), `GM_BACKUP_S3_ENDPOINT` (`https://<account>.r2.cloudflarestorage.com`), `GM_BACKUP_R2_KEY_ID`, `GM_BACKUP_R2_SECRET`.
4. משתנה של **המאגר** (לא של הסביבה): `GM_BACKUP_ENABLED` = `true`.
5. Actions › Nightly backup and limits › Run workflow, ובודקים ששתי העבודות ירוקות.

**⚠️ בלי הסיסמה `GM_BACKUP_PASSPHRASE` אי אפשר לפתוח אף גיבוי.** שומרים אותה גם במנהל סיסמאות, לא רק ב-GitHub.

**פתיחה של גיבוי** (הסיסמה מוקלדת, לא בשורת הפקודה): `gpg -d givemitz-….dump.gpg > givemitz.dump`, ואז השחזור שבסעיף 1.

**נבדק ב-29.12.2026** על מסד מקומי זמני: גיבוי, פתיחה, שחזור, וכל 137 הטבלאות זהות; מחיקת ישנים; סיסמה קצרה, מסד לא זמין, קובץ חתוך ומספר טבלאות נמוך נעצרים בשגיאה. **לא נבדק:** R2 אמיתי, Postgres 17 של Supabase, והגישה לסכמה `auth` שם. הריצה הראשונה (שלב 5) בודקת אותם.
GitHub מכבה משימות מתוזמנות במאגר ציבורי אחרי 60 ימים בלי פעילות, ושולח על זה מייל. אם הוא הגיע: Actions › Enable workflow.

## מה צריך פעם אחת
- `psql` ו-`pg_dump` גרסה 17 (כמו ה-Postgres של הפרויקט), ו-Python 3.
- מחרוזת החיבור: בדשבורד של Supabase › Project Settings › Database › Connection string › **Session pooler** (או Direct). מעתיקים אותה עם הסיסמה של מסד הנתונים.
- בטרמינל בלבד (לא בקובץ, לא בצ'אט): `export GM_BACKUP_DB_URL='postgresql://…'`. אחרי העבודה: `unset GM_BACKUP_DB_URL`.

## 1. גיבוי מלא (מומלץ)
```bash
pg_dump "$GM_BACKUP_DB_URL" --schema=public --schema=auth --no-owner --no-privileges -Fc -f givemitz-$(date +%F).dump
```
- הקובץ מכיל נתונים אישיים של קטינים (כינויים) ושל מארגנים (מיילים). שומרים אותו מוצפן (למשל בתיקייה מוצפנת או בכונן עם הצפנה), לא שולחים לאף אחד, ומוחקים גיבויים ישנים (שומרים 4 שבועות אחרונים).
- בדיקה שהקובץ תקין: `pg_restore --list givemitz-YYYY-MM-DD.dump | head`.
- זמן ונפח שנמדדו בתרגיל (סעיף 3): מסד של 128MB נגבה ב-2 שניות לקובץ של 12MB, ומסד של 421MB ב-6 שניות לקובץ של 45MB. מול שרת אמיתי באינטרנט זה יהיה איטי יותר (לא נמדד).

### שחזור מלא לפרויקט חדש
שחזור הוא תמיד לפרויקט **חדש**, לא על הפרויקט החי. יוצרים פרויקט, מריצים את המיגרציות וה-candidates לפי `backend/operations/r34_release_plan.json`, ואז:

```bash
# 1. מרוקנים את כל הטבלאות ב-public וב-auth: המיגרציות כבר מילאו כמה מהן בערכי ברירת מחדל
psql "$GM_BACKUP_DB_URL_NEW" -X -At -c "select 'truncate '||string_agg(format('%I.%I',n.nspname,c.relname),', ')||' cascade' from pg_class c join pg_namespace n on n.oid=c.relnamespace where c.relkind in ('r','p') and n.nspname in ('public','auth')" > truncate.sql
psql "$GM_BACKUP_DB_URL_NEW" -X --single-transaction -v ON_ERROR_STOP=1 -f truncate.sql
# 2. מחזירים את הנתונים בטרנזקציה אחת: או שהכול חוזר, או ששום דבר לא משתנה
pg_restore --data-only --disable-triggers --single-transaction --exit-on-error -d "$GM_BACKUP_DB_URL_NEW" givemitz-YYYY-MM-DD.dump
```
אחרי זה מחליפים את כתובת הפרויקט בבילד.

**למה לא רק `pg_restore --data-only --disable-triggers`, כמו שהיה כתוב כאן קודם:** בתרגיל, הפקודה הזאת לבדה נכשלה ב-5 טבלאות שהמיגרציות כבר ממלאות (`gm_price_catalog`, `gm_r105_secret`, `gm_r62_rate_meta`, `gm_r62_rate_rules`, `gm_r84_kind_defaults`), המשיכה הלאה בלי לעצור, וסיימה עם קוד שגיאה שקל לפספס. בשלוש מהן נשארו ערכי ברירת המחדל של הפרויקט החדש ולא הערכים מהגיבוי. בפועל: **מחירים ששיניתם בקונסולה היו חוזרים למחיר ההתחלתי**, וגם ברירות המחדל לפי סוג ארגון והסוד של "תפוס את הקופסה". עם הריקון והטרנזקציה האחת, כל 137 הטבלאות חזרו זהות שורה מול שורה.

### דרך נוספת: העתק מלא כמו ב-Supabase CLI
Supabase מתעדים העתקה מלאה (תפקידים, סכמה ונתונים) בשלושה קבצים ושחזור אחד ([Backup and Restore using the CLI](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore), נקרא ב-23.12.2026):
```bash
supabase db dump --remote="$GM_BACKUP_DB_URL" -f roles.sql --role-only
supabase db dump --remote="$GM_BACKUP_DB_URL" -f schema.sql
supabase db dump --remote="$GM_BACKUP_DB_URL" -f data.sql --use-copy --data-only -x "storage.buckets_vectors" -x "storage.vector_indexes"
psql --single-transaction --variable ON_ERROR_STOP=1 --file roles.sql --file schema.sql \
  --command 'SET session_replication_role = replica' --file data.sql --dbname "$GM_BACKUP_DB_URL_NEW"
```
- ה-CLI צריך Docker ולא רץ בתרגיל. בתרגיל רצה אותה צורה עם `pg_dump --schema-only` ו-`pg_dump --data-only` ישירות (בלי קובץ התפקידים, כי באותו אשכול הם כבר קיימים), ו-137 הטבלאות חזרו זהות.
- היתרון: לא צריך להריץ קודם את כל המיגרציות, ואין התנגשות עם טבלאות שהן ממלאות. החיסרון: הסכמה בקובץ היא של הפרויקט הישן, כולל מה שלא נכנס למיגרציות.
- `SET session_replication_role = replica` מכבה טריגרים בזמן השחזור, כמו `--disable-triggers`. ב-Supabase המשתמש `postgres` אינו superuser מלא, ולכן זאת הדרך ש-Supabase עצמם מתעדים. ייתכן ש-`--disable-triggers` ייכשל שם על טבלאות שאינן בבעלותו (לא נבדק בשרת אמיתי, ראו סעיף 3).

## 2. גיבוי ושחזור של קמפיין אחד
הכלי: `backend/unified/tools/p2_infra/campaign_backup.py`.

**גיבוי** (קריאה בלבד, בתמונת מצב אחת עקבית, לא כותב כלום למסד):
```bash
python3 backend/unified/tools/p2_infra/campaign_backup.py export <מזהה-הקמפיין> campaign.json
```
מזהה הקמפיין מופיע בכתובת הדשבורד (`#/dashboard/<מזהה>`). הקובץ נוצר עם הרשאות 600, ובסופו טביעת sha256 שמזהה קובץ פגום.
בקובץ: כל השורות של הקמפיין בכל הטבלאות (משתתפים, דיווחים, ניקוד, קבוצות, משימות, יומן ביקורת ועוד), שורת הארגון, ומזהה ומייל של המשתמשים שהקמפיין מפנה אליהם. אין בו סודות: רק hash של מפתחות המשתתפים (בלעדיו משתתפים לא יוכלו להמשיך אחרי שחזור).

**שחזור** (לאותו פרויקט או לפרויקט חדש):
```bash
GM_RESTORE_CONFIRM=<מזהה-הקמפיין> python3 backend/unified/tools/p2_infra/campaign_backup.py restore campaign.json
```
- בלי `GM_RESTORE_CONFIRM` עם המזהה הנכון הכלי מסרב.
- הכול בטרנזקציה אחת: או שהכול חוזר, או ששום דבר לא משתנה.
- שורה שכבר קיימת זהה נשארת (שחזור שני לא עושה כלום). שורה שקיימת עם תוכן אחר, או כתובת קמפיין שכבר תפוסה בקמפיין אחר, מפילה את כל השחזור עם `RESTORE_CONFLICT in <טבלה>`.
- הטריגרים כבויים בזמן השחזור, כדי שהשורות יחזרו בדיוק כפי שהיו (בלי ניקוד כפול ובלי אוטומציות). זה דורש את המשתמש `postgres` של הפרויקט.
- אחרי שחזור: ה-snapshot הציבורי מתעדכן בריצה הבאה של snapshot-publisher.

**בדיקה ששני קבצים זהים:** `python3 … verify a.json b.json` (מדפיס SAME או את הטבלאות ששונות).

## 3. תרגיל מלא: גיבוי, מחיקה, שחזור והשוואה שורה מול שורה

נעשה ב-23.12.2026 על אשכול Postgres 16 מקומי וזמני (לא staging, לא מסד אמיתי ולא המסד המשותף של המערכת המקומית), עם כל 44 המיגרציות וכל 78 המועמדים. הכלי: `scripts/backup/drill.sh`.

```bash
# נתונים אמיתיים מהמערכת המקומית (קריאה בלבד), ועוד נפח רקע
pg_dump -h 127.0.0.1 -p 54397 -U postgres -d gm_chain --data-only --schema=public --schema=auth -Fc -f seed-from-stack.dump
GM_DRILL_DIR=/tmp/gm-load-p5 GM_DRILL_PORT=54411 GM_DRILL_SEED=seed-from-stack.dump GM_DRILL_VOLUME="60 200 5" bash scripts/backup/drill.sh
GM_DRILL_DIR=/tmp/gm-load-p5b GM_DRILL_PORT=54412 GM_DRILL_SEED=seed-from-stack.dump GM_DRILL_VOLUME="220 200 5" bash scripts/backup/drill.sh
```
הכלי מסרב לרוץ על 54397 (המסד המשותף), ומוחק בסוף רק את האשכול שהוא עצמו יצר.

**מה נבדק בכל שחזור:** לכל אחת מ-137 הטבלאות ב-public וב-auth, מספר השורות ו-md5 של כל השורות ממוינות (`md5(string_agg(t::text, E'\n' order by t::text))`). לפני הגיבוי ואחרי כל שחזור, והשוואה של שתי הרשימות.

**הנתונים:** כל הנתונים של המערכת המקומית המשותפת (100 קמפיינים, 238 דיווחים, 218 משתמשים מהמסעות של הסוכנים), ועוד נפח רקע של קמפיינים עם משתתפים, דיווחים מאושרים, נקודות וכרטיסים (`seedBackground` מ-`scripts/load/lib.mjs`).

**התוצאות** (4 ליבות, דיסק מקומי, `fsync` כבוי כמו בכל המסדים הזמניים; זמנים בשניות):

| שלב | מסד 128MB (60,238 דיווחים, 208,275 שורות) | מסד 421MB (220,238 דיווחים, 753,235 שורות) |
|---|---|---|
| גיבוי א: `pg_dump --schema=public --schema=auth --no-owner --no-privileges -Fc` | 2.0 (קובץ 12MB) | 6.1 (קובץ 45MB) |
| גיבוי ב: `pg_dump --schema-only` ואז `pg_dump --data-only` | 0.8 (1.4MB + 52MB) | 1.5 (1.4MB + 188MB) |
| בדיקת הקובץ: `pg_restore --list` | 0.1 | 0.0 |
| מחיקה: `drop database gm_chain` | 1.0 | 0.5 |
| שחזור ב: `psql --single-transaction -v ON_ERROR_STOP=1`, סכמה, `SET session_replication_role = replica`, נתונים | 5.4, אפס שגיאות | 14.4, אפס שגיאות |
| **השוואה אחרי שחזור ב** | **זהה בכל 137 הטבלאות** | **זהה בכל 137 הטבלאות** |
| מחיקה שוב, ומסד חדש עם כל המיגרציות והמועמדים (`scripts/sql-chain.sh`, כולל 83 הבדיקות שלו) | 39.7 | 31.1 |
| שחזור א1, כמו שהיה כתוב כאן: `pg_restore --data-only --disable-triggers` | 4.5, **5 שגיאות** | 15.2, **5 שגיאות** |
| **השוואה אחרי א1** | **3 טבלאות שונות** (`gm_price_catalog`, `gm_r105_secret`, `gm_r84_kind_defaults`) | **אותן 3 טבלאות שונות** |
| שחזור א2, הדרך המתוקנת שבסעיף 1: ריקון, ואז `pg_restore --data-only --disable-triggers --single-transaction --exit-on-error` | 5.5, יצא ב-0 | 19.5, יצא ב-0 |
| **השוואה אחרי א2** | **זהה בכל 137 הטבלאות** | **זהה בכל 137 הטבלאות** |

**בשורה אחת:** מסד בגודל קרוב למכסה החינמית (421MB מתוך 500MB) נגבה ב-6 שניות וחוזר בפחות מדקה, כולל בניית המסד מחדש. הגיבוי עצמו תקין, אבל הוראת השחזור הישנה השאירה בשקט 3 טבלאות עם ערכים לא נכונים, ולכן הוחלפה.

**שחזור של קמפיין אחד** נבדק בנפרד: `backend/unified/tools/p2_infra/backup_roundtrip.sh` על אשכול מקומי חד-פעמי: 3 קמפיינים, גיבוי של אחד, שחזור למסד ריק ולמסד עם קמפיינים אחרים, גיבוי חוזר זהה (SAME), שחזור שני בלי שינוי, קובץ פגום נדחה, ושחזור מול כתובת תפוסה נדחה בלי לשנות כלום. הפלט: `backend/unified/evidence/unified/p2_infra_backup_restore.md`. בתרגיל הזה הוא לא הורץ שוב.

### מה תרגיל מקומי לא יכול להוכיח על הפרויקט האמיתי
- **הסכמה `auth`:** בשרת האמיתי היא שייכת ל-Supabase (`supabase_auth_admin`) ומתעדכנת על ידם. כאן היא העתק מקומי (`scripts/stack/supabase-shape.sql`). שחזור של שורות `auth.users` לפרויקט חדש עם גרסה אחרת של Auth, או בלי הרשאה על הטבלאות שלה, לא נבדק.
- **הרשאות:** התרגיל רץ כ-superuser. ב-Supabase המשתמש `postgres` אינו superuser מלא, ולכן `--disable-triggers` וריקון של טבלאות `auth` עלולים להיכשל שם. אם זה קורה: הדרך של Supabase CLI (`session_replication_role = replica`) היא זו ש-Supabase מתעדים.
- **קבצים:** תמונות הוכחה, לוגו ותמונת כיסוי ב-R2, והקובץ הציבורי ב-Storage, לא נמצאים במסד ולא בגיבוי. הקובץ הציבורי נבנה מחדש מעצמו בריצה הבאה של snapshot-publisher. שורות `storage.buckets` לא בגיבוי א, אבל המיגרציות יוצרות את הדליים.
- **סודות והגדרות:** סודות ה-Edge, הגדרות Auth, מפתחות ה-API, השעון של Cloudflare, ו-pg_cron (`backend/operations/r102_db_clock_install.sql` צריך לרוץ שוב בפרויקט החדש). מפתח ההצפנה של Vault לא נמצא באף גיבוי (ראו המסמך של Supabase למעלה).
- **זמן מול השרת האמיתי:** הזמנים כאן בלי רשת. גיבוי ושחזור דרך האינטרנט, ובמעבד המשותף של Supabase, יהיו איטיים יותר. לא נמדד.
- **גרסה:** בפרויקט האמיתי Postgres 17, ולכן צריך `pg_dump` 17. התרגיל רץ על 16.

## מה לא מכוסה
- קבצים ב-R2 (לוגו, תמונת כיסוי) ותמונות הוכחה: הם לא במסד. תמונות הוכחה נמחקות ממילא בסוף תקופת השמירה; לוגו ותמונת כיסוי אפשר להעלות מחדש.
- הגדרות הפרויקט (Auth, סודות של Edge, cron): נרשמות ב-`docs/OWNER_STEPS_HE.md`, לא בגיבוי.
