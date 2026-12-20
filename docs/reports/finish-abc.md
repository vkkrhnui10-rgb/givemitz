# דוח סיום GiveMitz: חלקים א, ב, ג

נכתב בענפים duet/finish-1-sql, duet/finish-1-e2e ו-duet/finish-1-faults. שום קובץ קיים ב-src או ב-backend לא שונה.

## חלק א: שרשרת SQL ב-CI

### מה נוסף
- `scripts/sql-chain.sh`: מרים Postgres 16 זמני, יוצר מסד UTF8 עם תחליף ל-Supabase (סכמות auth/storage/net/cron ותפקידי anon/authenticated/service_role, מתוך `backend/unified/tools/local_pg16_base.sql`), מחיל את כל המיגרציות, אחר כך את כל המועמדים לפי המספר, ומריץ כל קובץ ב-`candidates/tests/` על עותק נקי של השרשרת המלאה. כל בדיקה מדפיסה `PASS` או `FAIL`, והסקריפט יוצא בקוד 1 אם משהו נכשל.
- `npm run test:sql` מריץ אותו.
- ג'וב `sql-chain` ב-`.github/workflows/ci.yml` עם שירות `postgres:16`. הדוח נכתב גם לסיכום הג'וב ב-GitHub.
- רשות: `SQL_CHAIN_EXTRA=1` מריץ גם את 47 בדיקות ה-SQL הישנות (`backend/unified/tests/*_pg17.sql`) על השרשרת המלאה, לידיעה בלבד. ב-CI זה פועל. `SQL_CHAIN_MAX_R=69` עוצר אחרי מועמד מסוים.

### איך מריצים
```
npm run test:sql
```
צריך Postgres 16 מותקן (initdb). בלי שום הגדרה, בלי רשת: socket מקומי בתיקייה זמנית שנמחקת בסוף.

### מה רץ בפועל (20.12.2026, מקומית, Postgres 16.16)
- 44 מיגרציות (2 קבצי הכנה להרחבות של Supabase מדולגים, כמו ב-harness הקיים).
- 57 מועמדים, מ-r3 עד r84, בלי שגיאה.
- 8 מתוך 8 בדיקות ב-`candidates/tests` עברו: r73_r76, r78, r79, r80, r81, r82, r83, r84.
- בדיקות ישנות על השרשרת המלאה: 45 מתוך 47 עברו (פירוט למטה).
- גם מול שרת TCP על 127.0.0.1 (כמו השירות ב-CI): אותן תוצאות.
- בדיקה שלילית: הוספתי זמנית בדיקה שנכשלת בכוונה, והסקריפט יצא בקוד 1 וסימן FAIL. הקובץ נמחק.

### הסדר
הסקריפט מחיל את המועמדים לפי המספר שבשם. זה הסדר שבו הוחלו על staging, וזה גם הסדר בטבלה ב-`candidates/PENDING.md`. הטבלה שם מפרטת רק את R44 ו-R70 עד R84, ולא את r3 עד r69 שכבר הוחלו. לכן הסקריפט בודק שכל קובץ שהטבלה מזכירה קיים ושהטבלה עולה במספרים, ונכשל אם לא.

### מועמדים בלי בדיקה ב-candidates/tests (46 מתוך 57)
לכל המועמדים r3 עד r72 ו-r77 אין קובץ ב-`candidates/tests`. לרובם יש בדיקה ישנה ב-`backend/unified/tests` (SQL או node). בלי שום בדיקה שמזכירה אותם לפי המספר:

| מועמד | מה | הערה |
|---|---|---|
| r4_studio | סטודיו | אין בדיקה |
| r47_queue_index | אינדקס לתור | אינדקס בלבד, אין בדיקה |
| r70_box_draw | הגרלת פרס בתיבה | לפי PENDING.md: רק בדיקות יחידה, לא על מסד |
| r71_daily_catch | "תפוס ראשון" יומי | לפי PENDING.md: לא נבדק על מסד |
| r77_realtime_initplan_fk | ביצועים ל-Realtime | נבדק ידנית לפי PENDING.md, אין קובץ בדיקה |

המלצה: להעביר לפחות את r70 ו-r71 לבדיקה ב-`candidates/tests` לפני שמחילים אותם על staging, כי הם עדיין לא הוחלו.

### ממצאים מחלק א

| חומרה | ממצא | קובץ ושורה | תיקון מוצע |
|---|---|---|---|
| בינונית | הבדיקה הישנה של R56 נכשלת על השרשרת המלאה: אחרי R70, תגמול מסוג `raffle_ticket` נדחה עם `Invalid box` (22023) במקום "נעול" (P2302). עד r69 היא עוברת. הקופסה עדיין נדחית, אז זה לא פתח אבטחה, אבל הלקוח יקבל הודעה אחרת. | `backend/unified/supabase/candidates/r70_box_draw_candidate.sql` שורה 59 (ה-ELSE ב-gm_r56_validate), מול `backend/unified/tests/r56_surprise_boxes_pg17.sql` שורה 39 | להחליט: אם "נעול" עדיין נכון, להוסיף ב-R70 `IF k IN ('raffle_ticket') THEN RAISE EXCEPTION 'Random rewards are locked' USING errcode='P2302'` לפני ה-ELSE. אחרת לעדכן את הבדיקה הישנה לצפות 22023. R70 עוד לא הוחל, אז אפשר לתקן במקום. |
| נמוכה | הבדיקה הישנה של R35 מסרבת לרוץ על Postgres 16 (בודקת PG17 ו-`cron.job.active`). ידוע מ-HANDOFF. | `backend/unified/tests/r35_creation_idempotency_pg17.sql` שורה 7 | להוסיף ל-r35 בדיקה ב-`candidates/tests` שלא תלויה בגרסה, או להוסיף `active` לטבלת cron בתחליף. |
| נמוכה | על מסד בקידוד SQL_ASCII (ברירת המחדל של initdb במכונה בלי locale) שלוש בדיקות נכשלות, כי אורך טקסט עברי נמדד בבתים. Supabase הוא UTF8, אז זה לא באג במוצר. הסקריפט יוצר את המסד ב-UTF8 תמיד. | `scripts/sql-chain.sh` | אין צורך. רק לא להריץ את הבדיקות על מסד שאינו UTF8. |
| מידע | בדיקות ישנות שנכתבו בלי BEGIN משלהן (s41, s42, s46 עד s50, r2, r49) רצות עכשיו בתוך טרנזקציה אחת (`psql -1`), כי s41 משתמש ב-SET LOCAL ROLE. | `scripts/sql-chain.sh` | אין צורך. |
