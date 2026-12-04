# GiveMitz — S39: הסבב הסגור האחרון לפני אינטגרציה

> **הוראה ראשית:** סבב סגור. מבצעים **רק** את מה שכתוב כאן, לפי הסדר. בלי סבבי ביקורת או הקשחה כלליים, בלי ציוני מוכנות או סטטוס מסחרי (`COMMERCIAL_NO_GO` וכד' לא נדרשים ולא נכתבים), בלי מסמכים מעבר לתוצר שבחלק D, ובלי פיצ'רים שלא כתובים כאן. פריט לא ברור, או שמתנגש בהחלטת בטיחות קיימת: **עוצרים, כותבים שאלה אחת וממשיכים לפריט הבא**. לא מאלתרים.
> **ההנחיה לגבי S38:** העבודה שכבר עשית (S38) נשארת. לא חוזרים ל-S36 ולא בונים מחדש. לכל פריט למטה קודם **בודקים מה כבר קיים בענן ובקוד S38**, ומשלימים רק את החסר.

---

## 0. הקשר והחלטות

**חוויה "חיה" בלי להעלות עלות.** המוצר הוא "צ'רידי למצוות": דף ציבורי עם יעד, תחרות והתראות. הדף לא מוקרן בזמן אמת, ולכן השהיה של כמה דקות בין דיווח לתצוגה מקובלת, ועלות התפעול חשובה יותר. **לא לקצר** את מחזור ה-snapshot (90 שניות), **לא לבטל** את השהיית הפיד (120 שניות), ולא להוסיף websockets או קריאה למסד לכל צופה. תחושת ה"חיים" נבנית בפרונט מנתונים שכבר מתפרסמים.

- פרויקט: `givemitz-staging` (`npzqmbtnmmdonupjpvlz`). מצב נוכחי בענן לפי S38: 36 מיגרציות (אחרונה `s37_public_campaign_brand`), `campaign-api` v20, `snapshot-publisher` v13. הקוד של S38 **עדיין לא נפרס** ל-staging.
- הפרונט נבנה בנפרד (Claude) מול ממשק `GiveMitzApi` אחד. Claude כותב את `liveAdapter` ומתרגם שמות שדות וסטטוסים. **לא בונים UI ולא נוגעים בקוד הפרונט.**
- היעד: מסלול מלא אחד מקצה לקצה ב-staging עם נתונים אמיתיים. מנהל יוצר קמפיין ומפעיל, משתתף מצטרף ומדווח, מנהל מאשר או דוחה, הניקוד והדירוג מתעדכנים בדף הציבורי.
- אחרי הסבב הזה אין סבב ביקורת נוסף. הבא ייבנה מרשימת באגים אמיתית מבדיקה עם הפרונט.

## מה כבר נעשה ב-S38 (לא לבנות שוב, רק לפרוס ולבדוק מקצה לקצה)

הגשה מחדש אחרי דחייה, אכיפת מכסה יומית, קודי שגיאה לכל דיווח באצווה, רשימת משתתפים עם חיפוש ועימוד, היסטוריית דיווחים אישית עם סיבת דחייה, דחייה באצווה עד 50, וחסימת גישה בין ארגונים. ב-S37 בענן כבר יש חזרתיות משימות, מידע ציבורי על משימות, עורך מיתוג ופרסום מיתוג. **בכל סעיף למטה שנוגע בהם: להשוות לממשק החדש שמפורט כאן. אם הצורה שונה, מתאימים אותה למפרט (אם הפרונט עוד לא התחבר, זה זול).**

---

## 1. כללים לכל הסבב

1. **תאימות לאחור.** פעולה קיימת לא משנה צורת תשובה. שדות חדשים רק מתווספים. שינוי שובר מחייב פעולה בשם חדש.
2. **כל הבדיקות הקיימות (382) ממשיכות לעבור.** לכל פריט כאן מוסיפים בדיקת Node, ולכל RPC חדש או משתנה גם בדיקת PG17 התנהגותית ולא בדיקת טקסט. בדיקה ש"עוברת" כי מחרוזת מופיעה בקוד לא נחשבת.
3. **הרשאות.** כל פעולת ניהול חדשה מעבירה `p_owner` ל-RPC, וה-RPC זורק `42501` אם המשתמש לא הבעלים. לכל פעולה חדשה מוסיפים בדיקה שלילית: משתמש מארגון אחר מקבל 403 ולא רואה נתונים.
4. **קוד שגיאה בכל `raise exception`.** אין `raise exception` חדש בלי `errcode` (ראו סעיף 2).
5. **פרטיות קטינים.** ברירת המחדל של כל חשיפה ציבורית חדשה היא "כבוי". שום שם או מזהה משתתף לא מגיע ל-CDN בלי הגדרה מפורשת של המנהל.
6. **פריסה.** לפני `db push` משווים להיסטוריית המיגרציות המרוחקת ומתעדים את ההשוואה. לא דורסים עבודה מקבילה ב-`campaign-api`. אין שינויים ב-production (אין עדיין production).
7. **איחוד מקור (לפני כל דבר אחר).** בהשוואת המיגרציות נמצאו 24 תואמות, 7 שונות ו-5 חסרות במקור. **שלב 0 של הסבב:** לייצא את ה-5 החסרות מהענן ולהכניס למקור, לבדוק את ה-7 השונות (לקבוע מי הנכון ולתעד בשורה אחת לכל אחת), ולהגיע לסטטוס 36/36 תואם. רק אחר כך ממשיכים. אין `db push` שדורס את הענן.

---

## 2. חלק A — תיקונים חובה (P0)

### A1. סיווג שגיאות עסקיות: 400 ולא 503

**הבעיה:** ב-S36 כל SQLSTATE לא מוכר מחזיר 503. במיגרציות יש בערך 130 `raise exception` בלי `errcode`, והם מגיעים כ-`P0001`. בדיקות כמו `Mission unavailable`, `Invalid quantity`, `Required mission field missing`, `Need two groups`, `Invalid theme`, `Invalid goal` ו-`Participant capacity full` חוזרות היום כתקלת שרת. הלקוח מציג "נסה שוב" על קלט שגוי.

**לבצע:**
1. במיגרציה חדשה, להגדיר מחדש (`create or replace`) את **הגרסה האחרונה** של כל פונקציה ציבורית, ולהוסיף `using errcode=` לכל `raise exception`:
   - קלט לא תקין: `22023`
   - מצב או מחזור חיים לא מאפשר (קמפיין לא פעיל, משימה לא זמינה, מכסה מלאה): `23514`
   - הרשאה: `42501`
   - כפילות או התנגשות גרסה: `23505` (או `40001` להתנגשות שאפשר לנסות שוב)
2. ב-`failure()` להוסיף שכבת ביטחון: `P0001` שאינו `GIVEMITZ_REPORT_RATE_LIMIT` מחזיר 400.
3. בדיקה אוטומטית שסורקת את **הגרסה האחרונה** של כל פונקציה ב-schema `public` (דרך `pg_proc` ב-PG17) ונכשלת אם יש `raise exception` בלי `errcode`.

**גמור כאשר:** כל אחת מ-10 השגיאות שלמעלה, כשמפעילים אותה דרך HTTP, מחזירה 400 או 409, לא 503. מסלול האצווה של הדיווחים ממשיך לסווג `retry` מול `rejected` כמו היום.

### A2. חוזה שגיאות אחיד

כל תשובת שגיאה מכל פעולה היא בדיוק `{ "error": "<הודעה בטוחה בעברית>", "code": "<CODE>" }`, עם `Retry-After` ב-429 וב-503.

קודים מינימליים (אפשר להוסיף, לא לשנות):

| code | HTTP | מתי |
|---|---|---|
| `UNAUTHENTICATED` | 401 | אין JWT או שפג תוקפו |
| `FORBIDDEN` | 403 | לא הבעלים, אין הרשאה לפרופיל |
| `EMAIL_NOT_VERIFIED` | 403 | הפעלה בלי אימייל מאומת |
| `INVALID_INPUT` | 400 | ולידציה כללית |
| `INVALID_SLUG` / `SLUG_TAKEN` / `SLUG_LOCKED` | 400/409 | קיימים, לא לשנות |
| `NOT_FOUND` | 404 | קמפיין, משימה או דיווח לא קיימים או לא שייכים |
| `CAMPAIGN_NOT_ACTIVE` | 409 | דיווח או הצטרפות לקמפיין שלא רץ |
| `CAMPAIGN_LOCKED` | 409 | עריכת שדה שננעל אחרי הפעלה |
| `CAPACITY_FULL` | 409 | מגבלת משתתפים |
| `DAILY_LIMIT_REACHED` | 409 | ראו A4 |
| `VERSION_CONFLICT` | 409 | `expected_version` לא תואם |
| `ALREADY_DECIDED` | 409 | אישור או דחייה של דיווח שכבר הוכרע |
| `CHALLENGE_FAILED` | 403 | Turnstile נכשל |
| `RATE_LIMITED` | 429 | קיים |
| `PAYMENT_REQUIRED` | 402 | פעולה שדורשת זכאות בתשלום |
| `UNAVAILABLE` | 503 | תקלה זמנית אמיתית בלבד |

**גמור כאשר:** בדיקה עוברת על כל 38 הפעולות ומוודאת שכל תשובה שאינה 2xx מכילה `code` מהרשימה.

### A3. שדות קמפיין ועריכה אחרי יצירה

**קודם:** לבדוק מה כבר קיים מ-`s37_public_campaign_brand` ועורך המיתוג (שדות, פעולות ו-bucket), ולהשלים רק את החסר מהרשימה. אם כבר קיימת פעולה לעריכת מיתוג, מאחדים אותה ל-`admin-update-campaign` שלמטה ומשאירים אליה alias.

**שינויי סכמה (`campaigns`):**
- `description text` עד 600 תווים, טקסט פשוט
- `cover_url text`, `logo_url text`: רק URL של Supabase Storage מה-bucket שבסעיף A7, או null. לא מקבלים URL חיצוני.
- `theme_key`: להרחיב ל-`branch, happy, luxury, night, garden, blank`. הערכים הישנים נשמרים וממופים: `midnight→night`, `mint→garden`, `sunrise→happy`.
- `org_kind`: להוסיף `family`
- `name_privacy text not null default 'hidden'` מתוך `hidden | initials | full`
- `campaign_groups.color text not null default 'spark'` מתוך `spark | sky | coral | sun`
- `version integer not null default 1` ל-optimistic concurrency

**`create-campaign`:** מקבל גם את השדות החדשים (אופציונליים, עם אותה ולידציה). בנוסף, האשף בפרונט שולח בעת יצירה את השדות הבאים. לאשר לכל אחד **קיים / נוסף עכשיו** בתוצר:
- `org_kind`: `youth, school, nonprofit, community, family, other`
- `competition`: `none | personal | group | both`
- `duration_hours`: 24, 48 או 72 (חינם: מקסימום 72)
- `goal` אופציונלי: `{label, target}`
- `groups`: רשימה עם `name` ו-`color` (כשיש תחרות קבוצתית, מינימום 2)
- `tasks`: רשימה עם `kind, title, description, points, repeat, daily_limit, approval, special`
- `start_mode` (`now` או תאריך)
אם משהו מזה נשמר היום בשם אחר, לא משנים: מתעדים את המיפוי בהנדאוף ו-Claude יתרגם.

**פעולה חדשה `admin-update-campaign`:**
```json
{"action":"admin-update-campaign","campaign_id":"<uuid>","expected_version":3,
 "patch":{"name":"...","description":"...","cover_url":"...","logo_url":"...","theme_key":"happy",
          "name_privacy":"initials","goal_unit":"...","goal_amount":500,
          "groups":[{"id":"<uuid>","name":"...","color":"sky"},{"name":"קבוצה חדשה","color":"sun"}]}}
```
תשובה `200`: `{"campaign":{...כל השדות כמו get-admin-campaign...,"version":4}}`

כללים:
- **מותר תמיד** (גם בקמפיין פעיל): `name`, `description`, `cover_url`, `logo_url`, `theme_key`, `name_privacy`, שם וצבע של קבוצה קיימת.
- **רק ב-DRAFT**: `goal_*`, `strategy`, הוספה או מחיקה של קבוצות, `duration_days`, `start_mode`. ניסיון אחרי הפעלה מחזיר `CAMPAIGN_LOCKED`.
- שדה לא מוכר ב-patch מחזיר `INVALID_INPUT`. גרסה לא תואמת מחזירה `VERSION_CONFLICT`.
- כל עדכון רושם `audit_events` ומסמן את ה-snapshot לפרסום מחדש.

**`get-admin-campaign` ו-`list-my-campaigns`:** מחזירים גם את השדות החדשים, `version`, צבעי קבוצות ואת אובייקט הזכאות הנוכחי (`plan_code`, `participant_limit`, `starts_at`, `ends_at`, `run_id`, `run_status`).

### A4. משימות: שדות וחזרתיות אטומית

**ב-S38 כבר נעשו:** אכיפת מכסה יומית, הגשה מחדש אחרי דחייה (דיווח שנדחה לא צורך מכסה), וקודי שגיאה לכל דיווח באצווה. לוודא מול הרשימה הבאה, להשלים שדות סכמה חסרים בלבד, ולהוסיף בדיקת PG17 מקבילה (שתי טרנזקציות) אם עדיין אין.

**שינויי סכמה (`missions`):**
- `description text` עד 400 תווים
- `task_kind text` מתוך `tehillim, torah, good-deed, volunteer, quiz, group, event, custom` (ברירת מחדל `custom`)
- `repeat_mode text not null default 'unlimited'` מתוך `once | daily | unlimited`
- `daily_limit smallint` בין 1 ל-50, או null. רלוונטי רק ל-`daily`.
- `scheduled_from timestamptz` או null: המשימה לא זמינה לדיווח לפני הזמן הזה.
- `is_special boolean not null default false`

**אכיפה ב-`gm_submit` ו-`gm_submit_batch` (חובה, אטומית):**
- `once`: דיווח שני של אותו פרופיל לאותה משימה (שאינו נדחה) מחזיר `DAILY_LIMIT_REACHED`.
- `daily`: ספירה לפי **יום מקומי ב-`campaigns.timezone`** של דיווחים שאינם נדחים. מעל `daily_limit` (או מעל 1 אם null) מחזיר `DAILY_LIMIT_REACHED`.
- `scheduled_from` בעתיד מחזיר `CAMPAIGN_NOT_ACTIVE`.
- הספירה והכתיבה באותה טרנזקציה, עם נעילה על `(profile, mission)` למניעת מרוץ. בדיקת PG17 עם שתי טרנזקציות מקבילות חובה.
- במסלול האצווה, דחייה כזו היא `rejected` עם `code`, לא `retry`.

**`admin-save-draft-mission`:**
- ה-`spec` מקבל את חמשת השדות החדשים.
- **בקמפיין פעיל מותר:** הוספת משימה חדשה (כולל `is_special` ו-`scheduled_from`), ושינוי של `title`, `description` ו-`is_active` במשימה קיימת. **אסור** לשנות `points_per_step`, `step_size`, `field_schema`, `repeat_mode` או `daily_limit` במשימה שכבר יש לה דיווחים. ניסיון כזה מחזיר `CAMPAIGN_LOCKED`.
- `AUTO_TRUSTED` נשאר מחוץ לתחום (ראו חלק E).

**`admin-mission-catalog` וה-snapshot:** מחזירים את השדות החדשים.

### A5. משתתפים: רשימה, היסטוריה ושיוך

**ב-S38 כבר נעשו** `admin-list-participants` ו-`participant-report-history`. לוודא שהצורה תואמת למפרט (שדות, `reason` רק לבעל הפרופיל, `client_request_id`). **מה שנשאר: `admin-assign-group` עם שמירת ניקוד היסטורי.**

**פעולה חדשה `admin-list-participants`:**
```json
{"action":"admin-list-participants","campaign_id":"<uuid>","cursor":null,"limit":50,"group_id":null,"q":"דנ"}
```
תשובה: `{"participants":[{"profile_id","alias","group_id","approved_points","approved_reports","pending_reports","last_report_at","created_at"}],"next_cursor":"..."}`. מגבלה עד 100. חיפוש prefix על `alias`. הנתונים מה-ledgers, לא חישוב בדפדפן.

**פעולה חדשה `participant-report-history`** (מאומתת ב-`device_token` כמו `participant-progress`):
```json
{"action":"participant-report-history","campaign_id":"<uuid>","profile_id":"<uuid>","device_token":"...","cursor":null,"limit":30}
```
תשובה: `{"reports":[{"submission_id","client_request_id","mission_id","mission_title","quantity","status":"PENDING|APPROVED|REJECTED","points","reason","created_at","decided_at"}],"next_cursor":"..."}`. `reason` מוחזר רק לבעל הפרופיל עצמו. `client_request_id` מאפשר ללקוח לחבר דיווח מקומי לתשובת השרת.

**פעולה חדשה `admin-assign-group`:**
```json
{"action":"admin-assign-group","campaign_id":"<uuid>","profile_id":"<uuid>","group_id":"<uuid|null>"}
```
- **מדיניות ניקוד (מחייבת):** נקודות שכבר אושרו נשארות בקבוצה שבה היה המשתתף בזמן האישור. לכן צריך להוסיף `group_id` ל-`score_ledger` ו-`impact_ledger` שנרשם ב-`gm_approve`, ולעדכן את כל אגרגציות הקבוצות (snapshot, analytics, overview) לקרוא ממנו ולא מ-`participant_profiles.group_id`.
- מיגרציה זו ממלאת `group_id` היסטורי מהשיוך הנוכחי (backfill).
- בדיקת PG17 חובה: משתתף עם 30 נקודות בקבוצה א' עובר לב'. א' נשארת עם 30, וב' מקבלת רק אישורים מכאן והלאה.

### A6. אישור ודחייה באצווה

**`reject-submissions-batch` נעשה ב-S38.** לוודא צורה לפי המפרט ולהשלים רק `admin-submission-queue` ו-deprecation.

**פעולה חדשה `reject-submissions-batch`:**
```json
{"action":"reject-submissions-batch","submission_ids":["<uuid>",...],"reason":"..."}
```
עד 50 פריטים. תשובה: `{"results":[{"submission_id","result":"REJECTED|ALREADY_REJECTED|NOT_PENDING|FORBIDDEN"}]}`, באותה תבנית כמו `approve-submissions-batch`.

**`admin-submission-queue`:** לוודא שהוא מחזיר לכל פריט `submission_id`, `profile_id`, `alias`, `group_id`, `mission_id`, `mission_title`, `quantity`, `answers`, `status`, `points` (הפוטנציאליים), `reason` ו-`created_at`, ושהוא תומך בסינון `status` של `PENDING`, `APPROVED`, `REJECTED` ו-`ALL`.

**`admin-pending-submissions` הישן:** מסמנים כ-deprecated (header `Deprecation: true`) ורושמים שימוש. לא מוחקים עדיין.

### A7. העלאת תמונות (שער ולוגו)

לבדוק קודם מה כבר קיים בעורך המיתוג של S37. מה שחסר ממה שמתחת, משלימים.

- Bucket ציבורי לקריאה `givemitz-campaign-media`. כתיבה רק דרך פעולה חתומה.
- **פעולה חדשה `admin-media-upload-url`:** `{campaign_id, kind:"cover"|"logo", content_type, bytes}` מחזירה signed upload URL לנתיב `campaigns/<campaign_id>/<kind>-<uuid>.<ext>`.
- סוגים מותרים: `image/webp`, `image/jpeg`, `image/png`. מגבלה: 2MB לשער, 512KB ללוגו. בלי SVG.
- `admin-update-campaign` מקבל רק URL שמתחיל בנתיב של אותו קמפיין ב-bucket הזה.

### A8. Snapshot ציבורי שמספיק לדף אמיתי

ה-snapshot הנוכחי לא מכיל שמות, תיאור, עיצוב או דירוג אישי. דף ציבורי אי אפשר לבנות ממנו. בלי לשבור את `version:1`, מוסיפים `version:2` עם השדות הבאים (ה-publisher כותב את שתיהן בתקופת מעבר, או ש-v2 מחליף אחרי בדיקה):

- `campaign`: `name`, `description`, `org_kind`, `theme_key`, `cover_url`, `logo_url`, `status`, `starts_at`, `end_at`, `goal`, `goal_unit`, `name_privacy`
- `groups`: `id`, `name`, `color`, `points`, `participants`
- `story`: כללים, הודעות ופרסים, לפי המודולים הפעילים (כבר קיים ב-S29; לוודא שנכלל)
- `missions`: כולל `description`, `task_kind`, `repeat_mode`, `daily_limit`, `is_special` ו-`scheduled_from`
- `feed`: עד 12 פריטים, עם `mission`, `points`, `group_id`, `minute`, ו-**`name` לפי `name_privacy`** (`hidden` = בלי שדה name, `initials` = אות ראשונה ונקודה, `full` = alias). ההשהיה של 120 שניות נשארת.
- `people`: עד 20 המובילים, **רק אם** `name_privacy` אינו `hidden` **וגם** המודול `individual_leaderboard` פעיל. השדות: `name` לפי הפרטיות, `group_id`, `points`. בלי `profile_id`.
- **מובילים לכל קבוצה (לדף קבוצה):** הפרונט בונה דף נפרד לכל קבוצה (`#/c/<slug>/g/<group_id>`) שקורא מאותו snapshot. כדי שקבוצה קטנה תופיע גם אם אין אף אחד מחבריה בעשרים הראשונים, `people` צריך להיבנות כך: **עד 8 מובילים לכל קבוצה** (ולא 20 כלליים), ממוינים לפי נקודות, עם `group_id` בכל שורה. אותם כללי פרטיות. גודל הקובץ נשאר קטן (קמפיין עד 40 קבוצות: מוגבל ל-8 × מספר הקבוצות, ובקמפיין גדול מ-10 קבוצות עד 5 לקבוצה).
- `groups[].participants`: מספר המשתתפים בכל קבוצה (כבר מופיע ברשימה למעלה), כדי להציג בדף הקבוצה "12 חברים".
- `modules`: המצב האפקטיבי של כל 21 המודולים

**גמור כאשר:** בדיקה מוודאת שעם `name_privacy='hidden'` אין אף alias בקובץ ה-JSON כולו (חיפוש מחרוזת על כל ה-aliases של הקמפיין).

### A9. נעילת מודולים לא מאושרים

`admin-set-modules` כרגע מאפשר לשמור `random_raffle:true` גם כש-`GIVEMITZ_ENABLE_RAFFLE_DRAWS` כבוי. לתקן כך ש-`random_raffle`, `raffle_tickets` ושאר מודולי ההגרלה לא יכולים להיות `true` (לא ב-DB, לא ב-API ולא ב-snapshot) כל עוד הדגל כבוי. `admin-get-modules` מחזיר לכל מודול גם `locked:true|false` ו-`lock_reason`.

---

## 3. חלק B — פריסה והגדרות ב-staging

1. **מיגרציות ופריסה:** אחרי שלב 0 (איחוד ל-36/36), מחילים את מיגרציות S38 ואת שאר הסבב ב-staging ופורסים את `campaign-api` ו-`snapshot-publisher`. לתעד גרסאות `campaign-api` ו-`snapshot-publisher` אחרי הפריסה.
2. **Origins (`GIVEMITZ_ALLOWED_ORIGINS`):** `http://localhost:5173`, `http://localhost:4173` ודומיין ה-staging של הפרונט: **[למלא: הדומיין שהלל יספק]**.
3. **Turnstile:** widget אמיתי ב-Cloudflare עם hostnames: `localhost` ודומיין ה-staging. ה-secret ב-Edge, וה-site key מוחזר בתוצר (הוא ציבורי). לא משתמשים במפתח always-pass ב-staging המשותף.
4. **CDN:** Secret זהה ב-Edge וב-Vault, הפעלת Cron של `snapshot-publisher`, ובדיקה ש-snapshot של קמפיין הבדיקה פורסם ונגיש בנתיב הציבורי. לבדוק גם purge אחרי עדכון.
5. **Auth:** אימייל וסיסמה פעילים עם אימות אימייל. **Google OAuth:** להגדיר provider ו-redirect URLs לאותם origins. אם אי אפשר להגדיר, לכתוב את זה במפורש. הפרונט יסתיר את הכפתור.
6. **נתוני בדיקה:** סקריפט seed אחד שאפשר להריץ שוב ולמחוק. הוא יוצר: בעלים מאומת, קמפיין `test-givemitz` פעיל (free) עם 3 קבוצות ו-4 משימות (אחת `once`, אחת `daily` עם limit 2, אחת `unlimited`, אחת `is_special` עם `scheduled_from` מחר), 12 משתתפים ו-40 דיווחים מעורבים (מאושרים, ממתינים, נדחים). סקריפט מחיקה תואם.

---

## 4. חלק C — בדיקות קבלה מקצה לקצה (HTTP אמיתי מול staging)

סקריפט Node אחד (`tools/s39_e2e_staging.mjs`) שמריץ את ארבעת המסלולים מול ה-Edge האמיתי, עם Origin, JWT ו-Turnstile אמיתיים (Turnstile דרך token שנוצר ידנית או מצב בדיקה של ה-widget עצמו), ומדפיס PASS/FAIL לכל שלב:

1. **מנהל:** הרשמה → `create-campaign` → `admin-set-slug` → `admin-save-draft-mission` ×3 → `admin-update-campaign` → `activate-free` → `get-admin-campaign` מחזיר `run_status` פעיל.
2. **משתתף:** `enroll-participant` → שמירת `recovery_key` → `submit-report-batch` ×3 (כולל אחד שחורג מ-daily limit וחוזר `rejected` עם `DAILY_LIMIT_REACHED`) → `participant-report-history` מציג 2 PENDING ואחד שלא נשמר → `recover-profile` עם המפתח מחזיר את אותו פרופיל.
3. **אישור:** `admin-submission-queue` → `approve-submissions-batch` לאחד → `reject-submissions-batch` לשני עם סיבה → `participant-progress` ו-`participant-report-history` משקפים זאת, כולל הסיבה.
4. **ציבורי:** בתוך 3 דקות ה-snapshot ב-CDN מראה את הנקודות המאושרות, הקבוצות והפיד לפי `name_privacy`. שינוי ל-`hidden` מסיר את השמות בפרסום הבא.

**בדיקות שליליות באותו סקריפט:** משתמש שני (ארגון אחר) מקבל 403 על כל פעולת ניהול מול הקמפיין של הראשון. `device_token` של משתתף א' לא קורא היסטוריה של ב'. Origin לא מורשה מקבל 403.

**גמור כאשר:** הסקריפט עובר פעמיים ברצף על staging נקי (seed → e2e → delete → seed → e2e).

---

## 5. חלק D — התוצר (ורק הוא)

קובץ אחד: `docs/S39_FRONTEND_HANDOFF_HE.md`, עם:

1. טבלה של כל פעולה **חדשה או שהשתנתה**: שם, בקשה לדוגמה, תשובה לדוגמה ושגיאות אפשריות עם `code`.
2. מבנה מלא של snapshot v2 עם דוגמת JSON אמיתית מ-staging.
3. ערכים שהפרונט צריך: Supabase URL, publishable key, Turnstile site key, נתיב ה-CDN, ה-origins שהוגדרו ומצב Google OAuth.
4. גרסאות שנפרסו (`campaign-api`, `snapshot-publisher`, מיגרציה אחרונה) ופלט ריצת `s39_e2e_staging.mjs`.
5. רשימה קצרה של מה **לא** בוצע מתוך המסמך הזה ולמה. בלי סיכומים כלליים, בלי ציוני מוכנות ובלי המלצות לסבבים הבאים.

---

## 6. מחוץ לתחום (לא לגעת)

סליקה ו-webhooks, ביצוע הגרלות, הרשאות צוות (RBAC), מנוע `AUTO_TRUSTED`, חידונים, גלגל, "היכל התהילה" ומודולי מוצר חדשים, אנליטיקה נוספת מעבר למה שקיים, production, דומיין מותאם, מסמכי ביקורת, ציוני מוכנות.

---

## 7. מה נשאר אחרי הסבב הזה (לידיעה, לא לביצוע עכשיו)

לפי הסדר. כל שלב נפתח רק אחרי שהקודם עבר E2E.

**שלב 1 — אינטגרציה ותיקונים (Claude + GPT)**
- Claude מחבר את `liveAdapter` מול S39, ומריצים קמפיין בדיקה אמיתי בדפדפן ובמובייל.
- רשימת באגים אחת חוזרת לבקנד. סבב תיקון ממוקד רק עליה.

**שלב 2 — תשלום**
- בחירת ספק סליקה עם עמוד תשלום מתארח וחשבוניות בעברית (לבדוק התאמה של Grow/משולם, שכבר בשימוש אצל הלל).
- `create-checkout` מחזיר URL מתארח. webhook עם אימות חתימה, idempotency ו-`payment_orders` → `VERIFIED` → `activate-paid`. ביטול, החזר ושדרוג (₪100 מ-regular ל-extended).
- בדיקות: תשלום כפול, webhook שהגיע פעמיים, webhook לפני חזרת הדפדפן, כישלון.

**שלב 3 — פרודקשן**
- פרויקט Supabase נפרד ל-production (לא staging), עם PITR או גיבויים, ניטור שגיאות וזמני תגובה, התראות על כשלי publisher.
- דומיין, Origins ו-Turnstile ל-production. מגבלות קצב ומכסות סופיות.
- בדיקת עומס: 5,000 צופים בדף ציבורי (מה-CDN) ו-500 משתתפים מדווחים בו זמנית.

**שלב 4 — משפטי ופרטיות**
- מדיניות פרטיות ותנאי שימוש. הסכמת הורים או אחראי לקטינים לפי הצורך. מחיקת נתוני משתתף לבקשה. מדיניות שמירת נתונים ומחיקה אוטומטית אחרי סיום קמפיין.

**שלב 5 — מוצר (לפי ביקוש של לקוחות אמיתיים)**
- **שעת כפל** (החלטה: נבנית כשמחברים את הבקנד, לא ב-S37): חלון זמן לכל קמפיין (`starts_at`, `ends_at`, `multiplier` בין 2 ל-5, אופציונלית רשימת משימות), שמנוהל על ידי המנהל. המכפיל מחושב ב-`gm_approve` לפי **זמן הדיווח** ולא זמן האישור, כדי שאישור מאוחר לא יבטל את הבונוס. החלון מתפרסם ב-snapshot, והפרונט מציג "שעת כפל! נשארו 23 דקות" בלי קריאות נוספות. מגבלה: לא יותר מחלון פעיל אחד בו זמנית.
- **יעד משנה לכל קבוצה** והודעה קצרה מראש הקבוצה שמוצגת בדף הקבוצה.
- `AUTO_TRUSTED` (אישור אוטומטי) עם הגבלות, הרשאות צוות (מנהל משנה ומאשר), אימיילים (אישור הרשמה, סיכום יומי למנהל, סיום קמפיין), שכפול קמפיין, ייצוא CSV, הגרלות אחרי אישור משפטי, היכל תהילה, חידונים.
- הסרת `admin-pending-submissions` אחרי שאין בו שימוש.
