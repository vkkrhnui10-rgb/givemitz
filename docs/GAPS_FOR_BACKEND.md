# GiveMitz – פערים בין הפרונט לבקנד (staging)

נכתב אחרי קריאת `givemitz-staging`: הסכמה, `campaign-api` v13 ו-`snapshot-publisher` v10. קריאה בלבד, לא שונה דבר.
הפרונט מדבר רק דרך `GiveMitzApi` (`src/api/contracts.ts`, `src/domain/app.ts`). המתאם `liveAdapter` יתרגם בין השניים.
לכל סעיף: **מה הפרונט צריך**, **מה קיים**, **בקשה**. סימון: 🔴 חוסם, 🟠 חשוב, 🟡 משופר.

## חלוקת אחריות מוצעת
- בקבוצת הבקנד: סכמה, RPCs, Edge Functions, הגדרות Auth, סודות.
- בפרונט: UI, מתאם, טיפוסים. לא נשנה סכמה או פונקציות בלי תיאום.
- שינוי בחוזה: מציעים כתוב, מאשרים, ורק אז מממשים.

## 🔴 חוסמים

### 1. כתובת הקמפיין (slug)
- פרונט: המנהל בוחר כתובת באנגלית (`givemitz.app/c/yhf4l`) ואפשר לערוך אותה.
- קיים: `public-get` מקבל רק `g-` ואחריו 32 תווי hex. ב-DB הכלל הוא `^[a-z0-9-]{6,100}$`. אין `slug-available`.
- בקשה: להרחיב את `public-get` לאותו כלל כמו ה-DB, להוסיף `slug-available`, ולהחליט אם slug ניתן לשינוי אחרי הפעלה.

### 2. קריאות ציבוריות
- פרונט: דף קמפיין ציבורי וטבלת דירוג חיים לצופים ללא התחברות.
- קיים: `public-get` ו-`public-list` מחזירים 503 אלא אם `GIVEMITZ_ALLOW_DYNAMIC_PUBLIC_READS=true`. לא פורסם snapshot ל-CDN, ו-Cron לא מוגדר.
- בקשה: להפעיל פרסום snapshot אמיתי עם כתובת קבועה לכל קמפיין, ולתעד את מבנה ה-JSON ואת כתובת הבסיס. עד אז: לאפשר את הדגל בסביבת staging בלבד.

### 3. Origin
- קיים: בקשה שה-Origin שלה לא ב-`GIVEMITZ_ALLOWED_ORIGINS` מקבלת 403.
- בקשה: להוסיף את כתובת הפרונט, ואת `http://localhost:5173`. אשלח את כתובת ה-artifact המדויקת.

### 4. רישום משתתף (Turnstile)
- פרונט: אין Turnstile כרגע.
- קיים: `enroll-participant` דורש `challenge` תקף מ-Turnstile וגם בדיקת hostname.
- בקשה: מפתח אתר ציבורי (site key) ל-staging, ומפתחות בדיקה של Cloudflare (always-pass) לפיתוח. אוסיף ווידג'ט לטופס.

## 🟠 חשובים

### 5. משימות
| פרונט | בקמפיין | בשרת |
|---|---|---|
| kind (תהילים, לימוד, מעשים טובים...) | יש | `activity_key` (מקביל) |
| description | יש | אין |
| repeat (once/daily/unlimited) + dailyLimit | יש | אין |
| scheduledFrom | יש | אין (רק spotlights בסיפור) |
| special | יש | אין |
| approval auto/manual | יש | `verify_mode` MANUAL / AUTO_TRUSTED |
| points | יש | `points_per_step` × `step_size` |
- בקשה: להוסיף `description`, `repeat`, `daily_limit`, `scheduled_from`, `is_special` ל-`missions`, ולאכוף את `repeat` ו-`daily_limit` ב-`gm_submit` לפי יום ישראלי (כבר חסר ב-GM-04-11).
- בקשה: `admin-save-draft-mission` מקבל `spec`. לתעד אילו שדות הוא מקבל ואם עריכה אחרי פרסום אפשרית.

### 6. קמפיין
| פרונט | בשרת |
|---|---|
| description | אין |
| coverUrl, logoUrl | אין |
| privacy (full / initials / hidden) | אין (ה-snapshot חושף קבוצות בלבד) |
| template (6 ערכות) | `theme_key` מכיל 3 ערכים בלבד |
| startsAt + durationHours | `start_mode`, `requested_start_date`, `duration_days` |
| org_kind: family | חסר ב-CHECK |
| group.color | אין צבע בקבוצה |
| plan `org` | `enterprise` |
- בקשה: להוסיף שדות או להחליט לוותר על חלקם. אתאים את הפרונט. המלצה: להוסיף `description`, `cover_url`, `logo_url`, `name_privacy`, ו-`color` לקבוצה, ולהרחיב את `theme_key` לשש תבניות (branch, happy, night, luxury, garden, blank).
- בקשה: פעולה `admin-update-campaign` לעריכה אחרי יצירה (שם, תיאור, תמונות, עיצוב, פרטיות). היום אין.

### 7. מצבי קמפיין
פרונט: draft, ready, active, results, cancelled. שרת: DRAFT, FREE_ACTIVE, TRIAL, LIVE, ENDED, CANCELLED, PAID_READY, TRIAL_ENDED.
- בקשה: טבלת מיפוי מוסכמת. הצעה: DRAFT→draft, PAID_READY→ready, FREE_ACTIVE/LIVE/TRIAL→active, ENDED/TRIAL_ENDED→results, CANCELLED→cancelled. תוכל לאשר או לתקן.

### 8. משתתפים
- קיים: זהות לפי `device_token` ו-`recovery_key` בצורה `מזהה.סוד` (64 hex). השם נקרא `alias`.
- פרונט: קוד שחזור קצר שהמשתתף רושם.
- בקשה: לאשר שהפרונט יציג למשתתף את `recovery_key` המלא (אפשר העתקה ושיתוף), במקום קוד קצר. אתאים את הממשק.
- חסר: פעולה למנהל לקבלת רשימת משתתפים (alias, קבוצה, נקודות מאושרות, מספר דיווחים, פעילות אחרונה) ו`assign-group` להעברת משתתף בין קבוצות.

### 9. דיווח
- קיים: `submit-report` מחזיר תמיד `status: PENDING`, גם למשימה עם אישור אוטומטי.
- פרונט: צריך לדעת אם הדיווח אושר כדי להציג נקודות ומצב.
- בקשה: להחזיר את הסטטוס האמיתי אחרי `gm_submit`. אם `gm_submit` לא מאשר אוטומטית, להבהיר אם AUTO_TRUSTED מאשר בעצמו או רק מסומן.
- בקשה: `participant-progress` לתעד את צורת התשובה (נקודות מאושרות, ממתינות, רשימת דיווחים אחרונים עם סטטוס וסיבת דחייה).

## 🟡 שיפורים ופערים נוספים

### 10. אנליטיקה
`admin-campaign-analytics` מתאים לגרפים בדשבורד (דיווחים מאושרים ליום, משימות מובילות, השפעה לפי יחידה). חסר: דיווחים ממתינים ליום (הגרף מציג מאושר וממתין), וחלוקה לפי סוג משימה.

### 11. התחברות
- פרונט: "המשך עם Google" ואימייל וסיסמה.
- קיים: הפונקציה בודקת Bearer מ-Supabase Auth. `activate-free` דורש `email_confirmed_at`.
- בקשה: להפעיל ספק Google ב-Auth ולהגדיר redirect URLs, או להחליט שנשארים עם אימייל וסיסמה בלבד.

### 12. תשלום
- קיים: אין ספק, אין webhook. `payment_orders.amount_agorot` מצפה ל-24900, 34900 או 10000. `activate-paid` ממש הזמנה מאומתת בלבד.
- פרונט: `billing.checkout(campaignId, plan)` שמחזיר הצלחה או כישלון.
- בקשה: להחליט על ספק ולהוסיף: יצירת הזמנה והחזרת כתובת לעמוד תשלום מאוחסן, ו-webhook חתום ואידמפוטנטי שמסמן VERIFIED. ל-10000 (אגורות) להסביר מה הוא.

### 13. נעילות משפטיות
פרונט: `raffle-tickets`, `wheel`, `draw` נעולים ואי אפשר להפעיל. שרת: `GIVEMITZ_ENABLE_RAFFLE_DRAWS` כבוי, נכון. בקשה: לוודא ש-`admin-set-modules` לא מאפשר להפעיל אותם עד אישור משפטי.

### 14. שגיאות
בקשה: קודי שגיאה יציבים בגוף התשובה (למשל `{error, code}`), לפחות עבור: תקרת משתתפים, מכסה יומית, קמפיין לא פעיל, slug תפוס, הרשאה, אין אימייל מאומת. כיום החזרה כללית ("Action could not be completed").

## מה לא נדרש מהם
לא צריך לעשות שום שינוי עבור רמות המשתתפים (תצוגה בלבד לפי נקודות מאושרות).

## בדיקת קבלה מוצעת (מקצה לקצה)
1. מנהל נרשם, מאמת אימייל, יוצר קמפיין עם 2 קבוצות ו-3 משימות.
2. מפעיל חינם (10 משתתפים, 72 שעות).
3. משתתף נרשם דרך Turnstile, מדווח, מנהל מאשר, והנקודות והדירוג מתעדכנים בדף הציבורי.
4. מנסים: דיווח כפול (אותו id), חריגה מתקרה, מנהל אחר מנסה לגשת, דחייה עם סיבה.
