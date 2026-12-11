# צעדים שרק הלל עושה (11.12.2026, עודכן אחרי שלב 2)

הכול בפרויקט הבדיקה **givemitz-staging** בלבד. אף ערך סודי לא נכתב בצ'אט, בקוד או בקובץ.
"סוד Edge" = Supabase › הפרויקט › Edge Functions › Secrets › Add new secret.

## 1. אישור R53, R54, R55 (בוצע 11.12)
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
10. בעל הקמפיין רואה את תמונות ההוכחה? (נבנה בשלב 2: בעלים ומדריך רואים, נפתח עם `private-proof`, ראו §12)
11. לוגו Good Day: מאיפה הוא, ויש רשות להשתמש בו?
12. פונטים: הוחזרו לפי החלטתך (Bingo בלוגו, Polin כשהקבצים קיימים). הרישיונות עדיין פתוחים, ראו §15.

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

---

# שלב 2: הפעלה (§11–§15)
הסדר המלא וההסבר: `HANDOFF.md` › "תוכנית הפעלה". מה כל יכולת צריכה: `CAPABILITY_MAP.md`. הכול ב-**givemitz-staging** בלבד, כל צעד רק אחרי "כן" שלך.

## 11. אישור R56–R67 (כ-30 דקות, אחד אחרי השני)
1. כתוב לי "להחיל שלב 2".
2. אני מחיל לפי הסדר: R56, R57, R58, R59, R60, R61, R62, R63, R65, R66, R67 (אין R64). לכל אחד יש בדיקת drift: אם משהו ב-staging השתנה, הוא נעצר ולא נוגע בכלום.
3. בכל פעם ש-Supabase מבקש אישור בכרטיס באפליקציה, לאשר.
4. אחרי כל אחד אני מריץ את הבדיקה שלו בתוך ROLLBACK ומוודא 0 משתמשים ו-0 קמפיינים.

## 12. פריסת פונקציות וטוקנים
1. כתוב לי "לפרוס שלב 2". אני פורס: campaign-api, campaign-workspace, snapshot-publisher, givemitz-mcp, grow-make-billing (גרסאות חדשות), ו-campaign-proof, campaign-seo, commerce-api, platform-admin (פעם ראשונה). אחרי כל פריסה אני משווה sha256 לענף.
2. סודות Edge שצריך לפני הפריסה (ערכים רק בדשבורד, לא בצ'אט):
   - **תמונות:** `GIVEMITZ_PRIVATE_PROOF_ENABLED=true`, `GIVEMITZ_R2_ACCOUNT_ID`, `GIVEMITZ_R2_PRIVATE_BUCKET`, `GIVEMITZ_R2_PRIVATE_ACCESS_KEY_ID`, `GIVEMITZ_R2_PRIVATE_SECRET_ACCESS_KEY` (bucket פרטי ב-Cloudflare R2), ו-`GIVEMITZ_PROOF_RETENTION_KEY` (מחרוזת אקראית של 40 תווים).
   - **רכישות וקונסולה:** `GIVEMITZ_R60_COMMERCE_ENABLED=true`, `GIVEMITZ_R60_ADMIN_ENABLED=true`, `GIVEMITZ_ENVIRONMENT=staging` (וסודות Grow/Make מ-§6).
   - **שיוך תלמידים בקוד כיתה:** אותם סודות כמו בהצטרפות (`GIVEMITZ_TURNSTILE_SECRET`, `GIVEMITZ_RECOVERY_DERIVATION_SECRET`).
3. אחרי בדיקה ב-staging אני מוסיף לבילד טוקנים ב-`VITE_GM_ACCEPTED`, אחד אחד: `surprise-boxes`, `generator`, `ops-analytics`, `ops-automations`, `ops-org`, `mission-rules`, `schools`, `reward-shop` (עם `GIVEMITZ_R30_REWARD_SHOP_ENABLED` מ-§4), `commerce`, `admin-console`, `mcp-drafts`, `city`. את `private-proof` רק אחרי העלאת תמונה אחת → דיווח → אתה רואה אותה. את `billing` רק אחרי תשלום sandbox מלא.

## 13. מתזמן לשלב 2 (אחרי §5)
המתזמן של §5 צריך להיות מותקן קודם. בלי §13 הכול עובד, אבל רק בלחיצה ("הפעלה עכשיו").
1. **אוטומציות ויעדים (R58 tick):** כתוב לי "להוסיף tick". אני מריץ את `backend/unified/tools/r58/scheduler_template.sql`: הוא מוסיף `gm_r58_tick(50)` לאותה עבודת cron (בלי עבודה חדשה, בלי HTTP, בלי סוד). ביטול: שורת ה-Rollback בסוף הקובץ.
2. **מחיקת תמונות ישנות (R59 retention):** פעם ביום קריאה ל-campaign-proof עם הכותרות `x-proof-action: retention` ו-`x-retention-key` (הערך של `GIVEMITZ_PROOF_RETENTION_KEY`). כתוב לי "retention"; אני מכין עבודה כבויה ומבקש אישור להפעלה.
3. **ניקוי יומן MCP (R66):** `gm_r66_mcp_cleanup` פעם ביום (קריאות 180 יום, טיוטות שהוחלט עליהן 90 יום). אותו נוהל.

## 14. הגדרות נוספות
1. **מגבלות שימוש (R62):** לא חובה. אופציונלי: סוד `GIVEMITZ_RATE_LIMIT_SECRET` (40 תווים אקראיים). מתג חירום: `GIVEMITZ_R62_RATE_LIMIT=off` (או `memory`). אם Supabase לא שולח את כתובת ה-IP: `GIVEMITZ_CLIENT_IP_HEADER`. שינוי מספרים בלי פריסה: `UPDATE gm_r62_rate_rules SET capacity=…, refill_per_min=…` (אני מריץ, באישורך), מעקב: `SELECT gm_r62_rate_stats()`.
2. **מבצע עירוני:** על snapshot-publisher להגדיר `GIVEMITZ_CITY_SNAPSHOTS_ENABLED=1`. בלעדיו הלוח העירוני והתג לא מתפרסמים.
3. **מחולל AI:** נשאר כבוי. אם תחליט להפעיל: ספק, `GIVEMITZ_GENERATOR_AI_ENABLED`, `_URL`, `_KEY`, ומכסה `GIVEMITZ_GENERATOR_AI_DAILY_LIMIT` (ברירת מחדל 20).
4. **Claude דרך MCP:** הכול ב-§10.
5. **אחסון:** להעלות את `dist`/`dist-staging` ל-Cloudflare Pages, כדי שקובץ `_headers` (CSP וכותרות אבטחה) יחול. דפי הנחיתה צריכים `VITE_GM_PUBLIC_ORIGIN`.
6. **גיבוי:** `docs/BACKUP_RESTORE_HE.md` (שבועי + לכל קמפיין).

## 15. פונטים ורישיונות
1. **Polin:** להעתיק 10 קבצים לתיקייה `src/assets/fonts/polin/` (סיומת otf, ttf, woff או woff2): `Polin-Extralight`, `Polin-Light`, `Polin-Regular`, `Polin-Medium`, `Polin-Semibold`, `Polin-Bold`, `Polin-Extrabold`, `Polin-Black`, `Polin-CondensedBold`, `Polin-CondensedBlack`. התיקייה לא נכנסת לגיט. הבילד יוצר מהם subset לבד. בלי הקבצים הטקסט ב-Heebo.
2. **החלטה (Polin):** הקבצים הם רישיון ניסיון בלבד. לקנות רישיון web לפני עלייה לאוויר.
3. **החלטה (Bingo):** הלוגו ב-Bingo הוחזר לפי בקשתך, אבל אין בריפו רישיון מתועד (בקובץ כתוב "Commercial License"). להשאיר רק אם יש לך רישיון. אחרת אני מחזיר את הלוגו ל-Heebo.
