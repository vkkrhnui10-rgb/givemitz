# GiveMitz S41 — מקור הבקאנד שנפרס ל־staging

**הקוד נפרס ואומת בענן.** פרויקט `npzqmbtnmmdonupjpvlz`. אין פריסה לייצור. `campaign-api` v21, `snapshot-publisher` v14, `grow-make-billing` v1. מיגרציה 37: `20261123220811_s41_integrated_backend_closure`, SHA256 `3f15de4711f0b5e56a0dad28bfd139fd2d10fe0ff1da7625283ba49fe734d5f2`.

## מקור מחייב
- `supabase/migrations/`: 36 מיגרציות היסטוריות ומיגרציית S41 אחת שנרשמה בפועל. `S41_COMBINED_MIGRATION.sql` הוא עותק זהה של האחרונה. אין להחיל אותם פעמיים.
- `candidate_migrations/`: 12 רכיבי מקור היסטוריים של המיגרציה המאוחדת; לא להריץ בנפרד.
- `supabase/functions/`: שלוש הפונקציות שתוכנן אומת ב־SHA256 מול הענן.
- `regression/`: סביבת בדיקות תאימות בלבד. אין לפרוס את הפרונט שבתוכה ואין לדרוס את עבודת הפרונט של Claude.
- חוזים מפורטים: `S39_FRONTEND_HANDOFF_HE.md`, `S40_FRONTEND_HANDOFF_HE.md`. דיווחי הסטטוס ההיסטוריים בהם מוחלפים בסטטוס S41.

## מה אומת
33/33 בדיקות חדשות, 382/382 בדיקות רגרסיה מותאמות מול קוד Edge שנפרס. בדיקת PG17 מלאה תחת service_role לפני הפריסה ואחריה (ROLLBACK), כולל קמפיינים, משימות, קבוצות, פרטיות, מכסות, אישור/דחייה, זכאות לתשלום. שתי בקשות נפרדות אימתו מכסה וניקוי; לא הייתה חפיפה בזמנים, לכן בדיקת race אמיתית עדיין חסרה. RLS ב־23/23 טבלאות, אין SELECT ישיר ל־anon/authenticated או RPC gm_ חשוף. בדיקת HTTP אמיתית הראתה 403 ל־Origin לא מורשה ו־503 בטוח בשירותים חסרי תצורה.

## תצורה חיצונית שחסרה
1. Supabase Edge secrets: `GIVEMITZ_ALLOWED_ORIGINS` עם כתובת ה־staging המדויקת של הפרונט וכתובות פיתוח מורשות בלבד; `GIVEMITZ_TURNSTILE_SECRET` (Turnstile אמיתי); `GIVEMITZ_RECOVERY_DERIVATION_SECRET` (אקראי, לפחות 32 תווים). Site key ציבורי מוגדר בפרונט.
2. `GIVEMITZ_SNAPSHOT_JOB_SECRET` (אקראי, לפחות 32 תווים), אותו ערך ב־Vault תחת `givemitz_snapshot_job_secret`, ואז הגדרת Cron מאומתת והפעלת publisher. כרגע אין Vault secret ואין Cron. לא להפעיל fallback ציבורי למסד. TTL 90 שניות, delay 120 שניות נשמרים.
3. Make + Grow sandbox בלבד: `GIVEMITZ_GROW_MAKE_MODE=sandbox`, `GIVEMITZ_MAKE_CHECKOUT_WEBHOOK`, `GIVEMITZ_MAKE_CHECKOUT_SECRET`, `GIVEMITZ_GROW_MAKE_SIGNING_SECRET`, `GIVEMITZ_MAKE_WEBHOOK_HOSTS`, `GIVEMITZ_GROW_CHECKOUT_HOSTS`. הוראות חתימה ומיפוי הזמנות ב־S40. אין לחייב כסף אמיתי. לא להכניס סודות לקוד או למסירה.
4. לאחר התצורה: בדיקות HTTP עם JWT ו־Turnstile אמיתיים, העלאת תמונה, CDN v2, שתי הרצות E2E וניקוי; בדיקת תחרות מקבילית אמיתית; תשלום sandbox מלא כולל Webhook חוזר. אין להכריז על מוכנות להשקה לפני כן.

הגדרות סודיות נדרשות דרך Supabase Dashboard ו־Make; החיבור הנוכחי לא מספק פעולה להגדרת Edge secrets. אין לשלוח סודות בצ'אט. אין שינוי לייצור.
