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

### Make: שני תרחישים נפרדים

1. **Checkout bridge**: Custom Webhook מוגן באימות Bearer מול הסוד המשותף; דוחה requests שאינם sandbox. Edge שולח order_id, amount_agorot, currency=ILS, plan_code, environment=sandbox, buyer_name, buyer_phone. משתמשים במודול Grow Create Payment Link לחשבון Sandbox. ממירים אגורות לשקלים בדיוק פעם אחת. שומרים ב־Make Data Store מיפוי order_id → link_id + checkout_url + expected amount, מפעילים עיבוד סדרתי ומוודאים dedup לפי order_id לפני יצירת קישור. אם כבר יש קישור, מחזירים אותו. אם timeout אחרי שליחה ל־Grow, לא יוצרים מחדש לפני בירור הקישור הקיים. תשובת ה־Webhook ל־Edge: `{"order_id":"<UUID>","link_id":"<Grow ID>","checkout_url":"https://<approved-host>/..."}`. אין לשמור נתוני כרטיס או להכניס סודות ללוג. להקטין שמירת נתוני הקונה ב־Make ולהגביל גישה.
2. **Payment receipt**: Grow callback נכנס ל־Make. הוא טריגר בלבד, לא הוכחת תשלום. מזהים את ההזמנה באמצעות מזהה קישור שנשמר ב־Data Store, ומבררים אצל Grow את העסקה/הקישור בעזרת חיבור החשבון. יש לוודא סטטוס תשלום סופי, חשבון merchant, סביבת sandbox, מזהה עסקה וקישור, סכום ומטבע; אין להעתיק ערכים לא מאומתים מה־callback. פעולת האישור אצל Grow, אם נדרשת לפי סוג הקישור, צריכה להיבדק מול תיעוד החשבון. לאחר בירור שולחים ל־Edge את הגוף המנורמל:

```json
{"action":"verified-payment","environment":"sandbox","status":"PAID","order_id":"<UUID>","link_id":"<Grow ID>","transaction_id":"<Grow transaction>","amount_agorot":24900,"currency":"ILS"}
```

חתימה: `x-givemitz-timestamp` = Unix seconds בן 10 ספרות; `x-givemitz-signature` = HMAC-SHA256 hex lowercase על `timestamp + "." + raw_json`, עם GIVEMITZ_GROW_MAKE_SIGNING_SECRET. Make חייב לחתום על *אותם בתים בדיוק* שנשלחים ב־POST. אין Origin. Replay בתוך 300 שניות אינו מעניק זכאות נוספת; retry מאוחר עם timestamp חדש לאחר אימות מחודש. HTTP 200 עם activated=true הוא סיום; 503 נשמר ל־retry; 409 מועבר לבירור ידני. אין מסלול החזר כספי אוטומטי במועמד.

ה־Make bridge הוא גבול אמון: אם Make חותם בלי לברר ב־Grow, האבטחה אינה מספקת. בדיקת חיבור אמיתי כוללת אימות זה.

### הגדרות סודות ופריסה

ב־Supabase staging בלבד: GIVEMITZ_GROW_MAKE_MODE=sandbox, GIVEMITZ_ALLOWED_ORIGINS, GIVEMITZ_MAKE_CHECKOUT_WEBHOOK, GIVEMITZ_MAKE_CHECKOUT_SECRET, GIVEMITZ_GROW_MAKE_SIGNING_SECRET, GIVEMITZ_MAKE_WEBHOOK_HOSTS, GIVEMITZ_GROW_CHECKOUT_HOSTS. סודות נפרדים באורך 32 תווים לפחות, לא בצ'אט/פרונט/ZIP. SUPABASE_URL ו־SUPABASE_SERVICE_ROLE_KEY זמינים לפונקציה בלבד. `verify_jwt=false` עבור הפונקציה, עם בדיקת JWT עצמאית לבעלים ו־HMAC ל־callback. לא להפעיל live.

## סדר מיגרציות מועמד בלבד (לא db push אוטומטי)

s38_private_operations → s38_recurrence_batch → s39_a1_business_errors → s39_a3_campaign_editor → s39_a4_missions → s39_a4_wizard → s39_a5_group_history → s39_a6_queue → s39_a7_media → s39_a8_snapshot_v2 → s39_a9_module_lock → s40_grow_make_billing. יש להריץ רצף מלא על clone/PG17 מבודד, כולל בדיקות A6/A8/A9 ו־wizard, concurrency בשתי טרנזקציות ו־billing request aliases. אין לשנות את 36 המיגרציות שכבר נפרסו. לפני פריסה להשוות שוב cloud ledger וגרסאות Edge כדי לא לדרוס עבודה מקבילה.

## שער אינטגרציה פתוח

1. הרצה משולבת של המיגרציות ובדיקות PG שנותרו; אימות syntax/typecheck בסביבת Deno.
2. הגדרת Origin של פרונט staging, Turnstile אמיתי, חשבונות בדיקה מאומתים, Cron/Vault והפעלת snapshot publisher. בדיקות HTTP + העלאת תמונה + CDN v2/purge; seed/delete והרצה כפולה. לא לשנות TTL 90s או delay 120s; מכסת free 10 נשארת.
3. הקמת שני תרחישי Make וחיבור חשבון Grow Sandbox עם אימות merchant. בדיקת הזמנה וקישור אמיתיים, קבלה מאומתת, callback כפול, סכום שגוי ושדרוג. אין חיבור או חיוב אמיתי שבוצעו בסבב.
4. רק אחרי התוצאות הללו ניתן להכריז שהבקאנד מוכן לחיבור מלא. אין PASS מסחרי או פרודקשן.

## שחזור בדיקות

Node 22: `cd source && node --experimental-strip-types --test tests/*.test.mjs` ; `cd regression-fixtures && node --experimental-strip-types --test tests/*.test.mjs`. fixtures אינם פרונט לפריסה. evidence כולל גם תוצאות S39 ההיסטוריות והדיפ שמסביר אילו בדיקות שונו. `SHA256SUMS.txt` מתייחס לתוכן source בלבד.
