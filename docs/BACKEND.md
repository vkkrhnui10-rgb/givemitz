# GiveMitz – מסמך חיבור לבקנד

הממשק (פרונט) מדבר עם השרת דרך ממשק אחד בלבד: `GiveMitzApi` ב-`src/api/contracts.ts`.
היום הוא ממומש ב-`src/api/demoAdapter.ts` (localStorage, כל האובייקטים מסומנים `demo:true`).
כדי לחבר שרת אמיתי: כותבים מתאם חדש שמממש את אותו ממשק (`mode: 'live'`) ומחליפים את הייצוא ב-`src/api/index.ts`. אין צורך לגעת במסכים.

עיקרון: הממשק **לא מחשב** נקודות מאושרות, זכאות, הרשאות או תוצאות הגרלה. הוא רק מציג את מה שהשרת מחזיר. כל הכללים שבטבלה למטה חייבים לחיות בשרת.

## 1. מודל נתונים מוצע (Supabase / Postgres)

| טבלה | שדות עיקריים |
|---|---|
| `accounts` | id (= auth.users.id), name, email |
| `campaigns` | id, owner_id, slug (unique, אנגלית), name, org_kind, template, description, task_kinds[], goal_label, goal_target, goal_bonus, competition, starts_at, duration_hours, state, announcement, privacy, cover_url, logo_url, rules, prizes (jsonb), created_at |
| `groups` | id, campaign_id, name, color |
| `tasks` | id, campaign_id, kind, title, description, points, repeat (once/daily/unlimited), daily_limit, approval (auto/manual), scheduled_from, active, special |
| `entitlements` | campaign_id, plan, max_participants, hours, activated_at, expires_at |
| `profiles` | id, campaign_id, name, group_id, color, restore_code (unique לכל קמפיין) |
| `reports` | id (נוצר בלקוח, לצורך idempotency), campaign_id, task_id, profile_id, group_id, created_at, status, points (מועתק מהמשימה בזמן הדיווח), reason |
| `features` | campaign_id, feature_id, enabled, legal_approved |
| `payments` | id, campaign_id, plan, amount, provider_ref, status, created_at |

סטטוסי דיווח: `pending`, `approved`, `rejected`. הסטטוסים `queued`, `sending`, `failed` הם מקומיים בלבד (מכשיר המשתתף, כולל מצב אופליין).

## 2. הפונקציות בחוזה, ומה השרת צריך לעשות

### auth
- `current()` מחזיר את החשבון המחובר או `null`.
- `signInWithGoogle()`, `signInWithEmail(email, password)`, `signOut()`: Supabase Auth.

### campaigns
- `list()` רק קמפיינים של המשתמש המחובר (RLS לפי `owner_id`).
- `get(id)` למנהל בלבד, אחרת `ForbiddenError`.
- `bySlug(slug)` ציבורי. מחזיר רק שדות ציבוריים; קמפיין שאינו `active` או `results` מוחזר כ"עדיין לא נפתח / הסתיים" לפי מצבו. לא מחזיר שדות פנימיים.
- `slugAvailable(slug, exceptId?)` בדיקת ייחודיות, אנגלית קטנה, ספרות ומקף.
- `create(input)`: יוצר קמפיין במצב `ready` עם `entitlement` לפי `input.plan` (חינם: 10 משתתפים, 72 שעות). **תשלום לא מתבצע כאן.**
- `update(id, patch)`: רק שדות מותרים. שינוי `slug` או `template` אחרי הפעלה: לפי מדיניות שתחליטו.
- `setState(id, state)`: מעברים חוקיים בלבד: `draft→ready→active→results`, וביטול. **הפעלה (`active`) מתחילה את שעון הזכאות** (`activated_at`, `expires_at = activated_at + hours`).

### snapshot
- `snapshot(campaignId)`: תמונת מצב ציבורית: מספר משתתפים, נקודות מאושרות, מעשים שאושרו, ניקוד לכל קבוצה, דירוג אנשים, פיד אחרון עם **שעות אמיתיות**. מחושב בשרת מדיווחים `approved` בלבד.
- הציפייה: מתעדכן כל כמה שניות (מטמון CDN או Edge Function). שמות בלוח לפי `privacy` (`full` / `initials` / `hidden`) והחלטה זו מתבצעת **בשרת**.

### reports
- `submit(r)`: ה-id נוצר בלקוח, לכן הפעולה חייבת להיות **idempotent** (אותו id פעמיים לא יוצר שני דיווחים). השרת בודק:
  - הקמפיין פעיל והזכאות לא פגה.
  - המשימה פעילה ו-`scheduled_from` הגיע.
  - `repeat` ו-`daily_limit` (לפי יום ישראלי).
  - הפרופיל שייך לקמפיין.
  - `approval = auto` מחזיר `approved` מיד, `manual` מחזיר `pending`.
  - `points` נלקח מהמשימה בשרת, לא מהלקוח.
- `forProfile(campaignId, profileId)`: הדיווחים של משתתף אחד (למסך "ההיסטוריה שלי").
- `list(campaignId)`: מנהל בלבד.
- `decide(ids, decision, reason?)`: מנהל בלבד, עובד על כמה דיווחים בבת אחת. דיווח שכבר הוכרע לא משתנה בשקט.

### participants
- `participants(campaignId)`: מנהל בלבד. לכל משתתף: נקודות מאושרות, מספר דיווחים, פעילות אחרונה.

### profiles (משתתפים, בלי חשבון)
- `register(campaignId, p)`: **בודק `max_participants`**. מעבר לתקרה נכשל (בדמו נזרקת `Error('limit')`; כדאי להגדיר קוד שגיאה ברור שהממשק יציג).
- `restore(campaignId, code)`: שחזור פרופיל לפי קוד, כולל החזרת הנקודות שלו. מומלץ להגביל קצב נגד ניחוש.
- `assign(campaignId, profileId, groupId)`: שיוך לקבוצה.

### features
- `list(campaignId)` ו-`set(campaignId, id, enabled)`.
- פיצ'רים עם סיכון משפטי: `raffle-tickets`, `wheel`, `draw`. **אי אפשר להפעיל** אלא אם `legal_approved = true` שנקבע אצלכם ידנית. הקריאה מחזירה את המצב הקיים בלי שינוי. הממשק מציג אותם כנעולים.
- תוצאות הגרלה, אם תוסיפו: מחושבות בשרת בלבד.

### billing
- `checkout(campaignId, plan)`: מחזיר `{status:'success', entitlementHours}` או `{status:'failed', reason}`.
- בפועל: יצירת עמוד תשלום מאוחסן אצל ספק הסליקה (הממשק **לא אוסף פרטי כרטיס**) וחזרה אליו. **אישור התשלום מגיע מ-webhook של הספק**, לא מהלקוח. רק אז מעדכנים `entitlements`.
- כל רכישה היא לקמפיין אחד, בלי חידוש אוטומטי. השעון מתחיל בהפעלה הראשונה.
- המחירים (רגילה 249, מורחבת 349) מוגדרים היום ב-`src/config/plans.ts`. מומלץ להחזיר אותם מ-API (`api.plans()`), כמו שכתוב שם.

## 3. שגיאות
- `NetworkError`: אין חיבור. הממשק עובר למצב אופליין ותור הדיווחים נשלח מחדש.
- `ForbiddenError`: אין הרשאה. הממשק מציג "אין לכם הרשאה".
- שגיאות אחרות מוצגות כשגיאה כללית עם כפתור "נסו שוב".

## 4. אבטחה והרשאות (RLS)
- מנהל: רק על קמפיינים ש-`owner_id` שלו.
- ציבור: קריאת `bySlug` ו-`snapshot` בלבד, ושליחת דיווח/רישום פרופיל.
- אל תסמכו על הלקוח לנקודות, לסטטוס דיווח או לזכאות.
- העלאת תמונות (`cover_url`, `logo_url`): אחסון עם הגבלת גודל וסוג קובץ. כרגע הממשק מציג תמונה מקומית בלבד.

## 5. מה נשאר בלקוח בכוונה
- רמות המשתתפים (מתחיל, ארד, כסף, זהב, יהלום) הן תצוגה בלבד לפי נקודות מאושרות.
- הגרפים בדשבורד של קמפיין הדגמה מסומנים "לדוגמה". בקמפיין אמיתי יש להזין אותם מנתונים אמיתיים (סכום יומי של דיווחים מאושרים/ממתינים, וחלוקה לפי סוג משימה). נדרש נתיב נתונים נוסף ב-`snapshot` או פונקציה ייעודית.

## 6. סדר עבודה מוצע
1. סכמה + Auth + RLS.
2. `campaigns`, `groups`, `tasks`, `slugAvailable`, `bySlug`.
3. `profiles` + `reports` + `decide` + `snapshot`.
4. `features` + נעילה משפטית.
5. `billing` + webhook.
6. החלפת `api/index.ts` ובדיקת כל התהליכים מול `npm run dev`.
