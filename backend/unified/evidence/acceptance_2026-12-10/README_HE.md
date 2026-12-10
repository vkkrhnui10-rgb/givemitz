# ריצת קבלה, 10.12.2026 (ענף claude/staging-acceptance, בסיס r39-auto-approval @ 5c50435)

אין כאן קבלת staging מקצה לקצה. מה שרץ: בדיקות מקומיות, קריאה בלבד מ־staging דרך Supabase, ופרונט בנוי מול שרת מדומה.

## גישה ל־staging
- HTTPS ישיר ל־`npzqmbtnmmdonupjpvlz.supabase.co` חסום מסביבת הענן הזו (פרוקסי מחזיר 403). לכן אי אפשר להריץ את `tools/s39_e2e_staging.mjs` מכאן.
- קריאה דרך Supabase (SQL לקריאה בלבד, רשימות ויועצים) עובדת. לא נכתב שום דבר ל־staging.

## staging, קריאה בלבד (21:46–22:10 UTC)
- PG 17.12, פעיל. מיגרציות: 46 בסיס + R3..R47 (רשימת המיגרציות).
- אחרי זה סשן אחר החיל R48/R49 ופרס campaign-api v26 (ראיה בענף `claude/r48-personal-goal-double-hour`, `r48_r49_staging_apply.txt`). לכן ב־staging יש 3 פונקציות נוספות: `gm_r49_double_hour`, `gm_set_personal_goal`, `gm_set_campaign_personal_goal`.
- טביעת קטלוג public ב־staging עכשיו: 164 פונקציות, 441 עמודות, 135 אינדקסים, 364 אילוצים.
- טביעה מקומית PG16 של הבסיס (46 מיגרציות + R3..R47, `tools/local_pg16_harness.sh` שהורץ כאן מחדש): 161 / 436 / 133 / 360. זהה למספרים בראיה `r47_staging_pg17_results.txt`. ההפרש מ־staging מוסבר ב־R48/R49 בלבד (3 פונקציות). לא בדקתי את 5 העמודות, 2 האינדקסים ו־4 האילוצים שמעבר לזה מול קובץ R48/R49.
- הרשאות: 0 פונקציות public שמותרות ל־anon או ל־authenticated, ו־0 הרשאות טבלה ל־anon/authenticated. כל הגישה עוברת דרך Edge.
- יועץ אבטחה: רק INFO (RLS בלי policy ב־54 טבלאות, כלומר חסום לכולם, כמתוכנן). אין WARN או ERROR.
- יועץ ביצועים: רק INFO (73 מפתחות זרים בלי אינדקס, 15 אינדקסים שלא נוצלו כי אין נתונים).
- נתונים: 0 משתמשים, 0 ארגונים, 0 קמפיינים, 0 מפעילים, 0 MFA מאומת, 0 קבצי snapshot.
- **cron: אין אף job מותקן.** בלי מתזמן, ה־snapshot הציבורי לא יתעדכן לבד (R15/R17 scheduler נשארו "operator_review_only").
- buckets: givemitz-public-snapshots, givemitz-campaign-media, givemitz-campaign-logos (כולם public).

## מקומי
- `npx vitest run`: 72/72 עוברות.
- `node --test backend/unified/tests/*.test.mjs`: 528/528 עוברות.
- `npm run build` על הבסיס **נכשל**: `src/pages/screen/ScreenPage.tsx(12,28): TS6133 'ago' is declared but never read`. תוקן בענף הזה בשורה אחת (אותו תיקון כמו 82058ad בענף r48). אחרי התיקון `tsc -b` ו־`build:public` עוברים.

## סריקת UI (`tests/acceptance/ui-sweep.mjs`, תוצאה ב־`ui-sweep.json`)
54 טעינות: 11 מסכי דמו ו־7 תרחישים חיים, כל אחד ב־390, 768 ו־1440.
- אין שגיאות JS, אין גלילה אופקית, לכל מסך יש h1, הכל RTL.
- חי, snapshot תקין: מוצגים השם, היעד 777, ההתקדמות 211 (27%) ונקודות הקבוצות 401 ו־212 מה־fixture. עם 2 קבוצות ומעלה הדף מציג לוח קבוצות במקום סכום משתתפים ונקודות (בכוונה; עם קבוצה אחת נבדק ידנית שמוצגים 31 ו־613). אין שם של קמפיין הדמו.
- חי, שרת למטה (503): "משהו השתבש בטעינה" בלי נתונים. slug לא קיים (404): "הקישור לא תקין".
- **באג: בבילד החי, דף הקמפיין מציג "מצב הדגמה: עדיין אין שרת מחובר, ולכן הנתונים נשמרים רק בדפדפן הזה."** (`src/pages/campaign/CampaignPage.tsx:504`, הבאנר נבחר רק לפי `isExample` ולא לפי מצב חי). זה מטעה משתתף אמיתי ומנוגד לכלל "אין דמו שמוצג כאמיתי".
- axe (wcag2a/aa/21a/21aa): `label-content-name-mismatch` (serious) בכפתורי הדיווח בדף הקמפיין (6 בדמו, 1 בחי), ו־`color-contrast` (serious) ב־3 מספרי שלבים ב־`#/branches`. זה סותר את "axe 0" שבמטריצה.
- favicon: `build:public` מגדיר `publicDir: false`, ולכן `favicon.svg` חסר בבילד הציבורי (404).

## Lighthouse (`tests/acceptance/lighthouse.mjs`, תוצאה ב־`lighthouse.json`)
שרת סטטי מקומי בלי דחיסה, ולכן מספרי המובייל נמוכים ממה שיהיה ב־CDN. אינדיקציה בלבד.
| דף | מובייל: ביצועים / נגישות / BP / SEO | דסקטופ |
|---|---|---|
| דמו `#/` | 69 / 100 / 96 / 100 (LCP 5.3s) | 98 / 100 / 100 / 100 |
| דמו `#/c/demo` | 70 / 100 / 100 / 63 | 98 / 100 / 100 / 63 |
| דמו `#/start` | 71 / 100 / 100 / 100 | 98 / 100 / 100 / 100 |
| חי `#/` | 63 / 100 / 96 / 100 (LCP 6.7s) | 96 / 100 / 100 / 100 |
SEO 63 בקמפיין הדמו נובע מ־is-crawlable (noindex). המלצות חוזרות: דחיסת טקסט ו־cache ארוך ב־CDN, תמונות בפורמט מודרני ועם מידות, preload לתמונת ה־LCP.

## לא נבדק (צריך staging או את הלל)
- Edge מקצה לקצה (`s39_e2e_staging.mjs`): צריך גישת HTTPS ל־staging, שני חשבונות בעלים מאומתים, 2 טוקני Turnstile טריים ואישור ליצירת נתוני בדיקה ולניקוי.
- Turnstile חי, חשבון מפעיל + MFA: רק הלל, בדשבורד.
- התקנת מתזמן ה־snapshot (cron) ב־staging: צריך אישור.
- החלטה על proof_mode ב־snapshot v2.
- קורא מסך ידני, מקרן אמיתי, רשת חלשה אמיתית.
- התאמה בין קוד campaign-api שבריפו לגרסה הפרוסה: לא השוויתי.
