# R38 — חיבור הפרונט האמיתי לשרת, ותבנית "יום המעשים הטובים"
4.12.2026 | Claude, מנהל מוצר וארכיטקט | מועמד מקומי | **COMMERCIAL NO GO**

## מה נסגר במקבץ הזה, לפי מסע משתמש
עד היום הפרונט עבד רק בדמו (localStorage) ולא היה לו קוד חיבור לשרת. עכשיו יש לו מצב live אמיתי מעל `createProductRuntime` של R37, בלי מנוע, תור או DB נוספים.

| מסע | מה מחובר | מצב |
|---|---|---|
| מצב הרצה | live רק כשיש בבילד `VITE_GM_SUPABASE_URL` (https, `*.supabase.co`) ו-`VITE_GM_PUBLISHABLE_KEY` (`sb_publishable_`). אחרת דמו מלא ומסומן. ב-live, הקמפיין לדוגמה (`demo`) נשאר דמו מסומן, וכל קמפיין אחר הוא live **בלי fallback לדמו**. | CODE_TESTED |
| כניסה/הרשמה | Supabase Auth בלבד (`@supabase/auth-js`, בלי לקוח טבלאות). Google (PKCE) ומייל/סיסמה. הרשמה שולחת מייל אימות, והטיוטה נשמרת בדפדפן. `session_id` נקרא מה-JWT. החלפת משתמש או סשן סוגרת את כל ה-scopes. | CODE_TESTED (mock) |
| רשימת קמפיינים ודשבורד | `list-my-campaigns`, `get-admin-campaign` ו-`admin-mission-catalog` דרך scope של קמפיין. | CODE_TESTED (mock) |
| יצירת קמפיין (R35) | `create-campaign` עם `client_request_id` שנשמר ב-sessionStorage לפי טביעת SHA-256 של הטיוטה הקנונית. תשובה לא ודאית מובילה ללחיצה חוזרת עם **אותו מזהה ואותה טיוטה**. טיוטה שונה פירושה כוונה חדשה. הצלחה מוחקת את הכוונה. שם קבוע מוצע עובר דרך `admin-set-slug`. | CODE_TESTED (mock) |
| עריכה | `admin-update-campaign` עם `expected_version`, ומשימות דרך `admin-save-draft-mission` עם הגרסה של כל משימה. שדה שאין לו מקום בשרת (הודעה, פרסים, תקנון, קבוצות, תמונות) **נחסם לפני כל כתיבה**, עם הודעה כנה. | CODE_TESTED (mock) |
| הפעלה וביטול | `activate-free` (השרת דורש מייל מאומת) ו-`cancel-public-campaign`. הפעלה בתשלום וקופה חוזרות "לא זמין", ואין הצלחה מדומה. | CODE_TESTED (mock) |
| דף ציבורי ודף קבוצה | `runtime.subscribePublic(slug)`, אובייקט CDN אחד לכל slug, עם ביטול מנוי ב-unmount. אין public-get, אין DB ואין cache-busting. snapshot שפג תוקפו או הוסר מוצג כ"לא זמין" ולא מוצגים נתונים ישנים. ההתקדמות ליעד היא `totals.goal_impact`, ביחידת היעד. | CODE_TESTED + בדיקת דפדפן מול mock |
| הצטרפות (R35) | `enroll-participant` עם `enrollment_key` של 32 בתים (CSPRNG, 64 hex) ב-sessionStorage עד ACK. ניסיון חוזר מפורש משתמש באותו מפתח ו**טוקן Turnstile טרי**. אין retry אוטומטי. ה-run נקרא ב-`public-get` פעם אחת לכל הצטרפות מפורשת. בלי site key ההצטרפות "לא זמינה". | CODE_TESTED (mock) |
| שחזור פרופיל | `recover-profile`. השרת מסובב את שני הסודות, והמסך מציג את קוד השחזור החדש. | CODE_TESTED (mock) |
| דיווח | `openParticipant` → `enqueue` (UUID) → `flush`. accepted מוצג "ממתין לאישור", בלי נקודות. retry משאיר את אותו UUID, וניסיון חוזר רק בלחיצה ("נסו שוב"), בלי שליחה אוטומטית ב-online. אחרי תוצאה סופית מתבצע `acknowledge`. | CODE_TESTED (mock) |
| אישור/דחייה | `approve-submissions-batch` (עד 20) ו-`reject-submissions-batch` (עד 50, סיבה של 3 תווים ומעלה), דרך scope של הקמפיין. | CODE_TESTED (mock) |
| פיצ'רים | `admin-get-modules` ו-`admin-set-modules`, במיפוי פיצ'ר↔מודול. פיצ'ר בלי מודול בשרת (בונוס, בזק, חידון, גלגל) מוצג "לא זמין". הגרלות נשארות `legalApproved:false`. | CODE_TESTED (mock) |
| תבנית "יום המעשים הטובים" | עיצוב, preset וחיבור לאשף ולהגדרות, ועכשיו גם בשרת: **R38 candidate**. | CODE_TESTED (static) |

## החלטות ארכיטקטורה (בתוקף מהיום)
1. **מקור Session אחד**: Supabase Auth של אותו פרויקט. כל קריאת מוצר עוברת דרך ה-runtime. אין קריאות ישירות לטבלאות או ל-RPC מהדפדפן.
2. **מדיניות credentials של משתתף**: `gm:live:cred:v1:<campaignId>` ב-localStorage, נפרד לגמרי מהדמו. כל פרופיל מבודד, ומעבר בין פרופילים במכשיר משותף הוא בחירה מפורשת. "שכחה" מוחקת את הרשומה. אין credential ב-URL, בלוגים או ב-analytics. ה-token מתיר דיווח לפרופיל אחד בלבד ואינו הרשאת ניהול. מפתח ההצטרפות נשמר רק ב-sessionStorage עד ACK. **נדרשת קבלה**: מכשיר משותף ו-XSS/CSP לפני מסחרי.
3. **טעינה עצלה**: שכבת ה-live (232KB) נטענת רק בבילד live. הבילד הראשי חזר ל-505KB (במקום 854KB עם supabase-js המלא).
4. **הקוד של R37 מועתק כמות שהוא** דרך `scripts/sync-integration.mjs` ל-`src/vendor/gm`, עם `MANIFEST.sha256` (38 קבצים, JS בלבד). הסקריפט מסרב להעתיק SQL, `index.ts`, ‏`Deno.env` או מפתחות שירות.

## פערים מאומתים שנשארו פתוחים (סדר הסגירה הבא)
1. **אישור אוטומטי** (דרישה מאושרת): השרת כופה `MANUAL` גם ביצירה וגם ב-`gm_save_mission_s39`. `AUTO_TRUSTED` קיים בטבלה אבל לא נכתב, ובממשק live מוצג כרגע "אישור ידני" בלבד. הסגירה המוצעת: מועמד R39 שמתיר `AUTO_TRUSTED` רק למשימה ללא proof, עם `gm_approve` באותה טרנזקציה של הקליטה (אותו ledger ואותם מכסות). דורש קבלת PG17.
2. **שדות בלי מקום בשרת**: הודעה, פרסים ותקנון (ייתכן שדרך `admin-set-story`, צריך לאמת את הסכמה), עריכת קבוצות בטופס הגדרות, ותמונות (`admin-media-upload-url`, R2).
3. **דשבורד**: `team-dashboard` עדיין לא בשימוש. נתוני הסקירה באים מה-snapshot הציבורי, כך שקמפיין פעיל בלי snapshot מציג "לא זמין". תור הדיווחים מציג שם משימה בלי ניקוד.
4. **R35 results/control, Studio, חנות, הגרלות, בונוס**: המתאמים קיימים ב-runtime, השערים סגורים (`acceptedFeatures:{}`) ואין להם עדיין מסך live.
5. **תשלום Grow**: חסום ("לא זמין") עד sandbox מאושר.
6. **snapshot transport**: Supabase Storage (`givemitz-public-snapshots`). הפרונט לא נוגע ב-URI. ההכרעה על R2 נשארת לאחר מדידת עלות.

## ראיות (הורצו מחדש בסביבה הזו, 4.12.2026, Linux, Node v22.23.5, Python 3)
- אימות מקור: SHA256 חיצוני של R37 תואם (`f2950765…8818`), ו-574/574 ב-`SHA256SUMS.txt`. העותק המקורי נשמר לקריאה בלבד.
- Backend: `cd unified && node --test tests/*.test.mjs` → **512/512, exit 0** (507 קודמות ו-5 של R38). MCP: `node --test oauth-consent.test.mjs` → **6/6**. `operations`: `r34_verify_release_test` → **5/5 OK**, ו-`r12_runner_test` ו-`r35_creation_acceptance_test` → OK. `python3 -B operations/r34_verify_release.py` → 46 + 16 + 3, exit 0.
- Frontend: `npx tsc -b` → exit 0. `npx vitest run` → **23/23**. `npm run build` ו-`npm run build:public` (בלי קובצי הגופנים) → exit 0. בדיקת Playwright במצב live מול mock (390 ו-1440): הדף הציבורי נטען מאובייקט CDN אחד, בלי שגיאות דף; 404 מוצג כ"הקישור לא תקין"; ההצטרפות חסומה בלי site key; בכל הריצה נשלחו לשרת רק שתי בקשות GET ל-storage.
- **לא הורץ**: PG17 (אין כאן PG17; קיים PG16), Deno/Edge, Turnstile חי, דפדפן מול staging, עומס. כל ה-PASS למעלה הן mock/static ואינן קבלת DB או Edge.

## מה נדרש מהבעלים, פעם אחת
1. **אישור להרצה מקומית מבודדת** של PG17 ריק (Docker או התקנה במחשב שלך): 46 + 16 מועמדים לפי `r34_release_plan.json`, ולאחריהם runners של R35, R36 ו-R37, ובדיקת R38 (יצירת קמפיין עם `theme_key='goodday'`).
2. **ערכי config ציבוריים ל-staging** (בלי סודות): URL, publishable key, Turnstile **site** key, דומיין ציבורי מאושר. רק כך אפשר לבנות בילד live לבדיקה פנימית.
3. **הכרעה עסקית** על אישור אוטומטי: האם לאפשר אותו למשימות ללא תמונה (R39)?
