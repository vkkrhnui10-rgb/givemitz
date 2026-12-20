# דוח סיום GiveMitz

דוח מאוחד של משימת הסיום (20.12.2026): כל הממצאים מששת החלקים, לפי חומרה. שום קובץ קיים ב-`src` או ב-`backend` לא שונה, לא נעשתה פריסה, ולא הייתה פנייה למסד נתונים אמיתי או ל-Supabase אמיתי. כל ממצא כאן הוא הצעה לתיקון שלך.

## בקשות המיזוג

| חלק | בקשה | מה | פירוט |
|---|---|---|---|
| א | #3 | בדיקות SQL ב-CI: `scripts/sql-chain.sh` וג'וב `sql-chain` | `docs/reports/finish-abc.md` |
| ב | #8 | מסלולי e2e מלאים (משתתף, מנהל, מדריך ומורה), 390, 1440, 320, 768 | `docs/reports/finish-abc-b.md` |
| ג | #9 | מצבי תקלה על 5 מסכים (בנויה על #8) | `docs/reports/finish-abc-c.md` |
| ה | #5 | סקירת אבטחה | `docs/reports/finish-def.md` |
| ד | #6 | ביצועים ומשקל | `docs/reports/finish-def.md` |
| ו | #7 | מסמכי הפעלה | `docs/reports/finish-def.md` |

סדר מיזוג מוצע: 3, 8, 9, ואז 5, 6, 7, ואחרונה הבקשה עם הדוח הזה. הדוחות המפורטים נמצאים בענפים של הבקשות, והדוח הזה מפנה אליהם.

## איך מריצים
```
npm run test:sql        # חלק א: שרשרת SQL על Postgres 16 זמני
npm run e2e             # חלק ב (וגם ג): כל בדיקות הדפדפן
npm run e2e:faults      # חלק ג בלבד
```
כלי חלקים ד ו-ה: ראו `docs/reports/finish-def.md`.

## מה עבר
- **א:** 44 מיגרציות ו-57 מועמדים הוחלו. 8 מתוך 8 בדיקות ב-`candidates/tests` עברו, מקומית וב-GitHub Actions. לידיעה: 45 מתוך 47 בדיקות SQL ישנות עוברות על השרשרת המלאה.
- **ב:** 27 בדיקות עברו מקומית, מהן 2 כישלונות צפויים (`test.fail`) בגלל B1 ו-B2. בדיקה אחת מדולגת (B1 במחשב, שם הבאג קורה לפעמים בלבד).
- **ג:** 50 מתוך 50 עברו מקומית, מהן 4 כישלונות צפויים בגלל C1 ו-C2. לא נמצא מסך לבן ולא חריגה לא תפוסה.
- **ה, ד, ו:** לפי `docs/reports/finish-def.md`.

`test.fail` פירושו שהבדיקה צפויה להיכשל עד שהבאג יתוקן. אחרי התיקון היא תהפוך לאדומה, וזה הסימן להסיר את השורה.

## ממצאים לפי חומרה

| חומרה | מספר |
|---|---|
| גבוה | 2 |
| בינוני | 16 |
| נמוך | 35 |
| מידע | 9 |

מזהים: A, B, C מחלקים א, ב, ג. H, M, L, I מחלק ה (אבטחה), P מחלק ד (ביצועים). הנתיבים של ממצאי ה' יחסיים ל-`backend/unified/supabase/` כשאינם מתחילים ב-`src/` או `scripts/`.


### גבוה (2)

| # | חומרה | קובץ ושורה | ממצא | תיקון מוצע |
|---|---|---|---|---|
| B1 | גבוה | `src/components/ui/kit.tsx:161`; `src/pages/campaign/CampaignPage.tsx:556, 748` | בחלונות של דף הקמפיין השדה מאבד את הפוקוס בערך פעם בשנייה: `Modal` מריץ את האפקט מחדש בכל פעם ש-`onClose` מתחלף, ובדף הקמפיין הוא פונקציה חדשה בכל רינדור (השעון). בטלפון המקלדת נסגרת באמצע הקלדת השם או קוד השחזור, ואותיות הולכות לאיבוד. נתפס ב-CI. | לשמור את `onClose` ב-ref ולהשאיר בתלויות רק את `open`. |
| H1 | גבוה (רישוי) | `src/assets/fonts/bingo/Bingo-Regular.otf`, `src/assets/fonts/polin/*.otf`; `scripts/check-font-licence.mjs:7-8` | גופן הלוגו Bingo נכנס לכל הבנייות, כולל `dist-public`, ואין לו רישיון מסחרי בתיק. Polin (קבצי ניסיון של הפונטיה) נכנס לבניית staging. קובצי ה-OTF המקוריים של שניהם שמורים במאגר. אם המאגר ייפתח לציבור, או שהאתר יעלה מסחרית, זו הפרת רישיון. | לקנות רישיון ווב ל-Polin ורישיון מסחרי ל-Bingo לפני השקה. עד אז להוציא את קובצי ה-OTF מהמאגר (להחזיק אותם רק בסוד של ה-CI), ולוודא שהבנייה הציבורית משתמשת ב-Heebo. |

### בינוני (16)

| # | חומרה | קובץ ושורה | ממצא | תיקון מוצע |
|---|---|---|---|---|
| A1 | בינוני | `backend/unified/supabase/candidates/r70_box_draw_candidate.sql:59`; `backend/unified/tests/r56_surprise_boxes_pg17.sql:39` | אחרי R70 תגמול `raffle_ticket` בקופסה נדחה עם `Invalid box` (22023) במקום "נעול" (P2302), ובדיקת R56 הישנה נכשלת על השרשרת המלאה. עדיין נדחה, אז לא פתח אבטחה, אבל הלקוח יקבל הודעה אחרת. R70 עוד לא הוחל. | להוסיף ב-R70 `IF k='raffle_ticket' THEN RAISE ... 'Random rewards are locked' USING errcode='P2302'` לפני ה-ELSE, או לעדכן את הבדיקה הישנה. |
| B2 | בינוני | `src/pages/dashboard/DashboardPage.tsx:133-136` | ברוחב 320 הסרגל העליון של הדשבורד צריך 356 פיקסלים: כל הדף נגלל לצדדים, והחלון "להפעיל את הקמפיין?" נדחק הצידה כך שאי אפשר ללחוץ "כן, להפעיל". | עד 360 פיקסלים: "שיתוף" כאייקון עם `aria-label`, או הסתרת `.dsh__pm-s`. נבדק בהזרקת CSS. |
| C1 | בינוני | `src/api/live/liveAdapter.ts:190`; `src/api/live/mappers.ts:83` | דשבורד: תשובה במבנה לא צפוי מוצגת כקמפיין ריק ("טיוטה", "Invalid Date", 0 משימות) בלי הודעת שגיאה. | לבדוק ב-`loadOwnerNow` את ה-id, השם ומערך המשימות, ואחרת `UncertainError('INVALID_ACK')`. |
| C2 | בינוני | `src/api/live/liveAdapter.ts:289` | "הקמפיינים שלי": תשובה במבנה לא צפוי מוצגת כ"עוד אין קמפיינים". בעלים עלול לפתוח קמפיין כפול. | אם `res.campaigns` אינו מערך, לזרוק שגיאה (המסך כבר יודע להציג "לנסות שוב"). |
| M1 | בינוני | `functions/_shared/live-quiz.mjs:300-301` | בנתיב `participant-live-media`, הפעולות `answer` ו-`close` לא בודקות את אישור המשתתף. רק `listen` (שורה 291) קורא ל-`gm_r72_media_get`. כל אחד יכול לגרום לשרת לקרוא ל-Cloudflare Realtime עם הסוד של הפלטפורמה ולסגור או לשנות מסלולי שידור של סשן שהוא בוחר. פעיל רק כש-`GIVEMITZ_QUIZ_MEDIA_ENABLED=true`. | לפני `answer` ו-`close` לבדוק את האישור כמו ב-`listen`, ולקשור את מזהה הסשן לשחקן: לשמור אותו ב-`listen` (ריצה, פרופיל, סשן) או להחזיר ידית חתומה ב-HMAC ולבדוק אותה. |
| M2 | בינוני | `functions/_shared/live-quiz.mjs:99-108` (בשימוש ב-181, 278, 357) | טוקני ה-Realtime של החידון נחתמים בסוד ה-JWT של הפרויקט עם `role:'authenticated'` ותוקף של 4 שעות. מסך הקרנה אנונימי מקבל טוקן כזה רק לפי קוד של 6 ספרות. הטוקן של המנחה נושא את מזהה המשתמש האמיתי בלי `session_id`, ולכן כנראה יעבור את `callerUser` ב-campaign-api וישמש ככניסה מלאה לחשבון למשך 4 שעות, גם אחרי התנתקות. החלק הזה מסקנה מקריאת קוד, לא נבדק על staging. | ליצור תפקיד Postgres ייעודי בלי הרשאות (למשל `gm_quiz_rt`), להעביר אליו את מדיניות ה-Realtime, ולחתום טוקנים עם התפקיד הזה, `aud` נפרד, `sub` אקראי לריצה ותוקף של 15 עד 30 דקות. בכל עוזר אימות בשרת לדחות טוקן עם `quiz_run` או בלי `session_id`. |
| M3 | בינוני | `scripts/security-headers.ts:16, 56`; `src/features/quiz/sync.ts:64-66`; `functions/_shared/live-quiz.mjs:107` | ה-CSP מתיר ב-`connect-src` רק `https://<project>.supabase.co`, אבל החידון החי מתחבר ל-`wss://<project>.supabase.co/realtime/v1`. לפי תקן CSP, מקור `https` לא מתיר `wss`, ולכן בבנייה החיה הדפדפן יחסום את ערוץ הדחיפה והחידון יעבור לשאילתות חוזרות. אומת בבניית staging: `connect-src 'self' https://npzqmbtnmmdonupjpvlz.supabase.co https://challenges.cloudflare.com`. לא נבדק בדפדפן, כי אין בארגז החול דפדפן. ההשפעה: עומס גבוה יותר על השרת בחידון עם מאות שחקנים, ועדכונים איטיים יותר. | להוסיף ל-`connect-src` את `wss://<project>.supabase.co` כשהמודול `quiz-live` פתוח, ולעדכן את ההערה בשורה 16 ואת הבדיקה ב-`scripts/check-security-headers.mjs`. |
| M4 | בינוני | `candidates/r56_surprise_boxes_candidate.sql:790, 795, 805`; `candidates/r70_box_draw_candidate.sql:221` | כל איש צוות עם הרשאת `review`, כולל מדריך של קבוצה אחת, יכול לחלק כל קופסה של הקמפיין שוב ושוב. קופסה יכולה לשאת עד 5000 נקודות, פרס פיזי, קוד חד-פעמי או כרטיסי הגרלה. הנקודות נרשמות בשם הבעלים, ולכן לא רואים מי נתן אותן. | במועמד חדש: לאפשר הענקה ידנית ללא-בעלים רק לקופסאות שהבעלים סימן (עמודה חדשה, כבוי כברירת מחדל) או לקופסאות בלי נקודות, להוסיף מכסה יומית לכל נותן כמו ב-R80, ולרשום את הנותן האמיתי. |
| M5 | בינוני | `candidates/r78_flexible_raffle_tickets_candidate.sql:41-45, 139, 144`; `candidates/r75_raffle_tickets_view_candidate.sql:44, 50` | טבלאות הכרטיסים (`gm_r78_ticket_table`, `gm_r75_ticket_table`) פתוחות לבעלים או לכל איש צוות פעיל, בלי בדיקת תפקיד, הרשאה או קבוצה. צופה לקריאה בלבד או מדריך של כיתה אחת רואה את השמות ואת מספר הכרטיסים של כל המשתתפים בקמפיין. בקמפיין של בית ספר אלה שמות של ילדים מכיתות אחרות. | להגדיר מחדש את שתי הפונקציות עם `gm_s42_scope(p_user,p_campaign,'read')` ולסנן לפי הקבוצה שבהרשאה, או להגביל ל-`gm_r80_full_manager`. |
| M6 | בינוני | `candidates/r80_staff_ticket_grants_candidate.sql:56, 105`; `candidates/r74_daily_wheel_candidate.sql:105` | "הריצה פתוחה" נבדקת לפי `status`, אבל שום קוד לא מעביר ריצה ל-`ENDED`, והיא נשארת `ACTIVE` אחרי `ends_at`. לכן אפשר לתת כרטיסי הגרלה (מנהל עד 1000 לאדם, צוות 5 ביום) אחרי שחלון הזכאות נסגר ולפני ההגרלה הסופית, ונקודות מהגלגל ומ-"תפוס" ממשיכות להצטבר אחרי סוף הקמפיין. | במועמד חדש להוסיף `clock_timestamp() >= r.starts_at AND clock_timestamp() < r.ends_at` לבדיקות האלה, כמו ב-`gm_submit` וב-`gm_r63_active_run`. |
| M7 | בינוני | `candidates/r37_raffle_eligibility_candidate.sql:39`; `candidates/r27_raffle_approval_candidate.sql:190`; `candidates/r78_flexible_raffle_tickets_candidate.sql:90`; `candidates/r39_auto_approval_candidate.sql:53, 64` | ההגרלה הסופית נעצרת בשגיאה "Too many tickets" כשיש יותר מ-500,000 כרטיסים, ושום דבר לא מגביל את המאגר. עם כרטיסים לפי משימה ואישור אוטומטי, משתתף אחד יכול לייצר יותר מ-500 אלף כרטיסים ביום. אז הוא שולט בסיכויים, וההגרלה המאושרת לא יכולה לרוץ בכלל (ואי אפשר להגריל מחדש). | במועמד חדש: מכסת כרטיסים לדיווח ולמשתתף בריצה, איסור לשלב כרטיסים לפי משימה עם אישור אוטומטי, ובחירה לפי סכום מצטבר במקום כישלון. |
| M8 | בינוני | `candidates/r63_schools_remote_learning_candidate.sql:444`; `candidates/r72_live_quiz_candidate.sql:74, 380` | "מחיקת תלמיד" (`gm_r63_erase`) מנקה פרופיל, שחזור, דיווחים וטיוטות, אבל לא את טבלאות החידון (R72 נוסף אחריה). השם נשאר ב-`gm_r72_players.name` ובתוצאות ב-`gm_r72_runs.public_view`, ו-`gm_r72_public` יכול להציג אותו עד שעתיים אחרי ריצה. | מועמד חדש שמרחיב את `gm_r63_erase`: לעדכן את השם ב-`gm_r72_players` ולנקות אותו מ-`public_view`, עם בדיקה שאין עותק שנשאר. |
| P1 | בינוני | `vite.config.ts:100, 107` | מפת הטעינה המוקדמת של דף הקמפיין ריקה (`"campaign":null` ב-`index.html`). הקוד מחפש את הצ'אנק לפי `facadeModuleId`, אבל CampaignPage חולק לצ'אנק משותף עם GroupPage ואין לו facade. לכן בדף הקמפיין אין טעינה מקבילה של הקבצים, וגם לא preload לתמונת הכיסוי של ההדגמה (שורה 107), שהיא אלמנט ה-LCP. | למצוא את הצ'אנק גם לפי `Object.keys(c.modules)`, כמו ב-`scripts/perf/build-weight.mjs`, ולהוסיף בדיקה שנכשלת אם ערך במפה הוא `null`. |
| P2 | בינוני | `src/pages/home/Hero.tsx:150` | ה-Hero של מסך הבית מציג את דף הקמפיין האמיתי ב-iframe. כך מסך הבית מוריד את כל דף הקמפיין (CampaignPage 120KB, תמונת הכיסוי 67KB) ומריץ את האפליקציה פעמיים: 2 שניות JS בטלפון בינוני, ומשקל של 762KB במקום 170KB. `loading="lazy"` לא עוזר, כי ה-iframe נמצא במסך הראשון. | במובייל להציג תמונה או וידאו קצר של הדף, ולטעון את ה-iframe רק בלחיצה. במחשב לטעון אותו אחרי `load` ו-idle. |
| P3 | בינוני | `src/features/tehillim/store.ts:3` | `psalms.json` (176KB גולמי, כל 150 הפרקים) נכנס לצ'אנק של דף הקמפיין. כל מבקר בכל קמפיין מוריד את ספר תהילים, גם כשמבצע תהילים כבוי. | `await import('./psalms.json')` רק כשהמודול פעיל, או קובץ JSON נפרד לכל פרק שנטען לפי הצורך. |
| P4 | בינוני | `src/pages/campaign/campaign-page.css:404` | השעון "זמן שנותר" (`.clk`) מזיז את התוכן: CLS של 0.121 בדף הקמפיין, מעל הסף המומלץ של 0.1. | גובה קבוע או `min-height` לשעון, ו-`font-variant-numeric: tabular-nums` לספרות. |

### נמוך (35)

| # | חומרה | קובץ ושורה | ממצא | תיקון מוצע |
|---|---|---|---|---|
| A2 | נמוך | `backend/unified/supabase/candidates/` | ל-46 מתוך 57 מועמדים אין קובץ ב-`candidates/tests`. לחמישה אין שום בדיקה לפי המספר: r4, r47, r70, r71, r77. r70 ו-r71 עוד לא הוחלו. | בדיקה ב-`candidates/tests` לפחות ל-r70 ול-r71 לפני ההחלה. |
| A3 | נמוך | `backend/unified/tests/r35_creation_idempotency_pg17.sql:7` | בדיקת R35 הישנה מסרבת לרוץ שלא על PG17 עם `cron.job.active` (ידוע). | בדיקה ל-r35 ב-`candidates/tests` שלא תלויה בגרסה. |
| B3 | נמוך | `src/pages/misc/StaffPage.tsx:73` | כפתור "דחייה" במסך הצוות מוקרא "דחיית הדיווח של <שם>": לא נגיש בהפעלה קולית (axe). נרשם ב-a11y-known.json. | `aria-label` שמתחיל ב"דחייה". |
| B4 | נמוך | `src/api/demoAdapter.ts:131-132` | בהדגמה אין מסך צוות: `#/staff/<id>` מציג "אין גישה לקמפיין הזה". | מדריך לדוגמה בהדגמה, כמו מסך המורה. |
| B5 | נמוך | `src/features/schools/TeacherPage.tsx:33-36` | מסך המורה של מדריך שולח קודם 3 בקשות בעלים שמקבלות 403. | לקרוא קודם את תצוגת הצוות כשהמשתמש לא בעלים. |
| C3 | נמוך | `src/pages/misc/StaffPage.tsx:33`; `src/features/schools/TeacherPage.tsx:85` | שגיאת רשת או שרת במסך הצוות ובמסך המורה מוצגת עם הכותרת "אין גישה", כאילו המדריך הוסר. | כותרת לפי סוג השגיאה: "אין חיבור לשרת" ל-`NetworkError`. |
| C4 | נמוך | `src/components/ui/kit.tsx:177` | בטעינה איטית דף הקמפיין והדשבורד מציגים רק שלד `aria-hidden`, וקורא מסך לא שומע כלום. | `role="status"` עם "טוען…" ליד השלד. |
| L1 | נמוך | `functions/_shared/seo-core.mjs:45` | `injectHead` מעביר ל-`String.replace` מחרוזת שמכילה שם ותיאור של קמפיין. שם עם `` $` ``, `$'` או `$&` משכפל קטעים מה-HTML ושובר את דף ה-SEO. אומת בהרצה מקומית. לא נמצאה הזרקת סקריפט, כי הטקסט עצמו מוברח. | להעביר פונקציה במקום מחרוזת: `html.replace(/<\/head>/i, () => ...)`. |
| L2 | נמוך | `candidates/r44_campaign_search_candidate.sql:44`; `functions/campaign-seo/index.ts:34-41` | `gm_public_search_page` מחזיר שם ותיאור לכל סטטוס חוץ מ-DRAFT ו-CANCELLED, כך שקמפיין לא מפורסם (TRIAL, TRIAL_ENDED, PAID_READY) מוצג ב-`/c/<slug>` עם תשובה 200. ההערה בשורה 37 מבטיחה 404. | `c.status IN ('FREE_ACTIVE','LIVE','ENDED')` ב-SQL, ו-404 עם noindex בשרת לכל סטטוס אחר. |
| L3 | נמוך | `functions/_shared/abuse-guard.mjs:43` | ב-`submit-report-batch` רק הטוקן של הדיווח הראשון נספר במגבלת הקצב. אצווה של 20 דיווחים מ-20 פרופילים עולה טוקן אחד. המסד עדיין מגביל לכל פרופיל. | לבדוק כל `device_token` שונה באצווה, או לדחות אצווה עם כמה טוקנים. |
| L4 | נמוך | `functions/_shared/abuse-guard.mjs:59-64` | כתובת ה-IP נלקחת מהערך הראשון ב-`x-forwarded-for`, שהלקוח שולט בו, אם אין כותרת אחרת. אם הפלטפורמה לא דורסת אותה, אפשר לעקוף את מגבלות ה-IP. | לבדוק ב-staging איזו כותרת Supabase דורסת ולקבע אותה ב-`GIVEMITZ_CLIENT_IP_HEADER`, או לקחת את הערך האחרון ב-XFF. |
| L5 | נמוך | `functions/_shared/abuse-guard.mjs:54`; `functions/_shared/schools.mjs:168-176` | `participant-school-class` ציבורי ומחזיר תלמידים שעוד לא נכנסו לפי קוד כיתה (6 עד 12 תווים). הוא נופל למגבלת הקריאה הכללית בזיכרון בלבד, בלי מונה כישלונות לקמפיין. | להעביר לנתיב עם מגבלה במסד, לנעול אחרי כמה ניסיונות כושלים, ולדרוש קוד של 8 תווים לפחות. |
| L6 | נמוך | `functions/campaign-api/index.ts:170-181` | `callerUser` לא דורש `email_confirmed_at`, בעוד שכל שאר הפונקציות דורשות. אין מגבלת אורך על ה-Bearer. | לדרוש אימייל מאומת ב-`callerUser`, ולהשתמש באותה בדיקת `^Bearer ([^ ]+)$` עם מגבלת 16384 כמו בשאר הפונקציות. |
| L7 | נמוך | `functions/campaign-api/index.ts:221-229` | כל בקשה, גם ציבורית, נקראת ומפוענחת עד 128KB לפני שבודקים את מגבלת ה-16KB. זה פי 8 עבודה על כל בקשה ציבורית. | לקרוא 16KB כברירת מחדל ולהרשות 128KB רק ל-`admin-live-save` עם כותרת מקדימה. |
| L8 | נמוך | `candidates/r55_scale_locks_indexes_candidate.sql:45-48`; `migrations/20261124074544_s43_workspace_team_control_studio.sql:72, 149`; `candidates/r58_automations_analytics_candidate.sql:711`; `candidates/r67_city_campaigns_candidate.sql:554` | נעילות `FOR UPDATE` נלקחות לפני בדיקת ההרשאה. כל משתמש מחובר יכול להחזיק לרגע נעילה על קמפיין או דיווחים של אחר, וזה מאט קמפיינים עמוסים. | לבדוק הרשאה קודם ולנעול אחר כך. |
| L9 | נמוך | `functions/campaign-workspace/index.ts:115, 123, 174, 184, 195` | נתיבי הניהול והצוות מעבירים שדות מהגוף ישר ל-SQL בלי בדיקת סוג או אורך בשרת, ומחזירים את תשובת ה-SQL כמו שהיא. בטוח כל עוד כל פונקציית SQL בודקת בעצמה. | סכמת קלט לכל פעולה ורשימת שדות מותרים בפלט, כמו ב-campaign-api. |
| L10 | נמוך | `functions/campaign-seo/index.ts:27-41`; `functions/commerce-api/core.mjs:65`; `functions/_shared/live-quiz.mjs:347-357` | נתיבים ציבוריים (מפת האתר עם 5000 שורות, `/c/<slug>`, מחירים, חיפוש חידון) עושים קריאה למסד בכל בקשה בלי מגבלת קצב, וקריאה ישירה לכתובת הפונקציה עוקפת את ה-CDN. | להגיש אותם רק דרך ה-CDN עם כותרת סוד שהנתב מוסיף, ולהוסיף מגבלה ומטמון למפת האתר. |
| L11 | נמוך | `candidates/r80_staff_ticket_grants_candidate.sql:34`; `candidates/r72_live_quiz_candidate.sql:132`; `candidates/r76_live_quiz_extras_candidate.sql:68-70` | "מנהל משותף" הוא כל איש צוות פעיל עם `role='manager'`, גם עם הרשאת קריאה בלבד. הוא יכול לתת עד 1000 כרטיסים למשתתף, וכמנחה חידון לתת עד 5000 נקודות לשחקן בכל ריצה, ישר לטבלת התיקונים ולא דרך `gm_adjust_score`. | לדרוש הרשאה מפורשת לכרטיסים ולנקודות, ולהגביל את נקודות החידון לריצה ב-SQL. |
| L12 | נמוך | `candidates/r73_tehillim_candidate.sql:120, 164, 171` | כל מדריך פעיל יכול לאשר או לדחות בקשת ספר של כל משתתף ורואה את כל הבקשות עם שמות, בלי הגבלת קבוצה. | `gm_s42_review_allowed` בהחלטה וסינון לפי קבוצה ברשימה. |
| L13 | נמוך | `candidates/r72_live_quiz_candidate.sql:230, 360, 435, 449`; `candidates/r71_daily_catch_candidate.sql:61, 100`; `candidates/r74_daily_wheel_candidate.sql:123` | התצוגות החדשות (לובי החידון, הזוכה ב"תפוס", מסובבי הגלגל) מציגות שם מלא ומתעלמות מהגדרת פרטיות השמות של הקמפיין (מוסתר או ראשי תיבות). קוד ההצטרפות לחידון נוצר ב-`random()`. | אותו מיפוי פרטיות כמו ב-`gm_public_snapshot_payload_v2`, וקוד מ-`gen_random_bytes`. |
| L14 | נמוך | `candidates/r70_box_draw_candidate.sql:176` | הגרלת פרס בקופסה משתמשת ב-`random()`, בשונה מההגרלה והגלגל שמשתמשים ב-`gen_random_bytes`. | אותה דגימה כמו `gm_raffle_pick_entry`, ושמירת האקראיות לביקורת. |
| L15 | נמוך | `candidates/r37_raffle_eligibility_candidate.sql:32-56, 202-203`; `candidates/r36_final_raffle_candidate.sql:204-205` | פונקציות הבחירה של ההגרלה פתוחות ל-`service_role`, כך שמי שמחזיק במפתח השירות יכול לנסות הגרלה ולבטל אותה בלי עקבות. ההגרלה ניתנת לביקורת אבל לא לאימות ציבורי. | להסיר EXECUTE מ-`service_role` על פונקציות העזר, ולשקול התחייבות מראש לזרע (commit-reveal). |
| L16 | נמוך | `candidates/r74_daily_wheel_candidate.sql:155`; `candidates/r76_live_quiz_extras_candidate.sql:70` | הגלגל והחידון כותבים ישר ל-`gm_score_adjustments` ועוקפים את `gm_adjust_score` (נעילה, תקרה, עדכון סנאפשוט). זה שובר את הכלל של מנוע ניקוד אחד. | לעבור דרך עטיפה עם אותה נעילה ואותה תקרה. |
| L17 | נמוך | `migrations/20261122133241_free_campaign_entitlement.sql:170` | שם המשתתף נבדק רק לאורך (1 עד 50). תווי בקרה, היפוך כיוון, תווים בלתי נראים, אימייל או מספר טלפון מתקבלים ומוצגים בלוחות ציבוריים ועל מסך ההקרנה. | בדיקה כמו `gm_r63_clean` ואיסור תווי כיוון ותווים בלתי נראים. |
| L18 | נמוך | `candidates/r66_mcp_tools_candidate.sql:43`; `candidates/r67_city_campaigns_candidate.sql:120` | שני sequences (`gm_r66_mcp_calls_id_seq`, `gm_r67_deltas_id_seq`) נשארו עם הרשאות ברירת המחדל ל-anon ול-authenticated, כולל UPDATE (setval). הטבלאות עצמן נעולות. נמצא בבדיקת הקטלוג. | במועמד חדש: `REVOKE ALL ON SEQUENCE public.gm_r66_mcp_calls_id_seq, public.gm_r67_deltas_id_seq FROM anon, authenticated;` |
| L19 | נמוך | `src/api/live/session.ts:34`; `src/api/live/credentials.ts:15-41` | טוקני הכניסה של Supabase (גישה ורענון) נשמרים ב-localStorage (`gm-live-auth`). טוקן המכשיר של המשתתף ומפתח השחזור שלו נשמרים ב-localStorage לכל קמפיין. זו החלטה מתועדת, וה-CSP הקשוח מקטין את הסיכון, אבל במחשב משותף (כיתה) מי שיושב אחרי התלמיד יכול לראות את מפתח השחזור. | במסך ההצטרפות בבית ספר להציע "לא לשמור את מפתח השחזור במכשיר הזה", ולהזכיר את "שכח במכשיר הזה" בסוף. |
| L20 | נמוך | `candidates/r63_schools_remote_learning_candidate.sql:486, 512` | בפעולה `settings` כל גוף הבקשה (עד 400KB) נכתב ליומן הביקורת. | לרשום רק את שלושת השדות שנבדקו ולהקטין את מגבלת הגודל. |
| L21 | נמוך | `candidates/r72_live_quiz_candidate.sql:215, 233`; `candidates/r76_live_quiz_extras_candidate.sql:26` | הגדרות, מצב מנחה ותצוגה ציבורית של החידון נשמרים כ-jsonb בלי מגבלת גודל, ו-`public_view` משודר לכל השחקנים. | מגבלת `octet_length` (למשל 16KB) ורשימת מפתחות מותרים. |
| L22 | נמוך | `candidates/r60_commerce_admin_candidate.sql:256-263` | ניחוש קופונים מוגבל ל-10 ניסיונות לשעה לחשבון, וחשבונות חינמיים. | אורך מינימלי לקוד (10 תווים אקראיים) ומגבלת IP בשרת. |
| L23 | נמוך | `migrations/20261122133241_free_campaign_entitlement.sql:165`; `candidates/r83_join_network_limit_candidate.sql` | כרטיסי הגרלה הם לכל פרופיל אנונימי, ופרופיל עולה טוקן Turnstile אחד. אחרי R83 (1000 הצטרפויות לרשת) אדם אחד יכול לאסוף כרטיסים יומיים מהרבה פרופילים. | החלטה עסקית: זכאות להגרלה רק אחרי דיווח מאושר או מרשימת כיתה, או מגבלת הצטרפות נמוכה יותר בקמפיין עם הגרלה. |
| P5 | נמוך | `src/pages/campaign/CampaignPage.tsx:14, 29` ועוד | מודולים שרוב הקמפיינים לא מפעילים נכנסים סטטית לצ'אנק הקמפיין: ParticipantShop (29KB), FeaturePeek (23KB), MyArea (20KB), TehillimLive (13KB), TicketsLive (13KB). | `React.lazy` לכל מודול, שנטען רק כשהוא פעיל בקמפיין. |
| P6 | נמוך | `src/features/peek/FeaturePeek.tsx:12` | FeaturePeek מייבא את `Prizes` מ-CampaignPage, ולכן לשונית התוספות בדשבורד (`Features`) מושכת את כל הצ'אנק של דף הקמפיין (120KB ב-gzip). | להעביר את `Prizes` לקובץ קומפוננטה משלו. |
| P7 | נמוך | `assets/index-*.css` (ה-CSS של הסקריפט הראשי) | קובץ ה-CSS הראשי חוסם רינדור: חיסכון משוער של 450 עד 1,050ms לפי המסך. | CSS קריטי בתוך ה-HTML למסך הראשון, ופיצול ה-CSS לפי מסך. |
| P8 | נמוך | `src/features/boxes/heroAssets.ts` | תמונות התיבה הן PNG בגודל 270 עד 670KB לתמונה. הן נטענות רק כשפותחים תיבה, אבל זה הרבה בחבילת גלישה. | WebP או AVIF עם שקיפות, שבדרך כלל קטנים פי כמה מ-PNG. כדאי לבדוק את האיכות מול המקור. |
| P9 | נמוך | `scripts/security-headers.ts:16, 56` | (גם M3 בחלק ה) ה-CSP חוסם את `wss`, ולכן בחידון החי כל שחקן עובר לשאילתות חוזרות במקום דחיפה. בחידון עם מאות שחקנים זה מכפיל את הקריאות לשרת. | `wss://<project>.supabase.co` ב-`connect-src` כשהחידון החי פתוח. |

### מידע (9)

| # | חומרה | קובץ ושורה | ממצא | תיקון מוצע |
|---|---|---|---|---|
| A4 | מידע | `scripts/sql-chain.sh` | על מסד SQL_ASCII שלוש בדיקות נכשלות (אורך עברית נמדד בבתים). Supabase הוא UTF8, והסקריפט יוצר UTF8 תמיד. | אין צורך. |
| B6 | מידע | `src/pages/dashboard/tabs/Tasks.tsx:91` | מתג המשימה משנה את השם שלו עם המצב ("פעילה"/"כבויה"), וקורא מסך מקריא את המצב פעמיים. | שם קבוע ו-`aria-checked` לבדו. |
| I1 | מידע | `functions/_shared/abuse-guard.mjs:74, 102, 113-116` | שכבת מגבלת הקצב במסד נפתחת בכל שגיאה, ומדלגת כשאין סוד. זה מתועד ומכוון. | התראה על שגיאות של השכבה לפני ייצור, וסוד נפרד `GIVEMITZ_RATE_LIMIT_SECRET`. |
| I2 | מידע | `functions/campaign-api/index.ts:117-122` | קודי שגיאה של מודולים (`TAKEN`, `QUOTA_EXCEEDED`, `NOT_PLAYER` ועוד) הופכים לקוד כללי, והלקוח לא יכול להבדיל ביניהם. בטוח, אבל פוגע בהודעות למשתמש. | להוסיף אותם ל-`ERROR_MESSAGES` עם טקסט בעברית. |
| I3 | מידע | 48 פונקציות SECURITY DEFINER (למשל `gm_submit`, `gm_approve`, `gm_adjust_score`, `gm_r62_rate_take`) | `search_path` הוא `public, pg_temp` (45) או `pg_catalog, public` (3) במקום ריק. בטוח כל עוד אין CREATE ב-public, ובבדיקת הקטלוג אין. | בפעם הבאה שהן מוגדרות מחדש לעבור ל-`search_path=''`. |
| I4 | מידע | `migrations/20261124105451_s47_studio_design_documents.sql:19`; `functions/studio-editor/index.ts:22-23` | תמונות בתוך מסמכי הסטודיו נשמרות כמו שהן, כולל EXIF ומיקום. פרטי, אבל עלול לצאת החוצה בייצוא. | קידוד מחדש של התמונות לפני שמירה, כמו ב-campaign-media. |
| I5 | מידע | `candidates/r79_raffle_review_candidate.sql:21` | קריאה של מפעיל למצב ההגרלה לא נרשמת ב-`gm_operator_audit`, בשונה מ-R82. | לרשום שורת ביקורת כשהקורא הוא מפעיל ולא הבעלים. |
| I6 | מידע | `migrations/20261123220811_s41_integrated_backend_closure.sql:818` | `gm_bind_grow_link` מקבל כל כתובת https כקישור תשלום. בטוח כל עוד השרת מעביר רק את מה ש-Grow החזיר. | רשימת מארחים מותרים של Grow גם ב-SQL. |
| I7 | מידע | `scripts/security-headers.ts:54, 84` | `img-src` מתיר כל `https:`, ו-HSTS בלי `includeSubDomains`. מתועד ומכוון. | אחרי שיהיה דומיין קבוע ל-R2, לצמצם את `img-src` אליו, ולהחליט על HSTS ברמת האזור. |


## מה לא נעשה
- **א:** לחמישה מועמדים אין שום בדיקה (A2).
- **ב:** מסך הצוות נבדק רק מול שרת מדומה. ברוחב 320 מסלול המנהל נעצר בהפעלה (B2). "כולם נכחו" וביטול סימון במסך המורה לא נבדקו.
- **ג:** תקלה בפעולת כתיבה (אישור, כרטיסים, סימון) לא נבדקה, רק טעינת מסכים. ממשק המפעיל החי (דורש אימות דו-שלבי) לא נבדק.
- **ה, ד, ו:** לפי `docs/reports/finish-def.md`: שום דבר לא הורץ מול staging, Lighthouse רץ רק ב-GitHub Actions, ולא נמדד מול האתר האמיתי.
