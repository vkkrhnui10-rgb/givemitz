# GiveMitz — S40 candidate | מסירת בקאנד וחיבור Grow/Make

## מה מחייב
זהו מועמד מקור לאינטגרציה, לא גרסה פרוסה. יש להשתמש בקובצי `source` שבחבילה, לא בקוד תחת `regression-fixtures` (הוא נועד להרצת בדיקות ישנות בלבד). המפרט המלא וחוזי A1–A9 נשארים ב־S39_FRONTEND_HANDOFF_HE.md; סעיף הסטטוס ההיסטורי שלו מוחלף בעדכון הזה. אין לשנות פרונט במסגרת העבודה הזאת.

- היסטוריית ענן: 36/36 קבצים תואמים SHA256 ל־readback. ה־Edge בענן עדיין campaign-api v20 ו־snapshot-publisher v13. אין פריסה של S38–S40.
- הרצת רגרסיה S39 מקורית: 342/382. לאחר התאמת בדיקות החוזה ו־fixtures: 382/382, ללא skip; הדיפ המלא כלול. אין להציג זאת כ־382 בדיקות S36 בלתי משתנות על S40.
- בדיקות Edge חדשות: 31/31 (19 בדיקות קודמות ו־12 בדיקות סליקה). מוקבות; לא HTTP מול Grow או Supabase חי.
- PG17: בדיקות ממוקדות בטרנזקציות rollback עבור עורך קמפיין, משימות פעילות, קבוצות וזכאות תשלום. ראו evidence/s40_pg17_results.txt. שינוי מיפוי request aliases האחרון עדיין דורש הרצת PG17.
- מדיה: cover ב־givemitz-campaign-media (2MB), logo ב־givemitz-campaign-logos (512KB). signed URL נבדק עם בעלות, נתיב ומטאדאטה; לא בוצעה העלאה אמיתית.

## חיבור סליקה — Grow דרך Make

ה־Edge החדש `grow-make-billing` עובד ב־sandbox בלבד. אין נתיב production, אין חיוב בפועל. מחירים בצד השרת: regular 249 ₪, extended 349 ₪, שדרוג regular ל־extended 100 ₪ בתנאי זכאות. אין שינוי תוקף בשדרוג. קיבולות 80/350. לא שומרים נתוני כרטיס. יש להגדיר חשבון Grow Sandbox ותרחישי Make אמיתיים לפני בדיקת קבלה.

### פרונט ל־Edge (לא ישירות ל־Make)

POST `/functions/v1/grow-make-billing` עם JWT של בעלים מאומת, Origin מורשה, application/json:

```json
{"action":"create-checkout","campaign_id":"<UUID>","request_id":"<UUID>","plan_code":"regular","upgrade":false,"buyer_name":"שם מלא","buyer_phone":"0500000000"}
```

התגובה: `order_id`, `state`, `amount_agorot`, `checkout_url` (כל עוד PENDING וקישור קיים). סכום אינו נלקח מהלקוח. יש לשמר request_id בניסיון חוזר, ולפתוח רק את הקישור שחזר מהשרת. אם state VERIFIED, לא לפתוח שוב סליקה. לחיווי לאחר חזרה מדף התשלום:

```json
{"action":"payment-status","order_id":"<UUID>"}
```

תשובה `order` עם state, activated, amount_agorot, plan_code, checkout_url (אם עדיין PENDING). אין להסתמך על redirect כראיה לתשלום. הודעת הצלחה רק אחרי `activated:true`. טיפול ב־401/403/409/503 לפי החוזה, retry לפי ההנחיה בלי יצירת request_id חדש.

### Make: תרחיש אחד, שלוש פעולות

(עודכן 28.12.2026. מחליף את התכנון הקודם של שני תרחישים וחתימת HMAC.)

Webhook אחד, מוגן במפתח API של Make (הכותרת `x-make-apikey`, אותו ערך כמו `GIVEMITZ_MAKE_CHECKOUT_SECRET`). רק ה־Edge קורא לו. כל בקשה כוללת `environment:"sandbox"` ו־`action`:

1. **create**: `order_id`, `amount_agorot`, `price` (שקלים, מחושב ב־Edge), `currency`, `plan_code`, `title`, `buyer_name`, `buyer_phone`, `success_url`, `notify_url`. התרחיש יוצר קישור ב־Grow (כרטיס אשראי בלבד, תשלום אחד, `cField1` = מספר ההזמנה) ועונה `{"order_id":"<UUID>","link_id":"<id>_<token>","checkout_url":"https://<host>/..."}`.
2. **check**: `order_id`, `process_id`, `process_token`. התרחיש שואל את Grow על הקישור ועונה `{"order_id":"<UUID>","info":{...}}`, כש־`info` הוא ה־`data` של Grow כמו שהוא. ה־Edge הוא שמחליט: הקישור של ההזמנה, `cField1` של ההזמנה, `statusCode` "2", והסכום בדיוק. סכום אחר או תשלום נוסף נרשמים כחריגה.
3. **approve**: `order_id`, `transaction_id`, `transaction_token`. אישור קבלה ל־Grow, כדי שיפסיק לשלוח את העדכון שוב. כישלון כאן לא משנה את התשלום.

כל פעולה אחרת: 400. שגיאה של Grow: 502, בלי פרטים. אין Data Store ואין החלטות בתרחיש.

**העדכון של Grow** מגיע ישירות ל־`/functions/v1/grow-make-billing/notify`. הוא לא חתום, ולכן הוא סימן לבדוק ולא הוכחה: לא קוראים ממנו סכום או סטטוס. הזמנה או קישור לא מוכרים מקבלים 200 שקט בלי פנייה ל־Make. בדיקה שנכשלה מחזירה 503, ו־Grow מנסה שוב.

**"לבדוק שוב"** בדף החזרה שולח `{"action":"payment-check","order_id":"<UUID>"}`. אותה בדיקה מול Grow, לכל היותר פעם ב־20 שניות להזמנה.

הדלת הישנה `verified-payment` (גוף חתום ב־HMAC) נשארה בקוד, וסגורה כל עוד `GIVEMITZ_GROW_MAKE_SIGNING_SECRET` לא מוגדר. לא להגדיר אותו.

### הגדרות סודות ופריסה

ב־Supabase staging בלבד: GIVEMITZ_GROW_MAKE_MODE=sandbox, GIVEMITZ_ALLOWED_ORIGINS, GIVEMITZ_MAKE_CHECKOUT_WEBHOOK, GIVEMITZ_MAKE_CHECKOUT_SECRET (32 תווים לפחות). רשות: GIVEMITZ_MAKE_WEBHOOK_HOSTS, GIVEMITZ_GROW_CHECKOUT_HOSTS, לא בצ'אט/פרונט/ZIP. SUPABASE_URL ו־SUPABASE_SERVICE_ROLE_KEY זמינים לפונקציה בלבד. `verify_jwt=false` עבור הפונקציה, עם בדיקת JWT עצמאית לבעלים, ואימות מול Grow לכל עדכון. לא להפעיל live.

## סדר מיגרציות מועמד בלבד (לא db push אוטומטי)

s38_private_operations → s38_recurrence_batch → s39_a1_business_errors → s39_a3_campaign_editor → s39_a4_missions → s39_a4_wizard → s39_a5_group_history → s39_a6_queue → s39_a7_media → s39_a8_snapshot_v2 → s39_a9_module_lock → s40_grow_make_billing. יש להריץ רצף מלא על clone/PG17 מבודד, כולל בדיקות A6/A8/A9 ו־wizard, concurrency בשתי טרנזקציות ו־billing request aliases. אין לשנות את 36 המיגרציות שכבר נפרסו. לפני פריסה להשוות שוב cloud ledger וגרסאות Edge כדי לא לדרוס עבודה מקבילה.

## שער אינטגרציה פתוח

1. הרצה משולבת של המיגרציות ובדיקות PG שנותרו; אימות syntax/typecheck בסביבת Deno.
2. הגדרת Origin של פרונט staging, Turnstile אמיתי, חשבונות בדיקה מאומתים, Cron/Vault והפעלת snapshot publisher. בדיקות HTTP + העלאת תמונה + CDN v2/purge; seed/delete והרצה כפולה. לא לשנות TTL 90s או delay 120s; מכסת free 10 נשארת.
3. הקמת תרחיש Make וחיבור חשבון Grow Sandbox עם אימות merchant. בדיקת הזמנה וקישור אמיתיים, קבלה מאומתת, callback כפול, סכום שגוי ושדרוג. אין חיבור או חיוב אמיתי שבוצעו בסבב.
4. רק אחרי התוצאות הללו ניתן להכריז שהבקאנד מוכן לחיבור מלא. אין PASS מסחרי או פרודקשן.

## שחזור בדיקות

Node 22: `cd source && node --experimental-strip-types --test tests/*.test.mjs` ; `cd regression-fixtures && node --experimental-strip-types --test tests/*.test.mjs`. fixtures אינם פרונט לפריסה. evidence כולל גם תוצאות S39 ההיסטוריות והדיפ שמסביר אילו בדיקות שונו. `SHA256SUMS.txt` מתייחס לתוכן source בלבד.
