# צעדים שרק הלל עושה (11.12.2026)

הכול בפרויקט הבדיקה **givemitz-staging** בלבד. אף ערך סודי לא נכתב בצ'אט, בקוד או בקובץ.
"סוד Edge" = Supabase › הפרויקט › Edge Functions › Secrets › Add new secret.

## 1. אישור R53, R54, R55 (5 דקות)
1. כתוב לי "להחיל R53".
2. כשמופיע בכרטיס באפליקציה בקשת אישור מ-Supabase על הפעולה, לאשר.
3. אני ממשיך לבד ל-R54 ול-R55 (כל אחד עם בדיקת drift), ומריץ את הבדיקות בתוך ROLLBACK.

## 2. Turnstile (הגנה מבוטים בהצטרפות)
1. Cloudflare › Turnstile › Add widget. שם: GiveMitz staging. Hostname: הדומיין שבו תבדוק (או `localhost` לבדיקה מקומית). Mode: Managed.
2. מעתיקים את ה-**Site key** (לא סודי) ושולחים לי אותו, או מוסיפים לקובץ `.env.staging` כ-`VITE_GM_TURNSTILE_SITE_KEY`.
3. את ה-**Secret key** שמים רק כסוד Edge בשם `GIVEMITZ_TURNSTILE_SECRET`.

## 3. Auth ו-MFA
1. Supabase › Authentication › Sign In / Providers › Email: להשאיר את אישור המייל פעיל.
2. Authentication › URL Configuration: Site URL וכתובות Redirect של הדומיין שתבדוק בו.
3. Authentication › Multi-Factor: להפעיל TOTP (אפליקציית אימות). מסך הבקרה דורש MFA.

## 4. דגלים לפיצ'רים (סודות Edge, הערך `true`)
- `GIVEMITZ_R28_STUDIO_HISTORY_ENABLED` (היסטוריה בסטודיו. רק אחרי R53).
- `GIVEMITZ_R30_REWARD_SHOP_ENABLED` (חנות פרסים. רק אחרי R54).
- אחרי שהדגל מוגדר, אני מוסיף לבילד את `studio-history` או `reward-shop` (רק אחרי בדיקה ב-staging).
- `GIVEMITZ_ALLOWED_ORIGINS`: כתובת האתר שבו תבדוק, למשל `https://staging.example.org` (מופרד בפסיקים).

## 5. עדכון אוטומטי לדף הציבורי ולמסך הגדול (cron)
1. ליצור מחרוזת אקראית של 40 תווים (אותיות ומספרים), בלי לשלוח לי אותה.
2. לשים אותה פעמיים: כסוד Edge בשם `GIVEMITZ_SNAPSHOT_JOB_SECRET`, וב-Supabase › Project Settings › Vault › Add secret בשם `givemitz_snapshot_job_secret`.
3. לכתוב לי "התקן cron". אני מריץ את `backend/operations/r17_scheduler_install_candidate.sql` (יוצר עבודה כבויה), ואחרי בדיקה מבקש ממך אישור להפעלה.

## 6. Grow ו-Make במצב sandbox
1. ב-Make: תרחיש sandbox שמקבל webhook מ-GiveMitz ופותח תשלום בדיקה ב-Grow.
2. סודות Edge: `GIVEMITZ_GROW_MAKE_MODE=sandbox`, `GIVEMITZ_MAKE_CHECKOUT_WEBHOOK` (כתובת ה-webhook של Make), `GIVEMITZ_MAKE_CHECKOUT_SECRET`, `GIVEMITZ_GROW_MAKE_SIGNING_SECRET`, `GIVEMITZ_MAKE_WEBHOOK_HOSTS`, `GIVEMITZ_GROW_CHECKOUT_HOSTS`.
3. לכתוב לי "sandbox מוכן". אני מריץ תשלום בדיקה אחד מקצה לקצה. הקופה נשארת סגורה באתר עד שתחליט אחרת.

## 7. דומיין ו-Cloudflare
1. לקנות או לבחור דומיין ולחבר אותו ל-Cloudflare.
2. לכתוב לי את שם הדומיין. אני מכין את ההגדרות (CDN לסנאפשוט, rate limit, כותרות אבטחה) ומבקש אישור לפני כל שינוי.

## 8. עורך דין
לשלוח לעורך הדין: דף התנאים, דף הפרטיות, ותקנון ההגרלות (נעולות עד אישור). אני מכין קובץ אחד מסודר לפי בקשה.

## 9. שאלות מוצר פתוחות (רק תשובה, בלי הגדרות)
1. משימת בזק: הניקוד ×2? (כרגע כן)
2. אתגר יומי: מתחלף לבד כל יום? (כרגע כן)
3. שעת כפל באותו זמן עם אתגר יומי: ×2 ולא ×4? (כרגע ×2)
4. הפעלה מאוחרת בזמן שתקופה בתשלום כבר רצה: מצטרף לסוף התקופה?
5. חידון: ניסיון אחד, בלי לחשוף את התשובה הנכונה? (כרגע כן)
6. בזק: מוצג כ"בקרוב" 24 שעות לפני, ונעלם 12 שעות אחרי הסגירה?
7. שחזור משתתף: חוזר עם השם הישן?
8. אחרי יום 60 מהתשלום אי אפשר להפעיל ואין החזר כספי. לאשר?
9. מותר ליצור טיוטת קמפיין לפני אימות מייל? (רק ההפעלה דורשת אימות)
10. בעל הקמפיין רואה את תמונות ההוכחה? (עוד לא בנוי)
11. לוגו Good Day: מאיפה הוא, ויש רשות להשתמש בו?
12. פונטים: Bingo ו-Polin בלי רישיון. לקנות רישיון או להשאיר Heebo?

## 10. חיבור Claude דרך MCP (כ-20 דקות, אחרי "כן" שלך לפריסה)
מה זה נותן: Claude קורא נתונים מצטברים של הקמפיינים שלך ומכין טיוטות (קמפיין מטקסט חופשי, אוטומציות, תיבות הפתעה, תקציר פלייר, חבילת וואטסאפ). שום דבר לא מתפרסם, נשלח, מאושר או עולה כסף: כל טיוטה מחכה ב"טיוטות מ-Claude" ונכנסת רק בלחיצה שלך.
1. **R66**: לאשר את המועמד `r66_mcp_tools_candidate.sql` (אחרי R62), כמו בסעיף 1.
2. **Supabase ← Authentication ← OAuth Server**: להפעיל. Authorization Path: `/` (האפליקציה מזהה את `authorization_id` ופותחת את דף ההסכמה בעברית).
3. **רישום הלקוח**: באותו מסך ← OAuth Apps ← אפליקציה חדשה בשם Claude, סוג public, ו-Redirect URI כפי ש-Claude מציג בהגדרות המחבר (כיום `https://claude.ai/api/mcp/auth_callback`). לשמור את ה-Client ID.
4. **סודות Edge** (Edge Functions ← Secrets): `GIVEMITZ_MCP_ENABLED=true`, `GIVEMITZ_MCP_RESOURCE=https://<project>.supabase.co/functions/v1/givemitz-mcp` (בדיוק כך, בלי `/` בסוף), `GIVEMITZ_MCP_CLIENT_IDS=<Client ID>`. כדי לאפשר גם טיוטות: `GIVEMITZ_MCP_DRAFT_CLIENT_IDS=<אותו Client ID>` (בלי זה Claude רק קורא). `GIVEMITZ_MCP_SCOPES=true` רק אם Supabase מנפיק את ה-scopes `givemitz:read givemitz:draft`.
5. **פריסה (רק אחרי ה"כן" שלך)**: אני פורס את `givemitz-mcp` ואת `campaign-api`, ומוסיף `mcp-drafts` ל-`VITE_GM_ACCEPTED` של האתר.
6. **ב-Claude**: Settings ← Connectors ← Add custom connector. URL: אותה כתובת מסעיף 4. ב-Advanced: ה-Client ID. ללחוץ Connect, להתחבר ל-GiveMitz ולאשר בדף "לחבר את Claude לחשבון שלכם?".
7. **בדיקה**: לשאול "כמה דיווחים ממתינים בקמפיין X?" ואז "תכין טיוטת מבצע חנוכה לסניף לשבוע". הטיוטה מופיעה ב"הקמפיינים שלי" ← "טיוטות מ-Claude". כל קריאה נרשמת (`gm_r66_mcp_calls`).
8. **ניתוק**: באתר `#/connect/claude` ← "ניתוק". עצירה מיידית לכולם: `GIVEMITZ_MCP_ENABLED=false`.
