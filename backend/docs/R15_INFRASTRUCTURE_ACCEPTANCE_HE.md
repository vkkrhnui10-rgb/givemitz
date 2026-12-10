# R15 — תשתיות פרסום, ניטור והרשאות (מועמד בלבד)

מקור R14 המאומת. אין שינוי ל-46 migrations הקיימות או ל-4 מועמדי מוצר; אין פריסה, אין Cron חדש, אין העלאת קבצים, אין קריאה לספק חיצוני. מסמך זה מוסיף שערי קבלה לשלב 4 בתוכנית R12, ולא סוגר את שלב 4.

## שינויים
- `unified/supabase/functions/snapshot-publisher/index.ts`: פרסום בגלים של עד ארבע עבודות במקביל. claim מקסימום 20 פרסומים ו-10 הסרות לקריאה. נקודת עצירת קבלת עבודות נוספות אחרי 45s; כל עבודה שכבר נתפסה מטופלת, עם timeout 6s לכל HTTP hop. אין הבטחת ביטול של פעולה מרוחקת. תשובת 503 אם יש כשל פרסום/הסרה/ack/claim; 200 אינו מבטיח שכל התור ריק.
- R2 ציבורי: מאפשר רק origin HTTPS מדויק ומפתח `campaigns/<campaign UUID>/<kind>-<asset UUID>.<ext>` (png/jpg/webp), בנוסף לנתיב Supabase הקיים. לא מאפשר URL שרירותי, private bucket, query string או נתיב לקמפיין אחר. אין שינוי לכתיבה למדיה פרטית. אם origin אינו מוגדר, R2 אינו מופיע ב-snapshot.
- `public-snapshot-client.mjs`: חוזה V2 תוקן ל-12 אירועי feed (כמו publisher), 200 שורות אנשים; ללא fallback או קריאת DB מהצופה.
- `operations/r15_network_acl_candidate.sql`: תיקון הרשאות אפקטיביות של pg_net. S27 הסיר הרשאות, אך S29 התקין מחדש extension; כיום anon/authenticated מחזיקים EXECUTE ו-USAGE. זה פער הרשאות, לא ראיה לניצול חיצוני. הסקריפט מחייב בדיקת צרכנים מראש ומסרב אם Cron פעיל; transaction + readback אפקטיבי לפני commit. אם בעלות extension או inherited grants מונעות תיקון, לא לעקוף; נדרש טיפול מפעיל. לא לפרוס כעת.
- `operations/r15_scheduler_install_candidate.sql`: Cron פעם בדקה, **מותקן כבוי** בלבד. לפני בקשת HTTP נבדק תור הפרסומים/הסרות לפי תנאי claim S34: קמפיין פעיל/הסתיים לאחרונה, lease פנוי, שינוי ledger/הצטרפות/audit או heartbeat 15 דקות. lock טרנזקציוני ומינימום 55s בין dispatches; 3 דקות cooldown לאחר timeout/תשובה חסרה/כשל. תור pg_net אסינכרוני, cooldown אינו הוכחה שכל פעולה מרוחקת הסתיימה. אין סודות בפקודת cron; הסוד נקרא מ-Vault רק כשצריך dispatch. נשמרים ID וזמן בלבד (48 שעות). אין לקרוא headers או תוכן תגובה; pg_net עצמו שומר זמנית headers ולכן תיקון ACL הוא תנאי מקדים. endpoint קבוע ל-staging; אין להריץ משוחזר או על clone שמכוון ל-staging חי.
- `operations/r15_preflight_readonly.sql` — לפני התקנה; `r15_health_readonly.sql` — אחרי התקנה; הפרדה בין cron run, HTTP result, DB queue, takedown ופרסום בפועל. אין cron/SQL output למשתתף.

## קבלה נדרשת (טרם בוצעה)
1. מקומית: קבלת PG17 של R12 ומועמדי R13; אין להריץ script התזמון מול נתוני אמת/host אחר. בדוק ACL כולל inherited grants, הרשאות service role ו-postgres. אם חיבור מקומי ל-pg_net מדומה, אין לפנות לכתובת staging; השתמש ב-fixture מבודד והחלף URL רק בעותק הבדיקה. בדוק idle/no work, 40 jobs, שני dispatchers, failure/retry, stale leases, cancellation sweep, ledger adjustment, owner/group scope. אין להכריז GO על בדיקות Node בלבד.
2. התקן ואמת ACL בתיאום מפעיל; בדוק שהשירותים האחרים אינם משתמשים ב-net. לפני תחילת cron בדוק גיבוי/שחזור, רשומות job ותצורת auth. אין ליצור/להדפיס סוד ב-SQL Editor; המפעיל מזין אותו ב-Vault וב-Edge Secrets באותו ערך אקראי base64url, לפחות 32 תווים. אל תשלח לצ'אט. אין צורך במפתח service role נוסף ב-cron.
3. קבלת Edge בסביבת staging אחרי תיאום: deploy קוד R15, בדוק 403 ללא סוד, 503 כשחסר סוד, 200 בפרסום אמיתי עם fixture מאושר, R2 origin כשהמשתמש בוחר להגדיר, health readback, מצב תור ותוכן CDN ציבורי. ודא שאין private data או קישור R2 פרטי. אין להפעיל R2 חי כרגע.
4. רק אחרי קבלה ואישור מפעיל, השתמש ב-`r15_scheduler_activation_template.sql` (הפקודה מושבתת בהערה). בדוק שכל 40 קמפיינים ניזונים ללא starvation ובלי חריגה מיעד טריות 180s; אין הבטחה שהיעד יושג, במיוחד ב-burst. מדוד backlog, משך waves, latency/egress/cache hit, רענון 90–120s; אם נדרש, כוון batch/cadence לאחר מדידה. במבחן עומס אמיתי יעד 0 ניקוד כפול ו-0 דליפות.
5. ביטול: pause cron, לא להשמיד רשומות קיימות; השהיה אינה מבטלת בקשה שכבר נשלחה. דאג להשבתת cron לאחר restore ולפני חיבור רשת; בדוק recovery, TTL ופינוי אחסון. הסרה מה-CDN עדיין eventual, אין ביטול מיידי של עותק שצד שלישי שמר. יש להשלים backup/restore, ניטור התראות, Turnstile, TLS, MFA ו-R2 לפני GO.

## ל-Claude
אין API חדש לצופה או שינוי בפורמט מסמך Studio. השתמש באותו runtime R14; החלף רק את `public-snapshot-client.mjs` למימוש R15. הצג unavailable כאשר המקור לא זמין, וזמן generated_at כאשר זמין. אל תפתח fallback ל-DB/Edge, אל תציג יכולות חסומות ואל תוסיף polling חדש. ניטור Cron/ACL הוא למפעיל בלבד.

מקורות תיעוד רשמיים שנבדקו: https://supabase.com/docs/guides/functions/schedule-functions ; https://supabase.com/docs/guides/database/extensions/pg_net ; https://supabase.com/docs/guides/cron .
