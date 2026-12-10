# GiveMitz — מטריצת אמת אחת (מעודכנת ל-R42, 2026-12-04; ריצת קבלה 2026-12-10)

מצבים: MISSING / PARTIAL / CODE_TESTED / LOCAL_ACCEPTED / STAGING_ACCEPTED / BLOCKED. **אין אף שורה ב-LOCAL_ACCEPTED או STAGING_ACCEPTED**: PG17, Deno/Edge, Turnstile חי ו-staging לא הורצו בסביבה הזו. CODE_TESTED = הקוד בשכבה המצוינת נבדק בבדיקות יחידה/חוזה/mock בלבד. מקור לשורות שרת: R34_COMPLETION, R35–R39. מקור לשורות פרונט: R38/R39/R42 וה-commits בענף `r39-auto-approval`.

**עדכון 2026-12-10 (ענף `claude/staging-acceptance`):** עדיין **אף שורה** לא ב-LOCAL_ACCEPTED או STAGING_ACCEPTED. בדיקות ה-SQL (`*_pg17.sql`) עברו על staging PG17 בתוך BEGIN..ROLLBACK (`evidence/r47_staging_pg17_results.txt`), וטביעת הקטלוג המקומית שוחזרה כאן (161/436/133/360). זו קבלת DB בלבד, בלי Edge, Turnstile ודפדפן, ולכן מסומן "SQL PASS staging" ולא STAGING_ACCEPTED. ראיות הריצה: `evidence/acceptance_2026-12-10/`.

| תחום | רכיב | שרת | פרונט | ראיה | הצעד הבא |
|---|---|---|---|---|---|
| אשף/קמפיינים | אשף 4 שאלות + יצירה אידמפוטנטית (R35) | CODE_TESTED, SQL BLOCKED | CODE_TESTED | `tests/live-adapter.test.ts`, `r35_*` | PG17 + Turnstile חי |
| | תבניות ו-preview מסומן | PARTIAL (R32 מקומי) | CODE_TESTED (7 תבניות, preview בדשבורד) | R38 | קבלת RTL ב-staging |
| | שכפול config | PARTIAL (R32 טיוטה מוגבלת; אין שכפול אטומי בשרת) | CODE_TESTED (אשף רגיל, רשימת "לא מועתק") | `tests/clone.test.ts` | שכפול טרנזקציוני בשרת אם יאושר |
| | ריבוי קמפיינים ועימוד | PARTIAL | PARTIAL (רשימה בלי עימוד) | R34 | עימוד בשרת ובפרונט |
| משימות | בנאי, ניקוד, חזרה, מגבלה יומית | CODE_TESTED | CODE_TESTED | live-adapter tests | PG17 |
| | אישור אוטומטי לפי משימה/הכל (R39) | CODE_TESTED, SQL הוחל ב-staging (אין בדיקת pg17 ל-R39) | CODE_TESTED | `r39-auto-approval.test.mjs`, R39 | PG17 + פתיחת שער `auto-approval` |
| | תזמון פתיחה | PARTIAL (S37) | CODE_TESTED (שדה "נפתחת בתאריך", הסתרה בדף עד הפתיחה) | — | תאריך סיום למשימה (חסר בשרת) |
| | הוכחת תמונה (proof) | CODE_TESTED, כבוי | MISSING (כבוי בכוונה) | R34 | אחרי קבלת R3/R34 |
| | אישור מרובה בטוח | CODE_TESTED (batch 20/50) | CODE_TESTED | live-adapter tests | — |
| משתתף | הצטרפות + Turnstile טרי + מפתח הצטרפות | CODE_TESTED, SQL BLOCKED | CODE_TESTED | `e2e-live-participant.mock.py` | Turnstile חי ב-staging |
| | דיווח לא ודאי, אותו UUID בניסיון חוזר | CODE_TESTED | CODE_TESTED | `evidence/r41/live_participant_journey_mock.txt` | דפדפן אמיתי + רשת חלשה |
| | שחזור פרופיל וכמה פרופילים | CODE_TESTED | CODE_TESTED | R38 | בדיקת מכשיר משותף |
| | outbox מוצפן R34 (IndexedDB/Web Locks) | CODE_TESTED (memory adapter) | MISSING (לא מופעל) | R34 | קבלת דפדפן אמיתי |
| ניקוד/תחרות | ledger יחיד, דירוג קבוצות/אישי | CODE_TESTED | CODE_TESTED | — | PG17 מרוצים |
| | חלונות בונוס R33 | CODE_TESTED, SQL PASS staging (r33) | MISSING בכוונה | R33 | קודם snapshot שמציג את החלונות למשתתפים (R33 אוסר להפעיל לפני כן), ואז UI |
| משחקיות | פיצ'רים לפי מודולי שרת | PARTIAL | CODE_TESTED ("בקרוב" כשאין מודול) | R40 | השלמת מודולים לפי אישור |
| הגרלות | יומיות + סיום רב-פרסים (R29/R36/R37) | CODE_TESTED, SQL PASS staging (r27/r29/r36/r37) | MISSING (UI) | R36/R37 | UI אחרי קבלת SQL והכרעה משפטית לקטינים |
| חנות | R30/R31 | CODE_TESTED, SQL PASS staging (r31) | MISSING (UI) | R30/R31 | UI אחרי קבלה |
| סיום | אישור תוצאות R21 | CODE_TESTED חלקי | CODE_TESTED (כרטיס, אף פעם לא "סופי") | live-adapter tests | PG17 + פתיחת שער `results` |
| | freeze / פרסום מוסמך | MISSING | MISSING | R37 | חוזה שרת |
| יבוא/ייצוא | ייבוא קבוצות | PARTIAL (R32 CSV) | CODE_TESTED (הדבקה מאקסל/CSV, dedup, preview) | `tests/groups-import.test.ts` | — |
| | ייבוא משתתפים | MISSING | MISSING בכוונה | — | מודל הסכמה קודם |
| | ייצוא תוצאות מאושרות | CODE_TESTED חלקי (R21) | CODE_TESTED (רק כשיש אישור תואם: קבוצות, נקודות, גרסה וטביעת נתונים) | `src/pages/dashboard/parts/ResultsCertify.tsx` | PG17 + שער `results` |
| | ייצוא משתתפים למנהל | — (נתונים שכבר מוצגים לבעלים) | CODE_TESTED (BOM, הגנת נוסחאות) | `tests/csv.test.ts` | עימוד cursor עד 1000; מעבר לזה צריך ייצוא בשרת |
| שיתוף ותוצרים | קישור אחד, WhatsApp, QR מקומי + PNG | — | CODE_TESTED (פענוח QR) | R40/R41 | — |
| | קישור וQR לקבוצה | — | CODE_TESTED | פענוח `#/c/demo/g/g2` | — |
| | מסך גדול מ-snapshot | snapshot קיים | CODE_TESTED (1920/1280/390, axe 0) | `#/c/<slug>/tv` | בדיקה על מקרן אמיתי |
| | תעודת השתתפות | PARTIAL (R32 SVG) | CODE_TESTED (קנבס מקומי, נקודות מאושרות בלבד, "לדוגמה" בדמו, PNG) | בדיקת דפדפן | תעודת הצטיינות רק אחרי תוצאות מוסמכות |
| Studio | עורך/היסטוריה/ספריית סגנונות | PARTIAL (SQL PASS staging: s47, r28_history, r13) | MISSING (UI) | R28 | החלטת UX + פונטים מורשים |
| צוות/Control | הזמנה/ביטול/הסרה/קבלה | CODE_TESTED (S42/S45) | CODE_TESTED | live-adapter tests, בדיקת דפדפן | staging: מדריך מאשר דרך approve-submissions-batch |
| | תצוגת חבר צוות לפי היקף | CODE_TESTED | CODE_TESTED | `evidence/r41/live_staff_view_mock.json` | staging |
| | Control למפעיל + MFA | PARTIAL (S42/S45/S46; health/page של R22 סגורים) | CODE_TESTED (`#/control`: TOTP aal2, סקירה+תקינות, חשבונות עם השעיה מתועדת, קמפיינים+הארכה, הענקת חבילה אידמפוטנטית, הנחות לקמפיין, מחירון לקריאה) | `evidence/r41/live_control_mfa_mock.json` | staging: חשבון מפעיל אמיתי + MFA; עריכת מחירים/הנחות/הענקות אחרי קבלת המסחר |
| מסחר | Grow sandbox / הפעלה בתשלום | BLOCKED | חסום בכוונה (UnavailableError) | R23 | sandbox באישור בעלים |
| מדיה/אבטחה | העלאת תמונות ציבוריות | CODE_TESTED | CODE_TESTED, שער `public-media` סגור | live-adapter tests | R2 + אישור |
| | ACL staging, retention, backup | PARTIAL: ב-staging 0 פונקציות ו-0 טבלאות פתוחות ל-anon/authenticated; יועץ אבטחה INFO בלבד. retention/backup לא נבדקו | — | `evidence/acceptance_2026-12-10/` | retention/backup; התקנת cron (אין אף job ב-staging) באישור |
| נגישות/ביצועים | WCAG A/AA, 390/768/1440 | — | PARTIAL: 2026-12-10, 54 טעינות (wcag2a/aa/21a/21aa): label-content-name-mismatch בכפתורי הדיווח בדף הקמפיין, color-contrast ב-`#/branches`. אין גלילה אופקית, הכל RTL, h1 בכל מסך | `evidence/acceptance_2026-12-10/``ui-sweep.json` | לתקן את שתי ההפרות ולהריץ שוב; קורא מסך ידני |
| | פיצול קוד וביצועים | — | CODE_TESTED (ראשי 393KB). Lighthouse מקומי בלי דחיסה: דסקטופ 96–98, מובייל 63–71, נגישות 100 | `evidence/acceptance_2026-12-10/``lighthouse.json` | Lighthouse מול ה-CDN האמיתי |
| AI/MCP | MCP read-only | PARTIAL (6 בדיקות) | — | R16 | אין ספק חי בלי אישור |

## ממצאי ריצת הקבלה 2026-12-10 (פתוחים)
| ממצא | מצב | ראיה | מי |
|---|---|---|---|
| בבילד החי דף הקמפיין מציג "מצב הדגמה: עדיין אין שרת מחובר" גם כשהנתונים אמיתיים | FAIL | `CampaignPage.tsx:504`, `evidence/acceptance_2026-12-10/``ui-sweep.json` (live_demo_banner) | סשן הפרונט |
| `npm run build` נכשל בבסיס (`ScreenPage.tsx` TS6133 `ago`) | תוקן בענף הזה ובענף r48 | פלט tsc | — |
| `build:public` לא מעתיק את `public/` ולכן favicon.svg חסר | FAIL קטן | `vite.config.ts` (`publicDir: false`) | סשן הפרונט |
| HTTPS ל-staging חסום מסביבת הענן, לכן E2E של Edge לא רץ | BLOCKED | פלט curl/proxy 403 | הלל: לאפשר גישה או להריץ ממחשב שלו |
| אין cron ב-staging, ה-snapshot הציבורי לא יתעדכן לבד | פתוח | `cron.job` ריק | הלל: אישור התקנת מתזמן |
