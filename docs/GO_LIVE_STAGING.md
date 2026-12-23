# העלאת staging: הסדר המדויק

המסמך הזה אומר מה עושים, ובאיזה סדר, כדי להביא את staging (`npzqmbtnmmdonupjpvlz`) למצב של הענף `claude/integration`.
כל צעד שמסומן **[הלל]** דורש את האישור שלך או את הפעולה שלך. אף אחד אחר לא מבצע אותו.
אין כאן אף ערך של סוד: רק שמות. הערכים נמצאים אצלך ונכנסים רק לדשבורד של Supabase, ל-Cloudflare ול-GitHub.

איך עושים כל פעולה בפירוט: [RUNBOOK.md](RUNBOOK.md). רשימת הבדיקה הכללית לשחרור: [RELEASE_CHECKLIST.md](RELEASE_CHECKLIST.md).
אם משהו נשבר באמצע: [INCIDENTS.md](INCIDENTS.md), ועוצרים. לא ממשיכים לשלב הבא.

## 0. לפני שמתחילים

1. כל הבדיקות של `ci.yml` ירוקות על `claude/integration` (טיפוסים, vitest, בדיקות שרת, טוקנים, בניית staging, e2e, שרשרת SQL).
2. גיבוי מלא של מסד ה-staging, ובדיקה שלו עם `pg_restore --list` (RUNBOOK §5).
3. בודקים מה כבר הוחל: ב-Supabase › Database › Migrations, ובראש `backend/unified/supabase/candidates/PENDING.md`.
   לפי PENDING.md (15.12.2026), על staging כבר הוחלו כל המועמדים עד R76, חוץ מ-R44, R70 ו-R71.

## 1. מועמדי SQL: הסדר להחלה

**[הלל]** אישור לכל קובץ בנפרד. מחילים אחד אחד, בסדר שבטבלה. הסדר הוא לפי המספר, וזה גם הסדר שבו `scripts/sql-chain.sh`
בודק אותם (כל השרשרת עוברת על Postgres 16 זמני ב-CI). כל קובץ מתחיל בשומר סטייה: אם הוא נכשל, עוצרים. לא עוקפים אותו ולא עורכים את הקובץ.

| # | קובץ | צריך לפניו (כבר על staging) | מה לבדוק מיד אחרי |
|---|---|---|---|
| 1 | `r77_realtime_initplan_fk_candidate.sql` | R72, R73, R74, R76 | חידון חי: שחקן מצטרף ועונה, המסך הגדול מתעדכן |
| 2 | `r78_flexible_raffle_tickets_candidate.sql` | R37, R75 | בעל קמפיין נותן 2 כרטיסים עם סיבה, והמשתתף רואה אותם |
| 3 | `r79_raffle_review_candidate.sql` | R27, R29, R36 | בדשבורד: מצב אישור ההגרלה נטען |
| 4 | `r80_staff_ticket_grants_candidate.sql` | R78 (בשורה 2 כאן), S43, R63 | מדריך לא יכול לתת כרטיסים עד שהבעלים מדליק את המתג |
| 5 | `r81_team_dashboard_run_candidate.sql` | R55, S45 | מסך הצוות של מדריך נטען |
| 6 | `r82_operator_view_candidate.sql` | S43, S46, R27, R29, R36 | קונסולה › בית: "הגרלות שמחכות לאישור" נטען |
| 7 | `r83_join_network_limit_candidate.sql` | R62 | הצטרפות רגילה עובדת |
| 8 | `r84_kind_defaults_candidate.sql` | S43, S46, R82 (בשורה 6 כאן), והגוף הנוכחי של `gm_default_campaign_modules` (נבדק ב-md5) | קמפיין חדש מקבל את התוספות המומלצות לסוג הארגון |

אחרי כל קובץ, ב-SQL Editor של staging (קריאה בלבד):
- `scripts/security/catalog-audit.sql`: אין פונקציה שפתוחה ל-anon או ל-authenticated, ולכל טבלה יש RLS (FAIL ידוע אחד עד R91: שני sequences, L18 בדוח הסיום).
- Advisors › Security: אין אזהרה חדשה.
- שורה ב-`PENDING.md`: מה הוחל ומתי.

**לא מחילים עכשיו** (כל אחד מחכה להחלטה שלך):
- `r44_campaign_search_candidate.sql` (הופעה בגוגל): מחכה לדומיין אמיתי ולניתוב `/c/*` ב-Cloudflare. ראו `backend/unified/docs/R44_SEO_HE.md`.
- `r70_box_draw_candidate.sql` ו-`r71_daily_catch_candidate.sql`: עוד לא נבדקו על מסד אמיתי מלא, רק בשרשרת המקומית.
- המועמדים החדשים של סיום 2. כל אחד נכנס ל-PENDING.md עם הסטטוס NOT applied רק כשהבקשה שלו ממוזגת. מחילים אותם אחרי R84, בסדר הזה, ובאותו נוהל:

  | # | קובץ | בקשה | תלוי ב | מה בודקים אחרי |
  |---|---|---|---|---|
  | 1 | `r70_box_draw_candidate.sql` (מתוקן, A1) | 18 | R56 | `candidates/tests/r70_test.sql` |
  | 2 | `r85_box_grant_staff_scope_candidate.sql` (M4) | 18 | R56, S43 | `r85_test.sql` |
  | 3 | `r86_ticket_table_scope_candidate.sql` (M5) | 18 | R75, R78, S43 | `r86_test.sql` |
  | 4 | `r87_run_window_candidate.sql` (M6) | 18 | R71, R74, R78, R80, R85 | `r87_test.sql`. **צריך את R71**, שעדיין ברשימת "לא עכשיו": בלי החלטה על R71 אי אפשר להחיל את R87 |
  | 5 | `r88_raffle_ticket_caps_candidate.sql` (M7) | 18 | R37, R78 | `r88_test.sql` |
  | 6 | `r89_erase_quiz_names_candidate.sql` (M8) | 18 | R63, R72 | `r89_test.sql` |
  | 7 | `r90_quiz_realtime_role_candidate.sql` (M2) | 19 | R72, R76, R77 | `r90_test.sql`. **מיד אחריו** פורסים את campaign-api, campaign-workspace ו-participant-live-state |
  | 8 | `r91_sequence_grants_candidate.sql` (L18) | 22 | R66, R67 | `r91_test.sql`, ובדיקה 5 בקטלוג (sequence-grants) עוברת ל-PASS |

  התלויות בטבלה הועתקו מעמודת Needs ב-PENDING.md של כל בקשה. לפני ההחלה בודקים שוב מול PENDING.md אחרי המיזוג, כי הוא הקובע.
  R44 ו-R79 תוקנו במקום בבקשה 22 (L2, I5), ונשארים באותו מקום בסדר.

## 2. סודות של פונקציות השרת (שמות בלבד)

**[הלל]** רק אתה מזין ערכים, ב-Supabase › Edge Functions › Secrets. הרשימה המלאה לפי תחום: RUNBOOK §3.
למה שפתוח היום ב-staging (הדגלים ב-`.env.staging`) צריך לבדוק שקיימים:

| תחום | שמות |
|---|---|
| בסיס | `GIVEMITZ_ENVIRONMENT` (הערך `staging`), `GIVEMITZ_ALLOWED_ORIGINS` (בלי `*`), `GIVEMITZ_PUBLISHABLE_KEY` |
| הגנה | `GIVEMITZ_TURNSTILE_SECRET`, `GIVEMITZ_RECOVERY_DERIVATION_SECRET`, `GIVEMITZ_RATE_LIMIT_SECRET` |
| תמונת מצב | `GIVEMITZ_SNAPSHOT_JOB_SECRET` (אותו ערך כמו `JOB_SECRET` של ה-Worker) |
| חידון חי | `GIVEMITZ_QUIZ_RT_SECRET` |
| הגרלות | `GIVEMITZ_ENABLE_RAFFLE_DRAWS`, `GIVEMITZ_R29_DAILY_RAFFLES_ENABLED`, `GIVEMITZ_R36_FINAL_RAFFLES_ENABLED` |
| קונסולה ומסחר | `GIVEMITZ_R60_ADMIN_ENABLED`, `GIVEMITZ_R60_COMMERCE_ENABLED` |
| שאר הדגלים שפתוחים ב-staging | `GIVEMITZ_R21_RESULTS_ENABLED`, `GIVEMITZ_R4_STUDIO_V2_SAVE_ENABLED`, `GIVEMITZ_R28_STUDIO_HISTORY_ENABLED`, `GIVEMITZ_R30_REWARD_SHOP_ENABLED` |

נשארים סגורים עד שיש להם סודות משלהם (כמו שכתוב ב-`.env.staging`): תמונות ציבוריות והוכחה בתמונה (R2), תשלומים (Grow בסביבת בדיקה), חיבור Claude (MCP).

## 3. פריסת הפונקציות

**[הלל]** אישור לפריסה. אחרי שהמועמדים הוחלו (שלב 1), כי חלק מהפעולות החדשות קוראות לפונקציות SQL שלהם.

הדרך המומלצת: GitHub › Actions › "Deploy Edge Functions to staging (manual)" › Run workflow, ובשדה האישור מקלידים את מזהה הפרויקט
`npzqmbtnmmdonupjpvlz`. הקובץ פורס את כל התיקיות שתחת `backend/unified/supabase/functions` (חוץ מ-`_shared`), עם הטוקן מהסוד `SUPABASE_ACCESS_TOKEN`.

אותה פקודה מהמחשב שלך, אם צריך (הטוקן נכנס בהתחברות של ה-CLI, לא בפקודה):

```bash
supabase functions deploy campaign-api campaign-media campaign-proof campaign-seo campaign-workspace commerce-api givemitz-mcp grow-make-billing housekeeping platform-admin quiz-phone snapshot-publisher studio-editor \
  --workdir backend/unified --project-ref npzqmbtnmmdonupjpvlz --no-verify-jwt --use-api --yes
```

אחרי הפריסה: הגרסה של כל פונקציה תואמת לענף (RELEASE_CHECKLIST §3).
מה הפריסה הזאת מביאה, בין השאר: קודי השגיאה של המודולים שמגיעים לאפליקציה כמו שהם (חלק ו, בקשת מיזוג 14), והפעולות של R78–R84.

## 4. האתר: הוספת operator-view

`.env.staging` הוא קובץ של ערכים ציבוריים בלבד. **אחרי ש-R82 ו-R84 הוחלו והפונקציות נפרסו**, מוסיפים בסוף השורה:

```
VITE_GM_ACCEPTED_EXTRA=...,raffle-draws,operator-view
```

`operator-view` פותח בקונסולה את "הגרלות שמחכות לאישור", את מבט הקריאה בלבד על קמפיין של לקוח ואת התוספות המומלצות לפי סוג ארגון.
לפני R82/R84 הוא היה מראה "המודול לא מחובר", ולכן הסדר חשוב.
אחר כך `npm run build:staging` והעלאה ל-Cloudflare Pages, כרגיל.

## 5. בדיקת עשן אוטומטית (קריאה בלבד)

```bash
npm run e2e:install                                   # פעם אחת: Chromium לבדיקות
SMOKE_URL=https://<כתובת ה-staging> node scripts/smoke-staging.mjs
SMOKE_URL=https://<כתובת ה-staging> SMOKE_CAMPAIGN=<slug של קמפיין קיים> node scripts/smoke-staging.mjs
```

הסקריפט בודק שהדפים נטענים, שכותרות האבטחה קיימות ושה-CSP מתיר `wss://`, שכל נתיב hash עולה בלי שגיאות בקונסול,
ושכל קובץ שה-HTML טוען עונה. הוא לא שולח שום כתיבה: כל בקשה שאינה קריאה נחסמת ונספרת ככישלון. יציאה 0 = הכול עבר.

## 6. בדיקה ידנית בדפדפן

בטלפון (או בחלון ברוחב 390) ובמחשב (1440). בכל מסך: הכול בעברית ומימין לשמאל, אין קוד באנגלית בטקסט שמשתמש רואה, אין גלילה לצדדים,
ואין שגיאה בקונסול. כל מה שכותב נבדק בקמפיין בדיקה שלך, לא בקמפיין של לקוח.

**ציבורי**
- [ ] מסך הבית: נטען מהר, הטלפון מראה תמונה של דף הקמפיין, וכפתור "לנסות את דף הקמפיין" פותח את הדף החי.
- [ ] מחירים, עזרה, תנאים, פרטיות, נגישות, ודפי הקהלים (`/for/...`).
- [ ] דף קמפיין: מצטרפים עם שם (Turnstile עובר), מדווחים על משימה, השעון לא "קופץ", הדיווח מופיע אצל המנהל.
- [ ] דף קבוצה ומסך גדול (`/tv`): מתעדכנים בלי לרענן.
- [ ] תוספות בדף הקמפיין לפי מה שפתוח: תהילים (הפרק נטען כשמקבלים אותו), גלגל יומי, כרטיסי הגרלה, חנות פרסים, תיבות הפתעה.

**בעל קמפיין**
- [ ] כניסה, יצירת קמפיין באשף, ושכפול קמפיין.
- [ ] דשבורד: סקירה, משימות, אישורים (אישור ודחייה), משתתפים, תובנות, סטודיו (שמירה והיסטוריה), חידון, תוספות, הגדרות.
- [ ] הגרלות: התקנון נשמר, מצב האישור נטען (R79), נתינת כרטיסים ידנית (R78), ומתג "מדריכים נותנים כרטיסים" (R80).
- [ ] צוות: הזמנת מדריך, מסך המדריך נטען עם הקבוצה שלו (R81).
- [ ] חידון חי: מנחה פותח משחק, שני טלפונים מצטרפים בקוד, עונים, הלוח מתעדכן, והמסך הגדול עובר שאלה בלי השהיה.
- [ ] בתי ספר: מורה מסמן נוכחות, תלמיד מצטרף עם קוד כיתה.
- [ ] מבצע עירוני: יצירה, הזמנה, הצטרפות יחידה ואישור שלה, מסך עירוני.
- [ ] רכישות: רשימת הרכישות נטענת (בלי לשלם).

**מפעיל (חשבון עם אימות דו-שלבי)**
- [ ] קונסולה › בית: הגרלות שמחכות לאישור (R82).
- [ ] מבט על קמפיין של לקוח: דורש סיבה, ונרשם ביומן (R82).
- [ ] סוגי ארגונים: שינוי התוספות המומלצות לסוג אחד נשמר (R84).
- [ ] לקוחות: כרטיס לקוח מראה "שולם" לפי ההזמנות שאומתו (חלק ו), ופניות, קופונים והסכמים נטענים.

## 7. אחרי ההעלאה

- [ ] `PENDING.md` מעודכן: מה הוחל, מתי, ומה הבדיקה הראתה.
- [ ] תיעוד הפריסה (גרסת כל פונקציה) נשמר ב-`evidence/unified/`.
- [ ] אם משהו לא עבר: חוזרים לגרסה הקודמת של הפונקציה או של האתר (RUNBOOK §4), ולא מחילים מועמד נוסף עד שמבינים למה.
