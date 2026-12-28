# GiveMitz: מדריך הפעלה (Runbook)

המסמך בנוי משני חלקים:
- **חלק א, כשמשהו נשבר:** ארבעה מצבים, ולכל אחד תסמין, בדיקה ופעולה. כתוב לקריאה מהטלפון.
- **חלק ב, פריסה ותחזוקה (סעיפים 1 עד 6):** איך פורסים, איפה הסודות (שמות בלבד), איך חוזרים אחורה ואיך מגבים.

אין כאן אף ערך של סוד, ואסור להוסיף כזה. ערך של סוד נכנס רק בדשבורד המתאים, לא בקובץ, לא בצ'אט ולא בבקשת מיזוג.

מסמכים קשורים: [INCIDENTS.md](INCIDENTS.md) (שרת איטי, תשלום תקוע, דף ציבורי שלא מתעדכן), [RELEASE_CHECKLIST.md](RELEASE_CHECKLIST.md) (לפני שחרור), [BACKUP_RESTORE_HE.md](BACKUP_RESTORE_HE.md) (גיבוי מפורט), [OWNER_STEPS_HE.md](OWNER_STEPS_HE.md) (הגדרות שרק הלל עושה), [OPERATOR_GUIDE.md](OPERATOR_GUIDE.md) (לוח הבקרה), [../HANDOFF.md](../HANDOFF.md) (מצב נוכחי).

# חלק א: כשמשהו נשבר

עודכן ב-21.12.2026 לפי הקוד ב-`claude/integration` (קומיט 89dbcb4, אחרי מיזוג כל בקשות סיום 2).

**בכל תקלה, קודם:**
1. מה המשתמש רואה: צילום מסך, איזה מסך, טלפון או מחשב, ומתי.
2. כמה זה רחב: קמפיין אחד או כולם.
3. מה השתנה לאחרונה: פריסה, מועמד, טוקן, סוד. אם התקלה התחילה מיד אחרי שינוי, חוזרים ממנו (סעיף 4).

**כלל:** כל צעד כאן הוא קריאה בלבד, חוץ ממה שמסומן **פעולה**. פעולה רק אחרי "כן" של הלל. לא מריצים UPDATE ידני על נקודות, כרטיסים או תשלומים, ולא מכבים הגנות כדי "לשחרר".

## א. הצטרפות לא עובדת

**תסמין:** משתתפים לוחצים "הצטרפות" ומקבלים הודעה במקום להיכנס.

**בדיקה: איזו הודעה הם רואים?**
- **"ההצטרפות לקמפיין עוד לא פתוחה בשרת הזה."**
  - חסר סוד בשרת: `GIVEMITZ_TURNSTILE_SECRET`, או ש-`GIVEMITZ_RECOVERY_DERIVATION_SECRET` קצר מ-32 תווים.
  - בודקים ב-Supabase › Edge Functions › Secrets, או בלוח הבקרה › מערכת › "יכולות פתוחות" (מוגדר / חסר).
- **"צריך לסמן את בדיקת האבטחה הקצרה" או "לאשר שאתם לא רובוט", והבדיקה לא מופיעה בכלל:**
  - בבנייה חסר `VITE_GM_TURNSTILE_SITE_KEY`, או שהדומיין לא רשום ב-Turnstile של Cloudflare.
- **הבדיקה מופיעה, ובכל זאת נדחים:**
  - הסוד ב-Supabase לא תואם למפתח של Turnstile, או שהכתובת של האתר שונה מזו ש-Turnstile אישר (השרת משווה את שם האתר בדיוק).
  - אם Cloudflare לא עונה, השרת מסרב זמנית. מנסים שוב בעוד דקה.
- **"אי אפשר להצטרף לקמפיין הזה כרגע."**
  - הקמפיין לא פעיל: עוד לא התחיל, כבר נגמר, בוטל, או שלא הופעל אחרי תשלום.
  - בודקים בלוח הבקרה › קמפיינים › פרטים: סטטוס ותאריכים.
- **"הקמפיין מלא."**
  - הגיעו למספר המשתתפים בחבילה.
- **"יותר מדי בקשות ברגע."**
  - מגבלת שימוש. הצטרפות מוגבלת ל-1,000 בבת אחת ו-500 בדקה לכל רשת (R83). בית ספר שלם על Wi-Fi אחד יכול להגיע לזה. ממתינים דקה.
- **שום דבר לא נטען, לכל המשתתפים:**
  - הכתובת של האתר לא נמצאת ב-`GIVEMITZ_ALLOWED_ORIGINS`, או שהפונקציה `campaign-api` לא פרוסה. בודקים ב-Supabase › Edge Functions › campaign-api › Logs.

**פעולה:**
- סוד חסר או לא תואם: **פעולה:** הלל מזין את הערך הנכון בדשבורד. לא יוצרים סוד חדש בלחץ.
- קמפיין מלא: **פעולה:** הבעלים משדרג חבילה, או המפעיל נותן "הענקת חבילה" (רק לטיוטה או לחינמי, ראו OPERATOR_GUIDE).
- **לא מחליפים** את `GIVEMITZ_RECOVERY_DERIVATION_SECRET` בזמן תקלה. הוא קובע את קודי השחזור של כל המשתתפים, והחלפה שוברת אותם.

## ב. הגרלה תקועה

**איך זה עובד:** אין הגרלה אוטומטית. הבעלים לוחץ "כן, להגריל" בדשבורד, פעם אחת לכל יום שנגמר, ופעם אחת להגרלה הסופית אחרי סוף הקמפיין. התקנון חייב לקבל אישור של המפעיל לפני שהקמפיין מתחיל.

**תסמין:** הבעלים מקבל "השרת לא איפשר את ההגרלה: היום עוד לא נגמר, ההגרלה כבר נעשתה, או שהתקנון לא אושר", או שהכפתור לא מופיע בכלל.

**בדיקה:**
- **הכפתור לא מופיע:**
  - חסר הטוקן `raffle-draws` בבנייה, או הדגל `GIVEMITZ_ENABLE_RAFFLE_DRAWS` בשרת. הגרלה יומית צריכה גם `GIVEMITZ_R29_DAILY_RAFFLES_ENABLED`, וסופית גם `GIVEMITZ_R36_FINAL_RAFFLES_ENABLED`.
  - המודול "הגרלות" כבוי בקמפיין.
- **"התקנון לא אושר":**
  - אישור אפשרי רק לטיוטה שעוד לא התחילה. אם הקמפיין כבר רץ בלי אישור, **אי אפשר לאשר אותו עכשיו.** ההגרלה האמיתית לא תרוץ בקמפיין הזה.
- **"היום עוד לא נגמר":**
  - הגרלה יומית רק אחרי סוף היום, לפי אזור הזמן של הקמפיין. הגרלה סופית רק אחרי סוף הקמפיין.
- **"ההגרלה כבר נעשתה":**
  - כל יום מוגרל פעם אחת בלבד, והתוצאה קבועה. זה לא באג: זה מה שמונע הגרלה חוזרת עד שיוצא זוכה "נוח".
- **הלחיצה נתקעה באמצע (אין רשת):**
  - הדפדפן שומר את מזהה הבקשה. לוחצים שוב, והשרת מחזיר את **אותה** תוצאה, לא הגרלה שנייה.
- **"Too many tickets" בלוגים:**
  - יותר מ-500,000 כרטיסים במאגר הסופי. המועמד R88 מסיר את המגבלה הזאת ומגביל כרטיסים למשתתף, **ולא הוחל.**

**פעולה:**
- דגל או טוקן חסרים: **פעולה:** להדליק לפי OWNER_STEPS, רק אחרי שהמועמדים R27, R29, R36 ו-R79 מוחלים ו-campaign-workspace פרוס.
- **אף פעם** לא כותבים זוכה ידנית במסד. טבלאות התוצאות נעולות לשינוי ולמחיקה, וטוב שכך.

## ג. חידון חי לא נטען

**איך זה עובד:** המנחה פותח חידון ומקבל קוד בן 6 ספרות. שחקנים נכנסים עם הקוד, והמסך הגדול מציג את מצב החידון. עדכונים מגיעים בדחיפה (Realtime). אם הדחיפה לא עובדת, האפליקציה עוברת לבדיקה חוזרת, ומאטה מעט.

**בדיקה: מה רואים?**
- **אין לשונית "חידונים חיים" בכלל:** חסר הטוקן `quiz-live` בבנייה, או שהתוספת לא נבחרה בקמפיין.
- **"אפשר להפעיל חידון רק בקמפיין פעיל."** הקמפיין לא רץ עכשיו.
- **"החידון הזה כבר פתוח. סיימו את ההפעלה הקודמת."** יש הפעלה פתוחה. המנחה מסיים אותה ואז פותח חדשה.
- **"הצטרפו קודם לקמפיין, ואז לחידון."** השחקן לא מחובר לקמפיין במכשיר הזה. נכנס דרך דף הקמפיין או עם קוד השחזור.
- **"החדר נעול כרגע" / "החידון כבר התחיל, ואין כניסה מאוחרת":** הגדרות של המנחה. הוא פותח את החדר.
- **"לא מצאנו את זה" במסך הגדול:** קוד שגוי, או שעברו יותר משעתיים מסוף ההפעלה. המסך הגדול עובד רק שעתיים.
- **הכול נטען אבל העדכונים איטיים (כמה שניות):**
  - הדחיפה לא עובדת והאפליקציה בבדיקה חוזרת. בודקים שהסוד `GIVEMITZ_QUIZ_RT_SECRET` מוגדר, ובדפדפן (כלי מפתחים › Console) שאין חסימה של `wss://` בגלל CSP.
  - זה לא מפיל את החידון, אבל עם מאות שחקנים מעמיס על השרת.
- **"המנחה עוד לא משדר/ת" או "מצלמה היא תוספת פרימיום":** וידאו וקול של המנחה כבויים עד שמדליקים `GIVEMITZ_QUIZ_MEDIA_ENABLED` (ולמצלמה גם `GIVEMITZ_QUIZ_VIDEO_ENABLED`). החידון עובד גם בלי זה.

**פעולה:**
- סוד או טוקן חסרים: **פעולה:** להוסיף לפי LIVE_QUIZ.md §7.
- מאז בקשה 19 (אבטחת החידון, ממוזגת), הדחיפה דורשת את המועמד R90 **לפני** פריסת campaign-api. אם פרסו בלי R90, הדחיפה לא תעבוד והחידון יעבור לבדיקה חוזרת. **פעולה:** להחיל את R90 באישור.

## ד. המסד מלא

**רקע:** בתוכנית החינמית של Supabase יש תקרה לגודל המסד ולאחסון. את המספרים המדויקים בודקים בדף התמחור של Supabase, כי הם משתנים. כשעוברים את התקרה, Supabase עלול להעביר את המסד לקריאה בלבד: אי אפשר להצטרף, לדווח או לאשר.

**תסמין:** הודעות "לא זמין כרגע" על כל פעולת כתיבה, בכל הקמפיינים, בזמן שקריאה עובדת.

**בדיקה:**
1. לוח הבקרה › מערכת › "גודל מסד הנתונים".
2. Supabase › Reports › Database: גודל ושימוש.
3. מה תופס מקום (מהגדול לקטן, בדרך כלל):
   - **דיווחים, ניקוד ויומני ביקורת:** נשמרים לתמיד. אין להם ניקוי בקוד.
   - **חידונים חיים:** שחקנים, תשובות ומצב המסך נשמרים לתמיד.
   - **יומן חיבור Claude (MCP):** יש פונקציית ניקוי (`gm_r66_mcp_cleanup`, 180 יום לקריאות ו-90 לטיוטות), אבל **היא לא מתוזמנת.**
   - **מגבלות שימוש:** טבלה שמתנקה לבד כל 5 דקות. לא אמורה לגדול.

**פעולה:**
- **פעולה:** גיבוי מלא **לפני** כל ניקוי (סעיף 5).
- **פעולה:** להריץ את `gm_r66_mcp_cleanup` ידנית, באישור.
- **פעולה:** אם המסד באמת מלא, ההחלטה להגדיל את התוכנית שייכת להלל, כי היא עולה כסף.
- **לא** מוחקים דיווחים, נקודות או יומני ביקורת כדי לפנות מקום. ניקוי של נתונים כאלה דורש מדיניות שמירה (ראו PRIVACY_AND_DATA) ומועמד SQL עם בדיקה.
- **לא קשור לגודל, אבל נראה דומה:** פרויקט חינמי שלא היה בו שימוש זמן רב עלול להיות מושהה על ידי Supabase. אז **שום דבר** לא נטען, גם לא קריאה. מחדשים אותו מהדשבורד של Supabase.

# חלק ב: פריסה ותחזוקה


## 1. המערכת במשפט אחד לכל חלק

| חלק | איפה הוא רץ | איך הוא מתעדכן |
|---|---|---|
| האתר (React, סטטי) | Cloudflare Pages. staging: הפרויקט `givemitz-staging`, מהענף `claude/integration`, בפקודה `npm run build:staging` | אוטומטית בכל דחיפה לענף |
| פונקציות השרת (11) | Supabase Edge Functions, פרויקט staging `npzqmbtnmmdonupjpvlz` | ידנית: `.github/workflows/deploy-staging.yml` |
| מסד הנתונים | Supabase Postgres, אותו פרויקט | ידנית: מיגרציות, ואחריהן קובצי candidates אחד אחד |
| תמונת המצב הציבורית | Supabase Storage (`givemitz-public-snapshots`), נכתבת על ידי `snapshot-publisher` | כל דקה: Cloudflare Worker בשם `givemitz-snapshot-clock` שולח POST לפונקציה |
| תמונות ולוגואים | Cloudflare R2 (דלי ציבורי ודלי פרטי להוכחות) | מהפונקציות `campaign-media` ו-`campaign-proof` |
| הגנה מבוטים | Cloudflare Turnstile | הגדרה בדשבורד של Cloudflare |
| תשלומים | Grow דרך Make. עדכון מ-Grow מגיע ל-`grow-make-billing/notify`, והשרת מאמת אותו מול Grow לפני שהוא פותח משהו | הגדרה ב-Make וב-Grow. כרגע sandbox בלבד |

ייצור (production) עוד לא קיים. כל מה שכתוב כאן על staging חל גם על ייצור, עם מזהה פרויקט אחר.

## 2. פריסה

הכלל: **מסד, אחר כך שרת, אחר כך אתר, ואחר כך פתיחת היכולת.** כל שלב מחכה ל"כן" של הלל.

1. **גיבוי מלא** של המסד לפני כל שינוי (סעיף 5).
2. **בדיקה על מסד זמני.** כל candidate חדש מוחל קודם על Postgres 16 מקומי עם כל השרשרת, והבדיקה שלו ב-`candidates/tests/` עוברת. הכלים: `scripts/sql-chain.sh` (חלק א) או `backend/unified/tools/local_pg16_harness.sh`. אחר כך `node scripts/security/license-report.mjs` ובדיקת הקטלוג `scripts/security/catalog-audit.sql` על אותו מסד.
3. **החלת candidate על staging**, אחד בכל פעם, לפי הסדר ב-`backend/unified/supabase/candidates/PENDING.md`. לכל candidate יש drift guard: אם הגוף של פונקציה ב-staging לא תואם למה שהוא מצפה לו, הוא מסרב ולא משנה כלום. לא עורכים מיגרציה שכבר הוחלה.
4. **בדיקה אחרי ההחלה:** אף פונקציה לא פתוחה ל-`anon` או ל-`authenticated`, לכל טבלה יש RLS, ויועצי האבטחה של Supabase לא מראים אזהרה חדשה.
5. **פריסת פונקציות:** GitHub › Actions › "Deploy Edge Functions to staging (manual)" › Run workflow, ובשדה האישור מקלידים את מזהה הפרויקט. הקובץ פורס את כל הפונקציות עם `--no-verify-jwt` (כל פונקציה מאמתת בעצמה). הסוד היחיד שהוא צריך: `SUPABASE_ACCESS_TOKEN` בסודות של GitHub.
6. **האתר** נבנה ונפרס לבד מ-`claude/integration`. לבדוק ש-`_headers` נבנה (CSP), בטלפון ובמחשב.
7. **פתיחת היכולת:** מוסיפים את הטוקן שלה ל-`VITE_GM_ACCEPTED` (או ל-`VITE_GM_ACCEPTED_EXTRA` ב-staging) ובונים מחדש, ואם צריך מדליקים את דגל השרת שלה (סעיף 3). טוקן נפתח רק אחרי שהשרת והמסד שלו כבר פרוסים ונבדקו.

מה לא עושים: לא פורסים מהמחשב האישי בלי הקובץ הידני, לא מחילים candidate ישר על ייצור, ולא פותחים טוקן לפני שהשרת שלו פרוס.

## 3. סודות והגדרות (שמות בלבד)

### סודות של פונקציות השרת (Supabase › Edge Functions › Secrets)

`SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` ו-`SUPABASE_ANON_KEY` מגיעים אוטומטית מ-Supabase. כל השאר מוגדרים ידנית.

| תחום | שמות |
|---|---|
| בסיס | `GIVEMITZ_ENVIRONMENT`, `GIVEMITZ_ALLOWED_ORIGINS`, `GIVEMITZ_PUBLISHABLE_KEY`, `GM_PUBLIC_ORIGIN`, `GM_SHELL_URL`, `GIVEMITZ_CLIENT_IP_HEADER` |
| הגנה ומגבלות | `GIVEMITZ_TURNSTILE_SECRET`, `GIVEMITZ_RECOVERY_DERIVATION_SECRET`, `GIVEMITZ_RATE_LIMIT_SECRET`, `GIVEMITZ_R62_RATE_LIMIT` |
| תמונת מצב ציבורית | `GIVEMITZ_SNAPSHOT_JOB_SECRET`, `GIVEMITZ_PUBLISH_MAX_JOBS`, `GIVEMITZ_PUBLISH_MAX_PARALLEL`, `GIVEMITZ_CITY_SNAPSHOTS_ENABLED`, `GIVEMITZ_ALLOW_DYNAMIC_PUBLIC_READS` |
| אחסון R2 | `GIVEMITZ_R2_ENABLED`, `GIVEMITZ_R2_ACCOUNT_ID`, `GIVEMITZ_R2_ACCESS_KEY_ID`, `GIVEMITZ_R2_SECRET_ACCESS_KEY`, `GIVEMITZ_R2_PUBLIC_BUCKET`, `GIVEMITZ_R2_PUBLIC_ORIGIN`, `GIVEMITZ_R2_PRIVATE_BUCKET`, `GIVEMITZ_R2_PRIVATE_ACCESS_KEY_ID`, `GIVEMITZ_R2_PRIVATE_SECRET_ACCESS_KEY` |
| הוכחה בתמונה | `GIVEMITZ_PRIVATE_PROOF_ENABLED`, `GIVEMITZ_PROOF_RETENTION_KEY`, `GIVEMITZ_LEGACY_STORAGE_UPLOAD_ENABLED`, `GIVEMITZ_LEGACY_PENDING_READ_ENABLED` |
| תשלומים | `GIVEMITZ_GROW_MAKE_MODE`, `GIVEMITZ_MAKE_CHECKOUT_WEBHOOK`, `GIVEMITZ_MAKE_CHECKOUT_SECRET`, `GIVEMITZ_GROW_MAKE_SIGNING_SECRET`, `GIVEMITZ_MAKE_WEBHOOK_HOSTS`, `GIVEMITZ_GROW_CHECKOUT_HOSTS` |
| בינה מלאכותית | `GIVEMITZ_AI_LIVE_ENABLED`, `GIVEMITZ_GEMINI_KEY`, `GIVEMITZ_GEMINI_MODEL`, `GIVEMITZ_OPENAI_KEY`, `GIVEMITZ_OPENAI_MODEL`, `GIVEMITZ_GENERATOR_AI_ENABLED`, `GIVEMITZ_GENERATOR_AI_KEY`, `GIVEMITZ_GENERATOR_AI_MODEL`, `GIVEMITZ_GENERATOR_AI_URL`, `GIVEMITZ_GENERATOR_AI_DAILY_LIMIT` |
| חידון חי | `GIVEMITZ_QUIZ_RT_SECRET`, `GIVEMITZ_QUIZ_MEDIA_ENABLED`, `GIVEMITZ_QUIZ_VIDEO_ENABLED`, `GIVEMITZ_CF_RT_APP_ID`, `GIVEMITZ_CF_RT_APP_SECRET` |
| חיבור Claude (MCP) | `GIVEMITZ_MCP_ENABLED`, `GIVEMITZ_MCP_RESOURCE`, `GIVEMITZ_MCP_SCOPES`, `GIVEMITZ_MCP_CLIENT_IDS`, `GIVEMITZ_MCP_DRAFT_CLIENT_IDS`, `GIVEMITZ_MCP_ALLOWED_ORIGINS` |
| דגלי יכולות (הערך `true`) | `GIVEMITZ_R4_STUDIO_V2_SAVE_ENABLED`, `GIVEMITZ_R5_MILESTONES_ENABLED`, `GIVEMITZ_R13_STYLE_LIBRARY_ENABLED`, `GIVEMITZ_R21_RESULTS_ENABLED`, `GIVEMITZ_R22_HEALTH_ENABLED`, `GIVEMITZ_R28_STUDIO_HISTORY_ENABLED`, `GIVEMITZ_R29_DAILY_RAFFLES_ENABLED`, `GIVEMITZ_R30_REWARD_SHOP_ENABLED`, `GIVEMITZ_R33_BONUS_ENABLED`, `GIVEMITZ_R36_FINAL_RAFFLES_ENABLED`, `GIVEMITZ_R60_COMMERCE_ENABLED`, `GIVEMITZ_R60_ADMIN_ENABLED`, `GIVEMITZ_ENABLE_RAFFLE_DRAWS` |

הרשימה נאספה מהקוד ב-`backend/unified/supabase/functions` ב-20.12.2026. מה כל דגל פותח, ובאיזה סדר: `docs/OWNER_STEPS_HE.md` §4 ו-§11–§15.

### סודות במקומות אחרים

| איפה | שם | למה |
|---|---|---|
| GitHub › Settings › Secrets › Actions | `SUPABASE_ACCESS_TOKEN` | פריסת הפונקציות |
| Cloudflare Worker `givemitz-snapshot-clock` | `JOB_SECRET` | אותו ערך כמו `GIVEMITZ_SNAPSHOT_JOB_SECRET` |
| Supabase › Vault | `givemitz_snapshot_job_secret` | שמור לתזמון ב-pg_cron (לא בשימוש כרגע) |
| Cloudflare › Turnstile | Secret key | אותו ערך כמו `GIVEMITZ_TURNSTILE_SECRET` |
| Make | מפתח ה-API של ה-webhook, וכתובת ה-webhook | אותם ערכים כמו `GIVEMITZ_MAKE_CHECKOUT_SECRET` ו-`GIVEMITZ_MAKE_CHECKOUT_WEBHOOK` |

### ערכים ציבוריים של האתר (לא סודות)

`VITE_GM_SUPABASE_URL`, `VITE_GM_PUBLISHABLE_KEY`, `VITE_GM_TURNSTILE_SITE_KEY`, `VITE_GM_PUBLIC_ORIGIN`, `VITE_GM_ACCEPTED`, `VITE_GM_ACCEPTED_EXTRA`, `VITE_PUBLIC_FONT`. הם נכנסים לקוד שבדפדפן, ולכן אסור לשים בהם מפתח service role, מפתח סודי או סוד של Turnstile.

### החלפת סוד

1. יוצרים ערך חדש.
2. מעדכנים אותו בכל המקומות שבטבלה (למשל `GIVEMITZ_SNAPSHOT_JOB_SECRET` גם ב-Worker).
3. בודקים שהתכונה עובדת (למשל שתמונת המצב מתעדכנת).
4. רק אז מבטלים את הערך הישן אצל הספק.

`GIVEMITZ_RECOVERY_DERIVATION_SECRET` שונה מכל השאר: מחליפים אותו רק בתוכנית מסודרת, כי הוא קובע את קודי השחזור של המשתתפים. החלפה בלי תוכנית תשבור את הקודים שכבר חולקו.

## 4. חזרה אחורה (rollback)

| מה נשבר | הדרך המהירה | הדרך המלאה |
|---|---|---|
| יכולת חדשה באתר | להוציא את הטוקן שלה מ-`VITE_GM_ACCEPTED` ולבנות מחדש. בלי הטוקן היכולת סגורה בממשק | לחזור לפריסה קודמת |
| האתר כולו | Cloudflare Pages › Deployments › הפריסה הקודמת › Rollback. לוקח שניות | `git revert` של המיזוג ב-`claude/integration` |
| פונקציית שרת | לכבות את הדגל שלה (`GIVEMITZ_..._ENABLED=false`), וכך היכולת נסגרת בשרת בלי פריסה | להריץ את קובץ הפריסה הידני מהגרסה הקודמת (Run workflow מתוך הענף או ה-commit הקודם) |
| candidate במסד | אין "ביטול". כותבים candidate חדש שמחזיר את ההתנהגות הקודמת, עם drift guard, ומחילים אותו באותו תהליך | שחזור מגיבוי לפרויקט חדש (סעיף 5) |
| נתוני קמפיין אחד | שחזור הקמפיין מקובץ הגיבוי שלו (`campaign_backup.py restore`) | |

כללים:
- חוזרים אחורה קודם לאתר ולדגלים, ורק אחר כך לשרת. במסד נוגעים אחרון.
- פונקציה ישנה מול מסד חדש עובדת ברוב המקרים, כי ה-candidates מוסיפים ולא מוחקים. פונקציה חדשה מול מסד ישן לא עובדת. לכן לא מחזירים מסד אחורה בלי להחזיר קודם את הפונקציות.
- אחרי חזרה אחורה רושמים מה קרה ב-HANDOFF.md, ומה צריך כדי לנסות שוב.

## 5. גיבוי ושחזור

ההוראות המלאות ב-[BACKUP_RESTORE_HE.md](BACKUP_RESTORE_HE.md). בקצרה:

- **אין PITR ב-Supabase Free**, והגיבוי היומי שלהם לא ניתן להורדה. לכן מגבים בעצמנו.
- **גיבוי מלא:** `pg_dump` של `public` ושל `auth` פעם בשבוע, ותמיד לפני candidate או פריסה. הקובץ מכיל כינויים של קטינים ומיילים של מארגנים: שומרים אותו מוצפן, לא שולחים לאף אחד, ומוחקים גיבויים בני יותר מ-4 שבועות.
- **גיבוי של קמפיין אחד:** `python3 backend/unified/tools/p2_infra/campaign_backup.py export <מזהה> campaign.json`. השחזור דורש `GM_RESTORE_CONFIRM=<מזהה>`, רץ בטרנזקציה אחת ומסרב כשיש התנגשות.
- **שחזור מלא** הוא תמיד לפרויקט חדש: יוצרים פרויקט, מחילים את המיגרציות וה-candidates לפי `backend/operations/r34_release_plan.json`, משחזרים נתונים (`pg_restore --data-only --disable-triggers`), ומחליפים את כתובת הפרויקט באתר ובסודות.
- **לא בגיבוי:** קבצים ב-R2 (לוגו, כיסוי, הוכחות), סודות, הגדרות Auth ותזמונים. הם רשומים כאן ובמסמך OWNER_STEPS.
- **בדיקת שחזור:** פעם בחודש משחזרים את הגיבוי האחרון למסד זמני ומריצים עליו את `scripts/security/catalog-audit.sql`. גיבוי שלא שוחזר אף פעם הוא גיבוי שלא בטוח שעובד.

## 6. בדיקות בריאות קבועות (קריאה בלבד)

| מה | איך |
|---|---|
| תמונות מצב | `backend/operations/r10_snapshot_health_readonly.sql`: משימות בפיגור, כישלונות, פרסום אחרון |
| תשלומים | `backend/operations/r16_commercial_health_readonly.sql`: הזמנות ממתינות, מאומתות שלא הופעלו |
| כתיבות | `backend/operations/r11_write_health_readonly.sql` |
| בריאות כללית | `backend/operations/r15_health_readonly.sql` |
| יועצי Supabase | Supabase › Advisors › Security ו-Performance |

כל הקבצים פותחים ב-`BEGIN READ ONLY` ולא מדפיסים סודות או פרטים אישיים.
