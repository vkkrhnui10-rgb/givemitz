# GiveMitz — S39 | חוזה אינטגרציה ותוצאות בפועל

23.11.2026. הפרויקט: `givemitz-staging`, מזהה `npzqmbtnmmdonupjpvlz`.

**הבדל חשוב:** להלן חוזה המועמד S39, לא חוזה Edge שכבר נפרס. בענן נשאר S37; אין לחבר את המתאם כאילו הפעולות החדשות זמינות. כל דוגמאות ה-JSON במסמך הן דוגמאות חוזה סינתטיות, לא תגובות staging. לא נוצר snapshot v2 אמיתי.

קוד המקור של הסבב: [GiveMitz_S39_BACKEND_CANDIDATE.zip](sandbox:/mnt/data/GiveMitz_S39_BACKEND_CANDIDATE.zip). זהו overlay בקאנד בלבד; מקור הפרונט לא שונה. תיקיית `supabase/migrations` מכילה אך ורק את 36 המיגרציות מהענן; `supabase/candidate_migrations` מכילה 11 קובצי מועמד S38/S39 שטרם הותקנו. אין להריץ db push על המועמדים ללא בדיקות והקצאת גרסאות.

## 1. פעולות וחוזים

כל הבקשות נשלחות ב-POST אל `/functions/v1/campaign-api` עם `action` בתוך JSON. בטבלה הבאה `c`, `p`, `m`, `g`, `s`, `r` מסמנים UUID תקינים של קמפיין, משתתף, משימה, קבוצה, דיווח ו-run; `t` הוא device token שהשרת מחזיר. פעולת admin דורשת Bearer של משתמש מאומת; `p_owner` לא נשלח מהלקוח. אין להשתמש ב-service role בפרונט.

| פעולה | גוף בקשה לדוגמה (ללא action) | תשובה לדוגמה | קודי שגיאה בולטים |
|---|---|---|---|
| `create-campaign` | `{"draft":{"name":"מבצע טוב","org_kind":"school","competition":"group","duration_hours":72,"start_mode":"now","groups":[{"name":"א","color":"sky"},{"name":"ב","color":"sun"}],"tasks":[{"kind":"good-deed","title":"עזרה","points":10,"repeat":"daily","daily_limit":2,"approval":"MANUAL"}]}}` | `{"campaign_id":"c","status":"DRAFT"}` | INVALID_INPUT, FORBIDDEN |
| `get-admin-campaign` | `{"campaign_id":"c"}` | `{"campaign":{"id":"c","version":4,"groups":[{"id":"g","name":"א","color":"sky"}],"entitlement":{"plan_code":null,"participant_limit":10,"starts_at":"…","ends_at":"…","run_id":"r","run_status":"ACTIVE"}}}` | FORBIDDEN, INVALID_INPUT |
| `list-my-campaigns` | `{}` | `{"campaigns":[{"id":"c","version":4,"groups":[],"entitlement":{}}]}` | UNAUTHENTICATED, UNAVAILABLE |
| `admin-update-campaign` | `{"campaign_id":"c","expected_version":3,"patch":{"name":"מבצע","description":"טקסט","name_privacy":"initials","theme_key":"happy","groups":[{"id":"g","name":"א","color":"sky"}]}}` | `{"campaign":{"id":"c","version":4,"revision":4,"name":"מבצע","groups":[{"id":"g","name":"א","color":"sky"}]}}` | INVALID_INPUT, FORBIDDEN, CAMPAIGN_LOCKED, VERSION_CONFLICT |
| `admin-save-draft-mission` | `{"campaign_id":"c","mission_id":"m","expected_version":0,"spec":{"title":"עזרה","task_kind":"good-deed","activity_key":"kindness","points_per_step":10,"repeat_mode":"daily","daily_limit":2,"description":"…","is_special":false}}` | `{"mission":{"id":"m","version":1,"created":true,"unchanged":false}}` | INVALID_INPUT, FORBIDDEN, VERSION_CONFLICT, CAMPAIGN_LOCKED, CAPACITY_FULL |
| `admin-mission-catalog` | `{"campaign_id":"c"}` | `{"catalog":{"campaign_id":"c","editable":true,"missions":[{"id":"m","title":"עזרה","version":1,"task_kind":"good-deed","repeat_mode":"DAILY","daily_limit":2,"scheduled_from":null,"is_special":false,"description":"…"}]}}` | FORBIDDEN, INVALID_INPUT |
| `submit-report` | `{"campaign_id":"c","run_id":"r","profile_id":"p","mission_id":"m","client_request_id":"s","device_token":"t","quantity":1,"answers":{"quantity":1}}` | `{"submission_id":"s"}` (מזהה דיווח של השרת) | DAILY_LIMIT_REACHED, CAMPAIGN_NOT_ACTIVE, RATE_LIMITED, IDEMPOTENCY_CONFLICT, INVALID_INPUT, FORBIDDEN |
| `submit-report-batch` | `{"reports":[{"campaign_id":"c","run_id":"r","profile_id":"p","mission_id":"m","client_request_id":"s","device_token":"t","quantity":1,"answers":{"quantity":1}}]}` | `{"results":[{"client_request_id":"s","status":"rejected","code":"DAILY_LIMIT_REACHED","error":"…"}]}` או `status:accepted` עם `submission_id` | INVALID_INPUT; קודי שגיאה לפריט; retry לתקלה זמנית |
| `admin-list-participants` | `{"campaign_id":"c","cursor":null,"limit":50,"group_id":null,"q":"דנ"}` | `{"participants":[{"profile_id":"p","alias":"דני","group_id":"g","approved_points":10,"approved_reports":1,"pending_reports":0,"last_report_at":"…","created_at":"…"}],"next_cursor":null}` | FORBIDDEN, INVALID_INPUT |
| `participant-report-history` | `{"campaign_id":"c","profile_id":"p","device_token":"t","cursor":null,"limit":30}` | `{"reports":[{"submission_id":"s","client_request_id":"s","mission_id":"m","mission_title":"עזרה","quantity":1,"status":"REJECTED","points":0,"reason":"תיקון","created_at":"…","decided_at":"…"}],"next_cursor":null}` | FORBIDDEN, INVALID_INPUT |
| `admin-assign-group` | `{"campaign_id":"c","profile_id":"p","group_id":"g"}` (או null) | `{"participant":{"profile_id":"p","group_id":"g","unchanged":false}}` | FORBIDDEN, INVALID_INPUT |
| `reject-submissions-batch` | `{"submission_ids":["s"],"reason":"נדרש תיקון"}` | `{"results":[{"submission_id":"s","result":"REJECTED"}]}`; תוצאות נוספות ALREADY_REJECTED, NOT_PENDING, FORBIDDEN | INVALID_INPUT, FORBIDDEN |
| `admin-submission-queue` | `{"campaign_id":"c","status":"ALL","limit":20,"next_cursor":null}` | `{"queue":{"campaign_id":"c","status_filter":"ALL","submissions":[{"submission_id":"s","profile_id":"p","alias":"דני","group_id":"g","mission_id":"m","mission_title":"עזרה","quantity":1,"answers":{"quantity":1},"status":"PENDING","points":10,"reason":null,"created_at":"…"}],"has_more":false,"next_cursor":null,"page_limit":20}}` | INVALID_INPUT, FORBIDDEN |
| `admin-pending-submissions` | `{"campaign_id":"c"}` | `{"submissions":[],"page_limit":50}` + `Deprecation: true` | NOT_FOUND, INVALID_INPUT |
| `admin-media-upload-url` | `{"campaign_id":"c","kind":"logo","content_type":"image/webp","bytes":10000}` | `{"path":"campaigns/c/logo-UUID.webp","signed_url":"…","token":"…","public_url":"…"}` | INVALID_INPUT, FORBIDDEN, UNAVAILABLE |
| `admin-get-modules` | `{"campaign_id":"c"}` | `{"modules":{"effective":{"random_raffle":false},"module_status":{"random_raffle":{"enabled":false,"locked":true,"lock_reason":"RAFFLE_DISABLED"}}}}` | FORBIDDEN, INVALID_INPUT |
| `admin-set-modules` | `{"campaign_id":"c","overrides":{"random_raffle":true}}` | HTTP 409 `{"error":"מודול זה אינו זמין להפעלה.","code":"MODULE_LOCKED"}` | MODULE_LOCKED, FORBIDDEN, INVALID_INPUT |
| `admin-overview` | `{"campaign_id":"c"}` | מעטפת overview הוותיקה + `groups` עם נקודות ושיוך היסטורי | NOT_FOUND, INVALID_INPUT |
| `admin-campaign-analytics` | `{"campaign_id":"c"}` | `{"analytics":{"campaign_id":"c","available":true,"groups":[{"id":"g","points":30,"participants":1}]}}` בנוסף לשדות הקיימים | FORBIDDEN, INVALID_INPUT |
| `activate-free` | `{"campaign_id":"c"}` | `{"activation":{…},"status":"FREE_ACTIVE"}` | EMAIL_NOT_VERIFIED, PAYMENT_REQUIRED, FORBIDDEN |
| `admin-set-slug` | `{"campaign_id":"c","slug":"test-givemitz"}` | `{"campaign":{"id":"c","slug":"test-givemitz","unchanged":false}}` | INVALID_SLUG, SLUG_TAKEN, SLUG_LOCKED |

כל הפעולות הקיימות משתמשות גם במעטפת השגיאה החדשה: `{"error":"הודעה בטוחה בעברית","code":"INVALID_INPUT"}`. 401 UNAUTHENTICATED; 403 FORBIDDEN/EMAIL_NOT_VERIFIED/CHALLENGE_FAILED; 400 INVALID_INPUT/INVALID_SLUG; 404 NOT_FOUND; 409 SLUG_TAKEN/SLUG_LOCKED/CAMPAIGN_NOT_ACTIVE/CAMPAIGN_LOCKED/CAPACITY_FULL/DAILY_LIMIT_REACHED/VERSION_CONFLICT/ALREADY_DECIDED/IDEMPOTENCY_CONFLICT/MODULE_LOCKED/CONFLICT; 402 PAYMENT_REQUIRED; 429 RATE_LIMITED ו-503 UNAVAILABLE (Retry-After); 405 METHOD_NOT_ALLOWED; 413 REQUEST_TOO_LARGE. אין לחשוף הודעת SQL.

### שדות האשף

| שדה | מיפוי במועמד |
|---|---|
| org_kind | S37 כבר הרחיב family; wrapper מתרגם ל-orgKind |
| competition | חדש: competition_mode; group→competition; both→both; none/personal→together; יש לשמור את הערך הנפרד |
| duration_hours | חדש: 24/48/72→duration_days 1/2/3 |
| goal | חדש: `{label,target}`→goalUnit/goalAmount; null מייצג ללא יעד |
| groups | חדש: name+color; group/both דורש מינימום 2 |
| tasks | חדש: kind,title,description,points,repeat,daily_limit,approval,special; MANUAL בלבד |
| start_mode | חדש: now→today או תאריך YYYY-MM-DD |
| description, cover_url, logo_url, name_privacy | S37 כבר כולל description/privacy; המדיה והאימות החדשים הם מועמד בלבד |
| theme_key | S37 כבר תומך בערכים החדשים; legacy midnight/mint/sunrise נשמרים וממופים ב-v2 ל-night/garden/happy |

`version` הוא alias של `config_revision`, לא מונה נפרד. משימות שומרות ערכי recurrence ב-uppercase לתאימות, ומקבלות גם lowercase. ערכי snapshot v2 ב-lowercase. שדות ניקוד היסטוריים לא אמורים להשתנות אחרי דיווח. חזרה לאחר דחייה נשמרה ב-S38. עימוד: רשימת משתתפים והיסטוריה עם cursor אטום; queue עם `{before_at,before_id}`; מגבלת רשימה 100, queue 50, batch דיווח 20, batch דחייה 50, batch אישור 20.

## 2. Snapshot v2

נתיב מועמד: `/storage/v1/object/public/givemitz-public-snapshots/snapshots-v2/<slug>.json`.
V1 נשמר. ללא WebSockets וללא קריאת DB לצופה. cache 90 שניות, השהיית פיד 120 שניות. אין שמות ב-immutable config. במצב hidden אין שדה name בפיד ו-people ריק; initials אות ראשונה ונקודה; full alias; people רק כאשר individual_leaderboard פעיל. עד 8 לכל קבוצה, עד 5 לקבוצה כאשר מעל 10 קבוצות, 20 ללא קבוצות.

**דוגמת מבנה סינתטית בלבד — אין JSON אמיתי מ-staging משום שהמועמד לא נפרס:**

```json
{
  "version": 2,
  "slug": "test-givemitz",
  "generated_at": "2026-11-23T20:00:00Z",
  "campaign": {
    "id": "00000000-0000-4000-8000-000000000001",
    "name": "מבצע טוב", "description": "דוגמה", "org_kind": "school",
    "theme_key": "happy", "cover_url": null, "logo_url": null,
    "status": "FREE_ACTIVE", "starts_at": "2026-11-23T19:00:00Z",
    "end_at": "2026-11-26T19:00:00Z", "goal": 500, "goal_unit": "פעולות", "name_privacy": "hidden"
  },
  "totals": {"points": 30, "participants": 1, "by_unit": [{"unit": "פעולות", "amount": 3}]},
  "groups": [{"id": "00000000-0000-4000-8000-000000000002", "name": "א", "color": "sky", "points": 30, "participants": 1}],
  "missions": [{"id": "00000000-0000-4000-8000-000000000003", "title": "עזרה", "description": "", "impact_unit": "פעולות", "task_kind": "good-deed", "repeat_mode": "daily", "daily_limit": 2, "scheduled_from": null, "is_special": false, "verify_mode": "MANUAL", "field_schema": [{"id": "quantity", "type": "number", "required": true}]}],
  "feed": [{"mission": "עזרה", "points": 10, "group_id": "00000000-0000-4000-8000-000000000002", "minute": "2026-11-23T19:57:00Z"}],
  "people": [],
  "modules": {"countdown": true, "mission_cards": true, "goal_progress": true, "group_leaderboard": true, "approved_activity_feed": true, "private_progress": true, "personal_levels": true, "streaks": true, "daily_surprise_button": false, "random_raffle": false, "leader_change_alert": false, "campaign_finish": true, "big_screen_mode": false, "share_buttons": true, "campaign_rules": false, "campaign_notifications": false, "prize_gallery": false, "dynamic_mission_spotlight": false, "individual_leaderboard": false, "raffle_tickets": false, "team_challenges": false},
  "story": null
}
```
הטיפוסים המדויקים של totals/story הם החוזים הקיימים של V1/S29, ויש לאמת מול פרסום אמיתי. אין להסתמך על ערכי הדוגמה כאימות התוכן.

## 3. חיבור לסביבת staging

| ערך | מצב שנבדק |
|---|---|
| Supabase URL | `https://npzqmbtnmmdonupjpvlz.supabase.co` |
| Publishable key | `sb_publishable_dQvPBPxB0KmovfxE9CEkkQ_vQznYgPz` (פעיל; ציבורי) |
| Edge | `https://npzqmbtnmmdonupjpvlz.supabase.co/functions/v1/campaign-api` |
| CDN V1 | `https://npzqmbtnmmdonupjpvlz.supabase.co/storage/v1/object/public/givemitz-public-snapshots/snapshots/<slug>.json` |
| CDN V2 | אותו bucket, `snapshots-v2/<slug>.json`, טרם זמין בפריסה |
| Origins | localhost:5173 ו-localhost:4173 נדרשים; לא שונו ולא אומתו בהגדרות הענן; חסר דומיין הפרונט |
| Turnstile site key | לא נמסר/אומת. לא הופעל always-pass |
| Google OAuth | לא הוגדר/אומת בסבב. להסתיר כפתור |
| Cron + Vault | לא שונו; לא נבדק פרסום אמיתי |
| Media bucket | לא נמצא בענן; מיגרציה מועמדת בלבד |

## 4. מקור, פריסה ובדיקות

ענן בעת סיום הבדיקה: `campaign-api` v20, `snapshot-publisher` v13, היסטוריה 36 מיגרציות, אחרונה `20261123143754_s37_public_campaign_brand`. לא נפרסו מיגרציות S38/S39 או Edge חדשות. שלב 0: 36/36 קובצי SQL תואמים בתוכן ל-readback, עם SHA256 ב-evidence/reconciled_history.csv.

שבע מיגרציות שונות שנפתרו (בכולן SQL הענן הוא המחייב):

- s24_campaign_modules — גרסת הפריסה שונה בהערות, עיצוב ומימוש; נשמרו בדיוק ההוראות מהענן.
- s25_private_achievements — גרסת הפריסה שונה בעיצוב והגדרות הפונקציות; SQL הענן נשמר.
- s27_raffle_draw — הבדל בתווי סיום/בתים; לא משנים את היסטוריית הענן.
- s28_leader_alert_optin_fix — גרסת CREATE OR REPLACE עם הגדרת search_path ודולר-ציטוט של PostgreSQL; SQL הענן נשמר.
- s29_campaign_story — הבדל בתווי סיום/בתים; SQL הענן נשמר.
- s29_pgnet_extensions_security — הבדל בתווי סיום/בתים; SQL הענן נשמר.
- s30_private_insights — הגדרות pg_get_functiondef של הענן שונות מעיצוב המקור; SQL הענן נשמר.

חמש ששוחזרו: s27_scheduler_extensions_preflight, s37_mission_recurrence, s37_public_mission_metadata, s37_campaign_brand_editor, s37_public_campaign_brand.

| בדיקה | תוצאה בפועל |
|---|---|
| A1 PostgreSQL בענן, טרנזקציה עם rollback | `A1_43_PATCHED_SCAN_AND_10_BEHAVIORAL_CHECKS_ROLLBACK_PASS`; 43 חריגות ב-6 פונקציות סווגו; 10 תרחישי התנהגות; חזרה ל-0 קמפיינים ול-hash המקורי. לא HTTP |
| Node S36 המקורי | 382/382 PASS |
| Node על מקור משולב S39 עם בדיקות S36 המקוריות (עותק נפרד, שמות fixtures היסטוריים נשמרו) | 342 PASS, 40 FAIL; לא שיניתי את הבדיקות הוותיקות כדי להעלים כשלים |
| Node על Edge מועמד S38/S39 | 19/19 PASS (13 קודמות, 6 בדיקות נוספות; כוללות כמה תרחישים בכל בדיקה) |
| סינטקס TypeScript של שתי פונקציות Edge | PASS בבדיקת node --experimental-strip-types --check; לא typecheck Deno |
| `tools/s39_e2e_staging.mjs` | Syntax PASS; הרצה נעצרה ב-preflight, exit 2; אפס בקשות HTTP; לא PASS |

פלט E2E בפועל:

```text
BLOCKED: verified disposable staging authorization and configuration required GIVEMITZ_ORIGIN, GIVEMITZ_PUBLISHABLE_KEY, GIVEMITZ_OWNER_EMAIL, GIVEMITZ_OWNER_PASSWORD, GIVEMITZ_FOREIGN_EMAIL, GIVEMITZ_FOREIGN_PASSWORD, GIVEMITZ_TURNSTILE_A, GIVEMITZ_TURNSTILE_B, GIVEMITZ_TEST_SLUG
```

הסקריפט דורש אישור `GIVEMITZ_E2E_CONFIRM=disposable-staging` וחשבונות בעלי אימייל מאומת. הוא מכסה את המסלול המרכזי ואת בדיקות המשתתף הזר, בעלים זר אחד ו-Origin זר; הוא עדיין לא מכסה כל פעולת admin, הרשמה עצמאית, seed מלא או הרצה שנייה עם מחיקה. הלוגים המלאים כלולים ב-evidence של המקור.

## 5. סעיפים שלא הושלמו ולמה

| סעיף | מה חסר |
|---|---|
| A1–A2 | 10 מקרי HTTP אמיתיים לא הורצו; שינוי חוזה שגיאה ל-Hebrew/code מתנגש בבדיקות ותיקות המצפות לאנגלית/סטטוסים ישנים. חלק מכשלי fixtures נובעים גם משמות RPC חדשים. ישנם 40 כשלי רגרסיה פתוחים כולל מסלולי public-get, owner lookup ו-publisher, לא כולם רק שינוי טקסט. |
| A3 | RPC העורך, האשף, מדיה וגרסאות נכתבו; טרם עברו PG17 התנהגותי ואינטגרציה מלאה. |
| A4 | S38 כבר נבדק ב-rollback בסבב הקודם. שינויים S39 במשימות הפעילות ובנעילות אינם מאומתים ב-PG17, ומבחן מרוץ שתי טרנזקציות חסר. |
| A5 | נכתבו group_id ב-ledgers, backfill, trigger, שיוך והאגרגציות; בדיקת 30 נקודות בקבוצה א׳ לאחר מעבר לב׳ טרם הורצה. |
| A6 | queue ודפרקציה נכתבו; PG17 ובדיקות HTTP חסרים. |
| A7 | bucket ו-signed path נכתבו אך לא נפרסו. מגבלת 512KB ללוגו נבדקת בעת בקשת החתימה ושיוך המדיה; signed URL באותו bucket עם תקרת 2MB אינו מבטיח מגבלה קשיחה בזמן העלאה. נדרש פתרון לפני פריסה. |
| A8 | Node בדק הסרת alias/מזהים, initials, cap, ופיד מושהה. חסרות בדיקת PG17, העלאה אמיתית ו-purge אמיתי; אין snapshot v2 אמיתי. |
| A9 | נעילה מוצעת ב-DB וב-API, ברירת מחדל false; לא נפרסה ולא נבדקה ב-PG17. |
| B–C | לא נפרסו שינויים; לא הוגדרו Origins, widget, OAuth, Cron/Vault; חסרים חשבונות ואסימונים אמיתיים, seed/delete ובדיקת E2E כפולה. מסלול free נותר עם מכסה 10, ולכן לא נוצר seed של 12 משתתפים ולא נעקפה המכסה. |

**שאלות חסומות:** מהו Origin המדויק של פרונט staging? האם seed של 10 משתתפים (מכסת free הקיימת) מקובל במקום 12? האם מותר bucket נפרד ללוגו כדי לאכוף את תקרת 512KB בזמן העלאה? אין לשלוח secret בצ'אט; Turnstile secret וחשבונות בדיקה יוגדרו בערוצים מאובטחים.
