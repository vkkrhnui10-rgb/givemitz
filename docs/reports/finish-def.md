# דוח סיום GiveMitz: חלקים ה, ד, ו

הדוח הזה מכסה את חלקים ה (סקירת אבטחה), ד (ביצועים ומשקל) ו-ו (מסמכי הפעלה) של משימת הסיום.
הדוח המאוחד, `docs/FINISH_REPORT.md`, נכתב בענף של חלקים א, ב, ג ומשלב את הדוח הזה.

כללי העבודה: קריאה בלבד בקוד המוצר. לא נערך אף קובץ קיים ב-`src` או ב-`backend`, לא נעשתה פריסה, ולא הייתה פנייה למסד נתונים אמיתי או ל-Supabase אמיתי.
כל ממצא כאן הוא הצעה לתיקון שלך.

---

## חלק ה: סקירת אבטחה (קריאה בלבד)

### היקף ושיטה

- **פונקציות השרת:** כל הקבצים תחת `backend/unified/supabase/functions/` (11 פונקציות ו-`_shared`). לכל נתיב נבדקו זיהוי, הרשאה, בדיקת קלט, מגבלות גודל, CORS, הגבלת קצב ודליפת מידע. כל 212 פונקציות ה-SQL שהשרת קורא להן הוצלבו מול ההגדרה האחרונה שלהן במיגרציות ובמועמדים.
- **SQL:** כל 46 המיגרציות לפי סדר השם, וכל 57 המועמדים לפי מספר ה-R. נבדקה ההגדרה האחרונה של כל פונקציה, כולל גופים שמשתנים בזמן ההחלה (`pg_get_functiondef` ו-`replace`). הבדיקה הייתה רחבה, ומעמיקה בנקודות, כרטיסים, הגרלות, תשלומים, מפעילים, נתוני משתתפים והוכחות.
- **בדיקת קטלוג על מסד מקומי:** Postgres 16 זמני בארגז החול, עם כל המיגרציות וכל המועמדים, נבנה בכלי הקיים `backend/unified/tools/local_pg16_harness.sh`. השרשרת הוחלה בלי שגיאה. עליו הורץ הכלי החדש `scripts/security/catalog-audit.sql`.
- **לקוח:** CSP וכותרות (`scripts/security-headers.ts` והקובץ `_headers` שנבנה), וכל מקום שבו נשמר ערך ב-localStorage או ב-sessionStorage.
- **תלויות:** `npm audit` על האפליקציה ועל `e2e`, ודוח רישיונות בכלי החדש `scripts/security/license-report.mjs`.

**מה לא נבדק:** לא הורץ שום דבר מול staging. בחלק מהממצאים מצוין במפורש שהם מסקנה מקריאת קוד ולא הוכחה בהרצה.
מדיניות ה-Realtime של R72/R77 לא נבדקה בקטלוג המקומי, כי במסד המקומי אין סכמת `realtime` ולכן המועמד מדלג עליה. לפי `candidates/PENDING.md` היא נבדקה על staging.

### סיכום לפי חומרה

| חומרה | מספר |
|---|---|
| קריטי | 0 |
| גבוה | 1 (רישוי גופנים, לא קוד) |
| בינוני | 8 |
| נמוך | 23 |
| מידע | 7 |

לא נמצא ממצא קריטי או גבוה בקוד. כל פונקציות ה-SQL פתוחות רק ל-`service_role`, וכל נתיב בשרת מאמת את המשתמש לפני פעולה.

### ממצאים

הנתיבים בטבלה יחסיים לתיקייה `backend/unified/supabase/`, חוץ ממה שמתחיל ב-`src/` או ב-`scripts/`.
כל תיקון ב-SQL צריך ללכת לקובץ מועמד חדש, כי לא עורכים מיגרציה שהוחלה.

| # | חומרה | קובץ ושורה | ממצא | תיקון מוצע |
|---|---|---|---|---|
| H1 | גבוה (רישוי) | `src/assets/fonts/bingo/Bingo-Regular.otf`, `src/assets/fonts/polin/*.otf`; `scripts/check-font-licence.mjs:7-8` | גופן הלוגו Bingo נכנס לכל הבנייות, כולל `dist-public`, ואין לו רישיון מסחרי בתיק. Polin (קבצי ניסיון של הפונטיה) נכנס לבניית staging. קובצי ה-OTF המקוריים של שניהם שמורים במאגר. אם המאגר ייפתח לציבור, או שהאתר יעלה מסחרית, זו הפרת רישיון. | לקנות רישיון ווב ל-Polin ורישיון מסחרי ל-Bingo לפני השקה. עד אז להוציא את קובצי ה-OTF מהמאגר (להחזיק אותם רק בסוד של ה-CI), ולוודא שהבנייה הציבורית משתמשת ב-Heebo. |
| M1 | בינוני | `functions/_shared/live-quiz.mjs:300-301` | בנתיב `participant-live-media`, הפעולות `answer` ו-`close` לא בודקות את אישור המשתתף. רק `listen` (שורה 291) קורא ל-`gm_r72_media_get`. כל אחד יכול לגרום לשרת לקרוא ל-Cloudflare Realtime עם הסוד של הפלטפורמה ולסגור או לשנות מסלולי שידור של סשן שהוא בוחר. פעיל רק כש-`GIVEMITZ_QUIZ_MEDIA_ENABLED=true`. | לפני `answer` ו-`close` לבדוק את האישור כמו ב-`listen`, ולקשור את מזהה הסשן לשחקן: לשמור אותו ב-`listen` (ריצה, פרופיל, סשן) או להחזיר ידית חתומה ב-HMAC ולבדוק אותה. |
| M2 | בינוני | `functions/_shared/live-quiz.mjs:99-108` (בשימוש ב-181, 278, 357) | טוקני ה-Realtime של החידון נחתמים בסוד ה-JWT של הפרויקט עם `role:'authenticated'` ותוקף של 4 שעות. מסך הקרנה אנונימי מקבל טוקן כזה רק לפי קוד של 6 ספרות. הטוקן של המנחה נושא את מזהה המשתמש האמיתי בלי `session_id`, ולכן כנראה יעבור את `callerUser` ב-campaign-api וישמש ככניסה מלאה לחשבון למשך 4 שעות, גם אחרי התנתקות. החלק הזה מסקנה מקריאת קוד, לא נבדק על staging. | ליצור תפקיד Postgres ייעודי בלי הרשאות (למשל `gm_quiz_rt`), להעביר אליו את מדיניות ה-Realtime, ולחתום טוקנים עם התפקיד הזה, `aud` נפרד, `sub` אקראי לריצה ותוקף של 15 עד 30 דקות. בכל עוזר אימות בשרת לדחות טוקן עם `quiz_run` או בלי `session_id`. |
| M3 | בינוני | `scripts/security-headers.ts:16, 56`; `src/features/quiz/sync.ts:64-66`; `functions/_shared/live-quiz.mjs:107` | ה-CSP מתיר ב-`connect-src` רק `https://<project>.supabase.co`, אבל החידון החי מתחבר ל-`wss://<project>.supabase.co/realtime/v1`. לפי תקן CSP, מקור `https` לא מתיר `wss`, ולכן בבנייה החיה הדפדפן יחסום את ערוץ הדחיפה והחידון יעבור לשאילתות חוזרות. אומת בבניית staging: `connect-src 'self' https://npzqmbtnmmdonupjpvlz.supabase.co https://challenges.cloudflare.com`. לא נבדק בדפדפן, כי אין בארגז החול דפדפן. ההשפעה: עומס גבוה יותר על השרת בחידון עם מאות שחקנים, ועדכונים איטיים יותר. | להוסיף ל-`connect-src` את `wss://<project>.supabase.co` כשהמודול `quiz-live` פתוח, ולעדכן את ההערה בשורה 16 ואת הבדיקה ב-`scripts/check-security-headers.mjs`. |
| M4 | בינוני | `candidates/r56_surprise_boxes_candidate.sql:790, 795, 805`; `candidates/r70_box_draw_candidate.sql:221` | כל איש צוות עם הרשאת `review`, כולל מדריך של קבוצה אחת, יכול לחלק כל קופסה של הקמפיין שוב ושוב. קופסה יכולה לשאת עד 5000 נקודות, פרס פיזי, קוד חד-פעמי או כרטיסי הגרלה. הנקודות נרשמות בשם הבעלים, ולכן לא רואים מי נתן אותן. | במועמד חדש: לאפשר הענקה ידנית ללא-בעלים רק לקופסאות שהבעלים סימן (עמודה חדשה, כבוי כברירת מחדל) או לקופסאות בלי נקודות, להוסיף מכסה יומית לכל נותן כמו ב-R80, ולרשום את הנותן האמיתי. |
| M5 | בינוני | `candidates/r78_flexible_raffle_tickets_candidate.sql:41-45, 139, 144`; `candidates/r75_raffle_tickets_view_candidate.sql:44, 50` | טבלאות הכרטיסים (`gm_r78_ticket_table`, `gm_r75_ticket_table`) פתוחות לבעלים או לכל איש צוות פעיל, בלי בדיקת תפקיד, הרשאה או קבוצה. צופה לקריאה בלבד או מדריך של כיתה אחת רואה את השמות ואת מספר הכרטיסים של כל המשתתפים בקמפיין. בקמפיין של בית ספר אלה שמות של ילדים מכיתות אחרות. | להגדיר מחדש את שתי הפונקציות עם `gm_s42_scope(p_user,p_campaign,'read')` ולסנן לפי הקבוצה שבהרשאה, או להגביל ל-`gm_r80_full_manager`. |
| M6 | בינוני | `candidates/r80_staff_ticket_grants_candidate.sql:56, 105`; `candidates/r74_daily_wheel_candidate.sql:105` | "הריצה פתוחה" נבדקת לפי `status`, אבל שום קוד לא מעביר ריצה ל-`ENDED`, והיא נשארת `ACTIVE` אחרי `ends_at`. לכן אפשר לתת כרטיסי הגרלה (מנהל עד 1000 לאדם, צוות 5 ביום) אחרי שחלון הזכאות נסגר ולפני ההגרלה הסופית, ונקודות מהגלגל ומ-"תפוס" ממשיכות להצטבר אחרי סוף הקמפיין. | במועמד חדש להוסיף `clock_timestamp() >= r.starts_at AND clock_timestamp() < r.ends_at` לבדיקות האלה, כמו ב-`gm_submit` וב-`gm_r63_active_run`. |
| M7 | בינוני | `candidates/r37_raffle_eligibility_candidate.sql:39`; `candidates/r27_raffle_approval_candidate.sql:190`; `candidates/r78_flexible_raffle_tickets_candidate.sql:90`; `candidates/r39_auto_approval_candidate.sql:53, 64` | ההגרלה הסופית נעצרת בשגיאה "Too many tickets" כשיש יותר מ-500,000 כרטיסים, ושום דבר לא מגביל את המאגר. עם כרטיסים לפי משימה ואישור אוטומטי, משתתף אחד יכול לייצר יותר מ-500 אלף כרטיסים ביום. אז הוא שולט בסיכויים, וההגרלה המאושרת לא יכולה לרוץ בכלל (ואי אפשר להגריל מחדש). | במועמד חדש: מכסת כרטיסים לדיווח ולמשתתף בריצה, איסור לשלב כרטיסים לפי משימה עם אישור אוטומטי, ובחירה לפי סכום מצטבר במקום כישלון. |
| M8 | בינוני | `candidates/r63_schools_remote_learning_candidate.sql:444`; `candidates/r72_live_quiz_candidate.sql:74, 380` | "מחיקת תלמיד" (`gm_r63_erase`) מנקה פרופיל, שחזור, דיווחים וטיוטות, אבל לא את טבלאות החידון (R72 נוסף אחריה). השם נשאר ב-`gm_r72_players.name` ובתוצאות ב-`gm_r72_runs.public_view`, ו-`gm_r72_public` יכול להציג אותו עד שעתיים אחרי ריצה. | מועמד חדש שמרחיב את `gm_r63_erase`: לעדכן את השם ב-`gm_r72_players` ולנקות אותו מ-`public_view`, עם בדיקה שאין עותק שנשאר. |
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
| I1 | מידע | `functions/_shared/abuse-guard.mjs:74, 102, 113-116` | שכבת מגבלת הקצב במסד נפתחת בכל שגיאה, ומדלגת כשאין סוד. זה מתועד ומכוון. | התראה על שגיאות של השכבה לפני ייצור, וסוד נפרד `GIVEMITZ_RATE_LIMIT_SECRET`. |
| I2 | מידע | `functions/campaign-api/index.ts:117-122` | קודי שגיאה של מודולים (`TAKEN`, `QUOTA_EXCEEDED`, `NOT_PLAYER` ועוד) הופכים לקוד כללי, והלקוח לא יכול להבדיל ביניהם. בטוח, אבל פוגע בהודעות למשתמש. | להוסיף אותם ל-`ERROR_MESSAGES` עם טקסט בעברית. |
| I3 | מידע | 48 פונקציות SECURITY DEFINER (למשל `gm_submit`, `gm_approve`, `gm_adjust_score`, `gm_r62_rate_take`) | `search_path` הוא `public, pg_temp` (45) או `pg_catalog, public` (3) במקום ריק. בטוח כל עוד אין CREATE ב-public, ובבדיקת הקטלוג אין. | בפעם הבאה שהן מוגדרות מחדש לעבור ל-`search_path=''`. |
| I4 | מידע | `migrations/20261124105451_s47_studio_design_documents.sql:19`; `functions/studio-editor/index.ts:22-23` | תמונות בתוך מסמכי הסטודיו נשמרות כמו שהן, כולל EXIF ומיקום. פרטי, אבל עלול לצאת החוצה בייצוא. | קידוד מחדש של התמונות לפני שמירה, כמו ב-campaign-media. |
| I5 | מידע | `candidates/r79_raffle_review_candidate.sql:21` | קריאה של מפעיל למצב ההגרלה לא נרשמת ב-`gm_operator_audit`, בשונה מ-R82. | לרשום שורת ביקורת כשהקורא הוא מפעיל ולא הבעלים. |
| I6 | מידע | `migrations/20261123220811_s41_integrated_backend_closure.sql:818` | `gm_bind_grow_link` מקבל כל כתובת https כקישור תשלום. בטוח כל עוד השרת מעביר רק את מה ש-Grow החזיר. | רשימת מארחים מותרים של Grow גם ב-SQL. |
| I7 | מידע | `scripts/security-headers.ts:54, 84` | `img-src` מתיר כל `https:`, ו-HSTS בלי `includeSubDomains`. מתועד ומכוון. | אחרי שיהיה דומיין קבוע ל-R2, לצמצם את `img-src` אליו, ולהחליט על HSTS ברמת האזור. |

### בקרות שנבדקו ותקינות

- **בדיקת קטלוג על השרשרת המלאה** (`scripts/security/catalog-audit.sql`): 404 פונקציות ב-public, 123 מהן SECURITY DEFINER, כולן בבעלות `postgres` ולכולן `search_path` קבוע. אף פונקציה לא ניתנת להרצה כ-anon או authenticated. כל 125 הטבלאות עם RLS, ואין לאף טבלה או תצוגה הרשאה ל-anon או authenticated. אין ל-anon או ל-authenticated הרשאת CREATE באף סכמה. הממצא היחיד: שני ה-sequences שב-L18.
- **אימות בשרת:** כל פונקציה שפונה לדפדפן קוראת ל-`auth.getUser` לפני פעולה, ובודקת שהטוקן הוא של האפליקציה עצמה (`sub`, `role`, `aud`, בלי `client_id`). פונקציית ה-MCP דורשת את ההפך: לקוח OAuth מאושר וסשן תקף.
- **מפעילים:** כל נתיבי המפעיל דורשים `aal2` (אימות דו-שלבי), ופעולות כתיבה דורשות אימות שני ב-10 הדקות האחרונות. ב-SQL הבדיקה היא `gm_s46_operator` או `gm_r82_is_operator`.
- **הרשאות בעלים וצוות ב-SQL:** כל פונקציה שמקבלת `p_owner`, `p_actor` או `p_user` בודקת בעלות, הרשאת צוות לפי קבוצה, או מפעיל. מזהים שמגיעים מהלקוח מסוננים שוב לפי הקמפיין, ולא נמצאה גישה לנתונים של לקוח אחר.
- **משתתפים:** טוקן המכשיר (64 תווים הקסדצימליים) עובר SHA-256 לפני ה-SQL ונבדק מול אישורים שלא בוטלו ולא פגו. הצטרפות דורשת Turnstile עם בדיקת שם מארח.
- **סודות:** החתימה של Grow נבדקת ב-`crypto.subtle.verify` עם חלון זמן של 300 שניות. סוד התזמון של הסנאפשוט ומפתח שמירת ההוכחות נבדקים בזמן קבוע. שום סוד, טוקן או שאילתה לא נרשמים ביומן ולא חוזרים בתשובה.
- **CORS:** רשימה מדויקת של מקורות מותרים, בלי `*` ובלי credentials. מקור לא מותר מקבל 403 לפני עבודה.
- **מגבלות גודל:** כל פונקציה קוראת את הגוף עם תקרה (8KB עד 2.45MB לפי הנתיב). תמונות PNG מקודדות מחדש, עם תקרה על מידות ועל הפריסה.
- **SSRF והפניות:** השרת פונה רק למארחים קבועים או למארחים מרשימה מותרת, עם `redirect:'error'`. לא נמצאה פנייה לכתובת שהמשתמש סיפק.
- **פרטיות בסנאפשוט הציבורי:** כל אובייקט ציבורי נבנה שדה אחרי שדה. אין בו אימיילים, טלפונים, טוקנים, תשובות או הוכחות. שמות מופיעים רק עם הסכמה ולפי הגדרת הפרטיות.
- **כספים:** המחיר נלקח מהשרת (`gm_price_catalog`), תמונת המחיר לא ניתנת לשינוי, `provider_reference` ייחודי, וקבלה כפולה או לא תואמת עוברת לטבלת חריגים.
- **מניעת כפילויות:** מפתחות idempotency עם השוואת תוכן בדיווחים, אישורים, תיקוני ניקוד, כרטיסים, קופסאות, הזמנות, העברות והגרלות. יומני הניקוד והכרטיסים הם הוספה בלבד.
- **CSP:** `script-src 'self'` עם hash לכל סקריפט פנימי ו-Turnstile בלבד, בלי `unsafe-inline` ובלי `unsafe-eval`. `object-src 'none'`, `frame-ancestors 'self'`, `base-uri 'self'`. מדיניות ההרשאות מכבה מצלמה, מיקרופון ומיקום. הבדיקה הקיימת `check-security-headers.mjs` עוברת בבניית staging.
- **Service worker:** שומר רק את קובצי האפליקציה מאותו מקור, ולעולם לא תשובות של Supabase או של השרת.
- **HTML לא מוברח בלקוח:** שני שימושים בלבד. קוד ה-QR נבנה מקומית, ודוח ההדפסה מבריח כל ערך (`esc`).

### npm audit

| חבילה | תלויות | ממצאים |
|---|---|---|
| האפליקציה (`package-lock.json`) | 15 ייצור, 171 פיתוח | 0 בכל החומרות |
| האפליקציה, ייצור בלבד (`--omit=dev`) | 15 | 0 |
| `e2e/package-lock.json` | 5 | 0 |

הורץ ב-20.12.2026 מול מאגר npm.

### רישיונות

הכלי החדש `node scripts/security/license-report.mjs package-lock.json e2e/package-lock.json` עבר: לכל 14 תלויות הייצור יש רישיון מותר.

| רישיון | תלויות ייצור |
|---|---|
| MIT | 9 (React, react-dom, scheduler, @supabase/auth-js, @supabase/realtime-js, @supabase/phoenix, qrcode-generator, csstype, @types/react) |
| OFL-1.1 | 2 (גופני Heebo ו-Outfit) |
| 0BSD | 2 (tslib) |
| ISC | 1 (lucide-react) |

בתלויות הפיתוח יש MPL-2.0 (axe-core, lightningcss), Python-2.0 (argparse), BlueOak-1.0.0 (lru-cache) ו-MIT AND Zlib (pako). אף אחת מהן לא נכנסת לבנייה.
הבעיה היחידה ברישוי היא גופני המותג (H1), שאינם תלויות npm.

### איך מריצים את כלי חלק ה

```bash
# 1. מסד זמני עם כל השרשרת (Postgres 16 מקומי, בלי רשת)
export PATH=/usr/lib/postgresql/16/bin:$PATH
initdb -D /tmp/pgsec/data -U postgres -A trust
pg_ctl -D /tmp/pgsec/data -o "-k /tmp/pgsec -p 54341 -c listen_addresses=" -l /tmp/pgsec/log start
PGSOCK=/tmp/pgsec PGPORT=54341 GM_DB=gmsec bash backend/unified/tools/local_pg16_harness.sh

# 2. בדיקת הקטלוג (קריאה בלבד)
psql -h /tmp/pgsec -p 54341 -U postgres -d gmsec -f scripts/security/catalog-audit.sql

# 3. תלויות ורישיונות
npm audit && (cd e2e && npm audit)
node scripts/security/license-report.mjs package-lock.json e2e/package-lock.json
```

אפשר להריץ את `catalog-audit.sql` גם על staging כקריאה בלבד, כי כל השאילתות הן SELECT. לא הרצתי אותו שם.

---

## חלק ד: ביצועים ומשקל

הכול רץ על גרסת ההדגמה (בלי שרת), מקומית או ב-GitHub Actions. אף בדיקה לא פנתה לשרת אמיתי.

### 1. משקל הבנייה

הכלי: `node scripts/perf/build-weight.mjs`. הוא בונה את ההדגמה לתיקייה זמנית ומדפיס את הטבלאות שלמטה. נמדד ב-20.12.2026 על `duet/finish-1` (56eca5b).

**10 הקבצים הגדולים**

| # | קובץ | גולמי KB | gzip KB |
|---|---|---|---|
| 1 | `assets/body-1024-*.png` (גוף תיבת ההפתעה) | 667.9 | (דחוס כבר) |
| 2 | `assets/lid-1024-*.png` (מכסה התיבה) | 647.4 | (דחוס כבר) |
| 3 | `assets/CampaignPage-*.js` | 464.9 | 118.7 |
| 4 | `assets/index-*.js` (הסקריפט הראשי) | 330.4 | 105.7 |
| 5 | `assets/boot-*.js` (עורך הסטודיו, נטען רק בסטודיו) | 326.2 | 91.1 |
| 6 | `assets/bow-1024-*.png` | 290.5 | (דחוס כבר) |
| 7 | `assets/body-640-*.png` | 279.3 | (דחוס כבר) |
| 8 | `assets/bow-1024-*.png` (צבע שני) | 268.8 | (דחוס כבר) |
| 9 | `assets/bow-1024-*.png` (צבע שלישי) | 267.4 | (דחוס כבר) |
| 10 | `assets/lid-640-*.png` | 265.9 | (דחוס כבר) |

סה"כ בבנייה: 465 קבצים, 12.5MB. כל ה-JavaScript: 3.0MB גולמי, 968KB ב-gzip.

**מה נטען בכל מסך** (לפי גרף הייבוא של הבנייה, gzip רמה 9)

| מסך | טעינה ראשונה משותפת | קבצי המסך | סה"כ gzip | קבצים |
|---|---|---|---|---|
| מסך הבית | 133.8KB | 36.2KB | 170.0KB | 28 |
| דף הקמפיין | 133.8KB | 198.4KB | 332.2KB | 73 |
| הדשבורד | 133.8KB | 96.8KB | 230.6KB | 68 |

הטעינה הראשונה: `index.html`, 6 קובצי JS (React הוא רוב הסקריפט הראשי), קובץ CSS אחד, וגופן הלוגו ב-preload.
**בפועל מסך הבית כבד הרבה יותר:** Lighthouse מדד 762KB, כי ה-Hero מציג את דף הקמפיין האמיתי בתוך iframe (ממצא P2).

### 2. Lighthouse (מובייל, הדגמה)

לא היה דפדפן בארגז החול (ההורדה של Chromium חסומה), ולכן Lighthouse 13.0.1 רץ ב-GitHub Actions בקובץ חדש ונפרד, `.github/workflows/perf-lighthouse.yml`. הוא רץ ידנית או בדחיפה לענף של חלק ד בלבד, ולא נגע ב-`ci.yml`.
ההדגמה הוגשה מה-CDN המדומה המקומי (עם gzip ומטמון, כמו Cloudflare), בהגדרות המובייל של Lighthouse (טלפון בינוני, רשת 4G איטית מדומה). ריצה 50639622898, ובסוגריים ריצה 50639378074 לפניה, כדי להראות את התנודה.

| מסך | ביצועים | נגישות | שיטות עבודה | SEO | FCP | LCP | TBT | CLS | משקל |
|---|---|---|---|---|---|---|---|---|---|
| מסך הבית `/` | 81 (83) | 100 | 100 | 100 | 2.9s | 3.8s | 185ms | 0.012 | 762KB |
| דף קמפיין `#/c/demo` | 63 (63) | 100 | 100 | 63 | 4.4s | 6.2s | 44ms | 0.121 | 607KB |
| הדשבורד `#/dashboard/demo` | 79 (83) | 100 | 100 | 100 | 3.2s | 4.2s | 16ms | 0.001 | 326KB |

ה-SEO של דף הקמפיין (63) נובע מ-`noindex` מכוון: קמפיין לא נכנס לגוגל בלי הסכמה של הבעלים (`src/lib/seo.ts:44`). זה לא באג.

**צווארי הבקבוק שנמדדו:**
- **דף הקמפיין:** אלמנט ה-LCP הוא תמונת הכיסוי, שמוגדרת כרקע ב-CSS (`<header class="cp__hero has-cover" style="--cover: url(...)">`). הדפדפן מגלה אותה רק אחרי שה-JS רץ (`lcp-discovery-insight`). קובץ ה-CSS הראשי חוסם רינדור (חיסכון משוער של 1,050ms). ה-CLS (0.121) נגרם מהשעון "זמן שנותר" (`.clk`).
- **מסך הבית:** 2 שניות של JavaScript בסקריפט הראשי ועוד 1.1 שניות ב-`liveFeel`, כי האפליקציה רצה פעמיים (פעם בדף ופעם ב-iframe). JS לא בשימוש בהיקף של 590ms. ה-CSS חוסם רינדור (חיסכון משוער של 900ms).
- **הדשבורד:** CSS חוסם (450ms), ושלושה קובצי Polin נטענים מיד.

### 3. בדיקת עומס קריאה (k6, CDN מדומה מקומי)

`loadtest/mock-cdn.mjs` מגיש את בניית ההדגמה ותמונת מצב סינתטית (22KB, 5KB ב-gzip), עם gzip, ETag ו-304. `loadtest/read-campaign.js` מריץ שני תרחישים יחד: מבקרים חדשים שטוענים את דף הקמפיין "קר", ומשתתפים שהדף פתוח אצלם וקוראים את תמונת המצב כל 12 שניות, הקצב של שלב הסיום. הסקריפט מסרב לכל יעד שאינו המחשב המקומי. הוראות: `loadtest/README-read.md`.
k6 1.4.2 הורד מ-GitHub, ונבדק מול קובץ ה-checksums הרשמי. רץ עם `--no-usage-report`.

| ריצה | מבקרים חדשים בשנייה | משתתפים | בקשות בשנייה | שגיאות | טעינה קרה p95 | תמונת מצב p95 | תוצאה |
|---|---|---|---|---|---|---|---|
| ברירת מחדל, 60 שניות | 10 | 300 | 928 | 0% | 26ms | 1ms | PASS |
| 30 שניות | 30 | 1,000 | 3,284 | 0% | 71ms | 4ms | PASS |
| 30 שניות | 60 | 1,000 | 4,780 | 0% | 323ms | 21ms | PASS |

**מה המספרים אומרים:** הזמנים מודדים תהליך Node אחד בארגז החול (4 ליבות), לא את Cloudflare. מה שתקף לעולם האמיתי:
- **כל מבקר חדש בדף קמפיין עולה 73 בקשות ובערך 285KB ברשת** (כ-4.3MB בשנייה ב-10 מבקרים בשנייה). קישור שנשלח ל-1,000 איש שנכנסים בדקה אחת הוא כ-280MB מה-CDN.
- **1,000 משתתפים עם הדף פתוח בשלב הסיום** הם כ-83 קריאות לתמונת המצב בשנייה. רוב הקריאות חוזרות כ-304 או מהמטמון, כל עוד ה-CDN מכבד את `Cache-Control` ואת ה-ETag.
- בריצה הראשונה כל 300 המשתתפים פתחו את הדף באותה מילישנייה, ו-p95 קפץ ל-3 שניות בגלל תור החיבורים של השרת המדומה. מכאן הפיזור של 20 שניות בתרחיש, ותזכורת שפרץ של בית ספר שלם שמצטרף יחד הוא תרחיש שה-CDN צריך לשאת.

### ממצאים והצעות ל-lazy loading (לפי השפעה)

| # | חומרה | קובץ ושורה | ממצא | תיקון מוצע |
|---|---|---|---|---|
| P1 | בינוני | `vite.config.ts:100, 107` | מפת הטעינה המוקדמת של דף הקמפיין ריקה (`"campaign":null` ב-`index.html`). הקוד מחפש את הצ'אנק לפי `facadeModuleId`, אבל CampaignPage חולק לצ'אנק משותף עם GroupPage ואין לו facade. לכן בדף הקמפיין אין טעינה מקבילה של הקבצים, וגם לא preload לתמונת הכיסוי של ההדגמה (שורה 107), שהיא אלמנט ה-LCP. | למצוא את הצ'אנק גם לפי `Object.keys(c.modules)`, כמו ב-`scripts/perf/build-weight.mjs`, ולהוסיף בדיקה שנכשלת אם ערך במפה הוא `null`. |
| P2 | בינוני | `src/pages/home/Hero.tsx:150` | ה-Hero של מסך הבית מציג את דף הקמפיין האמיתי ב-iframe. כך מסך הבית מוריד את כל דף הקמפיין (CampaignPage 120KB, תמונת הכיסוי 67KB) ומריץ את האפליקציה פעמיים: 2 שניות JS בטלפון בינוני, ומשקל של 762KB במקום 170KB. `loading="lazy"` לא עוזר, כי ה-iframe נמצא במסך הראשון. | במובייל להציג תמונה או וידאו קצר של הדף, ולטעון את ה-iframe רק בלחיצה. במחשב לטעון אותו אחרי `load` ו-idle. |
| P3 | בינוני | `src/features/tehillim/store.ts:3` | `psalms.json` (176KB גולמי, כל 150 הפרקים) נכנס לצ'אנק של דף הקמפיין. כל מבקר בכל קמפיין מוריד את ספר תהילים, גם כשמבצע תהילים כבוי. | `await import('./psalms.json')` רק כשהמודול פעיל, או קובץ JSON נפרד לכל פרק שנטען לפי הצורך. |
| P4 | בינוני | `src/pages/campaign/campaign-page.css:404` | השעון "זמן שנותר" (`.clk`) מזיז את התוכן: CLS של 0.121 בדף הקמפיין, מעל הסף המומלץ של 0.1. | גובה קבוע או `min-height` לשעון, ו-`font-variant-numeric: tabular-nums` לספרות. |
| P5 | נמוך | `src/pages/campaign/CampaignPage.tsx:14, 29` ועוד | מודולים שרוב הקמפיינים לא מפעילים נכנסים סטטית לצ'אנק הקמפיין: ParticipantShop (29KB), FeaturePeek (23KB), MyArea (20KB), TehillimLive (13KB), TicketsLive (13KB). | `React.lazy` לכל מודול, שנטען רק כשהוא פעיל בקמפיין. |
| P6 | נמוך | `src/features/peek/FeaturePeek.tsx:12` | FeaturePeek מייבא את `Prizes` מ-CampaignPage, ולכן לשונית התוספות בדשבורד (`Features`) מושכת את כל הצ'אנק של דף הקמפיין (120KB ב-gzip). | להעביר את `Prizes` לקובץ קומפוננטה משלו. |
| P7 | נמוך | `assets/index-*.css` (ה-CSS של הסקריפט הראשי) | קובץ ה-CSS הראשי חוסם רינדור: חיסכון משוער של 450 עד 1,050ms לפי המסך. | CSS קריטי בתוך ה-HTML למסך הראשון, ופיצול ה-CSS לפי מסך. |
| P8 | נמוך | `src/features/boxes/heroAssets.ts` | תמונות התיבה הן PNG בגודל 270 עד 670KB לתמונה. הן נטענות רק כשפותחים תיבה, אבל זה הרבה בחבילת גלישה. | WebP או AVIF עם שקיפות, שבדרך כלל קטנים פי כמה מ-PNG. כדאי לבדוק את האיכות מול המקור. |
| P9 | נמוך | `scripts/security-headers.ts:16, 56` | (גם M3 בחלק ה) ה-CSP חוסם את `wss`, ולכן בחידון החי כל שחקן עובר לשאילתות חוזרות במקום דחיפה. בחידון עם מאות שחקנים זה מכפיל את הקריאות לשרת. | `wss://<project>.supabase.co` ב-`connect-src` כשהחידון החי פתוח. |

### איך מריצים את כלי חלק ד

```bash
node scripts/perf/build-weight.mjs                                   # דוח משקל (בונה לתיקייה זמנית)
node scripts/perf/build-weight.mjs --json /tmp/gm-weight.json --keep /tmp/gm-demo-dist
node loadtest/mock-cdn.mjs --dist /tmp/gm-demo-dist --weight /tmp/gm-weight.json --port 8787 &
k6 run --no-usage-report loadtest/read-campaign.js                   # עומס קריאה מקומי
# Lighthouse: GitHub › Actions › "Lighthouse (הדגמה, מובייל)" › Run workflow
node scripts/perf/lighthouse-summary.mjs lh/home.report.json lh/campaign.report.json lh/dashboard.report.json
```

**מה לא נעשה:** Lighthouse לא רץ בארגז החול, רק ב-GitHub Actions. כל מסך נמדד בריצה אחת לכל הפעלה, ושתי ההפעלות נתנו ציונים קרובים (תנודה של עד 4 נקודות). לא נמדד מול האתר האמיתי ב-Cloudflare, ולא בטלפון אמיתי.
