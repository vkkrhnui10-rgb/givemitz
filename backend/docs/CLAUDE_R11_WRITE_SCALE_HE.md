# R11 — כתיבות משתתפים בעומס
בסיס: R10 (מניפסט אומת), API קיים S50/R2. מועמד, לא פריסה. R3 private proof עדיין delta נפרד, לא כלול במסלול זה. אין שינוי ל-Studio או R10 snapshots.

## חיבור לפרונט
`integration/report-batch-client.mjs`: `createReportTransport({url,publishableKey})`, `createReportBatchClient({transport})`.
- השתמשו במופע אחד לכל session של משתתף (campaign/run/profile/token), לעולם לא משותף בין משתמשים; החליפו בעת logout, החלפת profile או recovery. אל תיצרו מופע חדש לכל דיווח. אין שמירה אוטומטית ב-localStorage/IndexedDB, אין לוג תשובות או credentials. במעבר מסך/טעינה מחדש נדרש reconciliation עם `participant-report-history` ו-outbox קיים, אם קיים. לא להמציא מזהה חדש לדיווח שכבר נשלח. אל תאבדו מזהים ותוכן קבוע של פעולות לא מוכרעות. נדרשת מדיניות פרטיות ואחסון outbox מקומי; לא חלק מהשינוי.
- קלט `submit(reports)` כולל client_request_id UUID שנוצר פעם אחת לכל פעולה מפורשת, campaign_id/run_id/profile_id/mission_id, device_token, quantity, answers. אין שדות תמונה; דיווח R3 דורש מסלול נפרד עד איחוד החוזה. אל תצרפו תמונה ל-batch JSON.
- עד 100 פעולות בקריאה, פיצול אוטומטי עד 20 ובתקציב 16,384 UTF-8 bytes כולל מעטפת. אין עיכוב מלאכותי לדיווח יחיד. אפשר לאגד פריטים ממתינים של אותו פרופיל. אין צבירה בין תלמידים. המופע מסרב לעבודה במקביל על אותו session.
- תוצאה פר-פריט: `accepted` עם submission_id (נקלט, לא אישור ניקוד), `rejected` עם code (דחייה ידועה), `retry` עם code (ייתכן שנקלט; לשמר מזהה, להציג מצב ממתין, לא להעניק נקודות). השגיאות ברמת HTTP נשארות retry/לא מוכרע ולא נמחקות אוטומטית; 4xx לא חוזר אוטומטית. 429 או RATE_LIMITED עוצר את המופע לפחות 60 שניות או Retry-After ארוך יותר. חוסר ACK, ACK זר/כפול/לא תקין, timeout ורשת לא מוכיחים דחייה. אין יותר מ-3 ניסיונות אוטומטיים כברירת מחדל. המתנה מדורגת עם jitter; עוצרים גם את החבילות הבאות כשנותרה תוצאה לא מוכרעת. retry מפורש באותם מזהים.
- transport מיועד ל-HTTPS exact campaign-api route עם publishable key חדש בלבד; לא service role. יש לאמת מול ה-origin וגרסת gateway בפועל. אם הפרונט משתמש ב-adapter קיים, מותר להעביר transport מותאם לחוזה `{status,data,retryAfterMs}` ללא logging. אין להשתמש במנגנון זה לקריאת מנהלים או הרשאות owner.

## צד השרת
בדקנו S41 `gm_submit_batch` ו-S50 `campaign-api`: כבר קיימים idempotency ברמת DB, מכסת פרופיל, shared cancellation fence, אימות credentials, per-item ACK, סמכות ניקוד ב-gm_approve. R11 לא משנה SQL/Edge. קריאה אחת ל-RPC batch במקום אחת לכל פריט. אין להחליף או להחליש מנגנונים קיימים. אינדקסים קיימים על run/profile/mission/created_at, profile/created_at ואינדקס ייחודי run/profile/request. לא נוסיף אינדקס נוסף ללא EXPLAIN ANALYZE עם נתונים מייצגים. בדיקת staging read-only אישרה קיומם. מנהלים: gm_approve_batch קיים; נדרש מבחן concurrency אמיתי עם אותו submission ושני מדריכים, הרשאות, ניקוד אחד, הפסקת קמפיין ומחיקות. אין שינוי מסלול approve ב-R11.

## קבלה מקומית לפני GO
1. PG17 disposable עם 46 מיגרציות מקור S50/R2 ומסלולי R3/Studio רק לאחר אימות בנפרד. הרץ `source/tests/s41_integrated_pg17.sql` בעסקת rollback ו-`source/tests/s50_pg17.sql` בעסקת rollback; הם לא תחליף למבחן מקביליות.
2. עם נתונים סינתטיים בלבד, 100→500→1000→3000 משתתפים נפרדים, תרחיש hot campaign ו-40 קמפיינים, כפל בקשות עם מזהה קבוע, retry אחרי commit, התנגשות תוכן, ביטול קמפיין, אישור מקביל, מכסות, שתי קבוצות. ודא נקודות פעם אחת, אין דיווח מאוחר אחרי ביטול, אין cross-tenant, 0 אובדן ACK בלתי מוסבר. הפעל בפועל במסד מבודד; לא להריץ על staging ענן ללא תיאום.
3. מדוד p50/p95/p99 כתיבה, שיעור שגיאות/timeout, lock waits/deadlocks, חיבורים, CPU/IO, זמן snapshot, עלות. בדוק quota והרשאות ב-Edge וה-R3 עם R2 פרטי כשהמשתמש יאשר. בדיקות דפדפן: רשת לא יציבה, כפתור כפול, מעבר פרופיל, שחזור היסטוריה, quota/cooldown, הימנעות מדיווח כפול.
4. Cron חסר לפי R10. יש לאמת ולהגדיר בנפרד עם Vault/מפתחות ובדיקת פרסום. אין להפעיל בסבב זה.

## ראיות
`node --test tests/*.test.mjs` — 75 בדיקות Node בפועל (18 חדשות, 57 קודמות). `node tests/r11-burst-simulation.mjs` — 40 קמפיינים, 14,000 פרופילים, שני דיווחים לפרופיל, 5% אובדן תגובה מכוון, עד 250 transports מדומים במקביל. Ledger בזיכרון בודק reuse של מזהה ו-payload בלבד; לא הוכחת מניעת ניקוד כפול ב-DB ולא בדיקת throughput אמיתית. אין קריאות ענן בסימולציה. אין בדיקות PG17/Deno, פריסה או הוכחת מהירות מכשיר אמיתי בסבב הזה.
