# GiveMitz — הנדאוף למנהל הפיתוח הבא
תאריך: 26.11.2026 | בסיס: S50 + R2 | מצב: STAGING DEPLOYED / COMMERCIAL NO GO

## 1. תפקיד, חזון וכללי עבודה
אתה מחליף את מנהל הפיתוח והאינטגרציה הקודם. GiveMitz היא פלטפורמת SaaS רב-ארגונית לקמפיינים של מעשים טובים, לימוד, מצוות והתנדבות לבתי ספר, תנועות נוער, קהילות וארגונים. הקמה תוך דקות, חוויית קמפיין שמחה ותחרותית, משימות, דירוגים, קבוצות, ניקוד, פרסים, הגרלות, טיימרים, עדכוני פעילות אמיתית, דשבורד ניהול, Studio ליצירת פליירים, עוזר AI, Control למפעיל. ההשראה היא קמפיין סיירת עם כלביא; לא לשכפל בעיות אבטחה של מערכת הדמו הישנה. המפרט המקורי מצורף כבסיס דרישות, לא כתמונת מצב עדכנית.

המשתמש מבקש לסיים את המוצר ולא לפתוח סבבי הרחבה מיותרים. עשה פיתוח אמיתי רק כשיש פער ממשי, ולא בדיקות קוסמטיות. הפרונט מפותח אצל Claude בנפרד. לא נמצא מקור הפרונט העדכני בצ'אט הקודם; אל תחליף אותו בדמו. העדף בדיקות מקומיות ללא תשלום במחשב המשתמש; Work מתאים לפיתוח מהותי ולא לבזבוז מכסה על בדיקות שניתן להריץ בחינם. אל תבטיח עבודה עתידית ברקע. אל תבקש שוב מידע שכבר נמסר. אל תכריז PASS או GO בלי ראיות. סודות רק ב-Dashboard / Vault, לא בצ'אט, ZIP, לוגים, פרונט או Git. אין פריסה/חיוב מסחרי, ספק AI חי בתשלום או שינוי הרסני ללא תיאום ואימות. בשלב הנוכחי המשתמש בחר לדחות את הזנת סודות R2; כבד זאת.

## 2. מקור מחייב וראיות
- `GiveMitz_S50_R2_STAGING_SOURCE.zip` — המקור המאוחד העדכני ביותר שהועבר; SHA256 `f02e051910da8112bced790a4540d9466e0e515ede4a795e067d9dfe44e82848`. ב-26.11 אומתו 212/212 רשומות `source/SHA256SUMS.txt` מתוך החבילה, לא בוצעה פריסה חדשה בסבב ההנדאוף. כולל קוד, מיגרציות, רכיבי אינטגרציה, בדיקות, evidence ומסמכים.
- `GiveMitz_MCP_activation_patch.zip` — תיקון consent נפרד, SHA256 `e8cae7067f05351463558aa65d27ba633da6bc6887fed9427ef1073653c53a0c`. אינו חלק מהפרונט החי, ולא הוטמע בתוך חבילת R2. קרא את README ואת 6 בדיקות היחידה.
- בסיס S50 לפני R2: SHA256 `f303eab66b7ba9b87c127459b1eafa8a22a46a6e35522ec3b23856b987603d4e` (אין צורך לחזור אליו). אל תפרוס מחדש `expansion/`, שם מועמדים היסטוריים. אין מאגר GitHub מזוהה של GiveMitz בחיבור שנבדק בעבר; לא להמציא מאגר או PR. יש לברר מיקום מקור Claude רק אם נדרש ואינו זמין.
- קרא תחילה `source/docs/S50_FINAL_HANDOFF_HE.md`, `source/docs/R2_PUBLIC_MEDIA_HANDOFF_HE.md`, `source/docs/S39–S49_*`, `source/evidence/r2_cloud_readback.txt`, `source/evidence/r2_regression.log`, `source/evidence/s50_node_final.log` ואת README של MCP. המפרט ההיסטורי S37 נותן חזון ודרישות, לא סטטוס.

## 3. Supabase — מצב ענן אחרון מאומת
Project: givemitz-staging, ref `npzqmbtnmmdonupjpvlz`, URL `https://npzqmbtnmmdonupjpvlz.supabase.co`, PG17.12. Dashboard: https://supabase.com/dashboard/project/npzqmbtnmmdonupjpvlz . המפתח הציבורי יש לשלוף דרך get_publishable_keys, ללא שימוש במפתח service role בפרונט.

בפריסה האחרונה: 46 migrations, האחרונה `20261125111527_r2_public_brand_media` (SHA256 `a6ab90a1d46f312813f8125a51803ca0bb6d636da19d17136a75d44e49d4d23b`). קוד שבע פונקציות:
| Edge | גרסה | תפקיד |
|---|---:|---|
| campaign-api | 23 | API קמפיינים, פרופילים, משימות, דיווחים, הרשאות ועוד |
| snapshot-publisher | 14 | פרסום snapshots ציבוריים |
| grow-make-billing | 3 | סליקה sandbox |
| campaign-workspace | 6 | ניהול צוות, Coach, Control, Studio והודעות |
| studio-editor | 2 | מסמכי עיצוב פרטיים ומיתוג |
| givemitz-mcp | 1 | MCP קריאה וטיוטות, כבוי עד הפעלה |
| campaign-media | 1 | העלאה מאומתת ל-R2 ציבורי |

`campaign-media`: index SHA256 `fb7948ffcd11718b98bdee2aa344466a911d582a40f9eaae0364896b65f299f5`, core SHA256 `62817eab4a3518f1f4bfcdd2b8a4f01782d2ae6a037937e8b240e3ddeacd6f2d`, bundle `ef75fde76cc5950f09ed09d1e63c3373a3250ebcdf9a7421d175a7f7eb614b1a`. יתר הגיבובים במניפסט וב-evidence. מיגרציית S50 לפני R2: `20261124161507_s50_mcp_delegated_read_boundary`, SHA256 `5586838a923fa87747b356e8e73ce0df6fb2c98a00145cbabf3a023bd4b0c5d9`.

ראיות: 213/213 Node (202 S50 + 11 R2), QA PG17 rollback לפני ואחרי R2 (אפס משתמשים ורשומות מדיה לאחר הבדיקה), HTTP 403 ללא Origin מורשה. 38 ממצאי INFO RLS enabled no policy, ללא WARN/ERROR בתוצאת security advisor שנבדקה; חסימת גישה ישירה מכוונת, אין להניח ש-RLS מגן על service_role. S50 ארבע בדיקות דפדפן על מתאמים מדומים (editor, brand, assistant, management); רגרסיה legacy 384 היסטורית לא הורצה מחדש על S50/R2. אין מסע חי מלא או הוכחת עומס. אין לקוחות/עסקאות/AI חי שנבדקו. יש לאמת מחדש read-only את הענן לפני שינוי; מצב עשוי להשתנות. לקרוא skill Supabase כשזמין. מחבר Supabase הקודם אפשר SQL, migrations, Edge deploy/readback, לא Auth config ולא Edge secrets. אין גישה ניהולית ל-Cloudflare; בחיפוש plugin לא נמצא חיבור R2. המשתמש מבצע הגדרות ידנית.

## 4. Cloudflare R2 — מה בוצע ומה נשאר
המשתמש יצר בפועל שני Buckets ב-Standard, Automatic Eastern Europe. Account ID: `143225636d88bb346b661c75825dfc40`.
- `givemitz-public-media` — S3 endpoint `https://143225636d88bb346b661c75825dfc40.r2.cloudflarestorage.com/givemitz-public-media`.
- `givemitz-private-media` — S3 endpoint `https://143225636d88bb346b661c75825dfc40.r2.cloudflarestorage.com/givemitz-private-media`. Public Development URL כבוי, ללא Custom Domain לפי צילום מסך, CORS לא הוגדר. להשאיר פרטי.
- Public Development URL שהמשתמש מסר: `https://pub-0905eaaa0c12489f85311f4104b950f8.r2.dev`. חובה לוודא ששייך לציבורי בלבד; r2.dev מיועד לבדיקות ולא CDN מסחרי. אין דומיין מדיה או פרונט סופי ידוע.
- המשתמש יצר API Token עם Object Read & Write, specific buckets בלבד, שני השמות הנ"ל; נאמר לשמור Access Key ID ו-Secret Access Key. המשתמש אישר "סגור". לא נמסרו ערכי המפתח, והזנת סודות ל-Supabase נדחתה. המלצה להפריד מפתחות ציבורי/פרטי בעת הקשחת ייצור ולסובב אותם, בלי לפגוע בחיבור הקיים.

כאשר המשתמש חוזר להגדרות, Edge Functions > Secrets: https://supabase.com/dashboard/project/npzqmbtnmmdonupjpvlz/functions/secrets .
| שם | ערך |
|---|---|
| GIVEMITZ_R2_ACCOUNT_ID | 143225636d88bb346b661c75825dfc40 |
| GIVEMITZ_R2_PUBLIC_BUCKET | givemitz-public-media |
| GIVEMITZ_R2_PRIVATE_BUCKET | givemitz-private-media (עתידי; הקוד הציבורי לא קורא אותו) |
| GIVEMITZ_R2_PUBLIC_ORIGIN | https://pub-0905eaaa0c12489f85311f4104b950f8.r2.dev |
| GIVEMITZ_R2_ACCESS_KEY_ID | המשתמש מזין בעצמו |
| GIVEMITZ_R2_SECRET_ACCESS_KEY | המשתמש מזין בעצמו |
| GIVEMITZ_R2_ENABLED | false עד מוכנות; true רק בבדיקת staging מבוקרת |
| GIVEMITZ_ALLOWED_ORIGINS | רשימת origins מדויקים; לשמור קיימים ולהוסיף את הפרונט כשיהיה זמין |

**דיוק חשוב:** החיבור הפרוס כרגע *אינו העלאה ישירה מהדפדפן ל-R2*. `integration/campaign-media-client.mjs` שולח קובץ ל-Edge מאומת, הבקאנד שולח signed PUT ל-R2. זה שומר שליטה על הגודל וההרשאות. מגבלות לוגו 512KiB, שער 2MiB, 60 הקצאות לבעלים ב-24h, 200 לקמפיין, 3 ניסיונות כתיבה להקצאה פתוחה; מזהה UUID קבוע לכל ניסיון חוזר עם אותם בתים; SHA256 ובעלות. `admin-update-campaign` שומר `logo_url/cover_url` עם expected_version. השרת בודק חתימת תמונה בסיסית ולא מפענח תמונה מלאה; נדרשים decode, מגבלת ממדים/פיקסלים, ניקוי metadata, מדיניות קבצים יתומים/מחיקה ו-purge, דחיסה בצד לקוח, lazy load ומדידת זמן. אין PUT/GET חי מול Cloudflare. אין צורך ב-CORS ל-PUT server-to-server; GET CORS לקנבס לפי צורך. אין לבצע fallback שקט במקרה כשל. מדיה קיימת ב-Supabase לא נמחקה.

### דרישה חדשה מפורשת: תמונה כהוכחת ביצוע משימה
המשתמש רוצה שמשתתף, למשל תלמיד שהכין שיעורי בית, יוכל לצלם ולצרף תמונה. הוצגה אפשרות ברמת משימה: דיווח רגיל, תמונה אופציונלית, תמונה חובה. מסלול ניהול: צפייה בהוכחה, אישור/דחייה, ניקוד רק לפי חוקי השרת. **עדיין לא מומש R2 פרטי עבור משימות**. אין להציג כיכולת מוכנה. קודם לבדוק סכמת submissions, auth של פרופילים/participant credentials, scopes של מנהלים/מדריכים, תהליכי אישור קיימים; לא ליצור מנגנון הרשאות מקביל. לממש מסע אנכי סגור: schema/default/backward compatibility, שריון העלאה לתפקיד/משתתף/קמפיין/משימה, TTL ומכסות, אימות קובץ בשרת, finalize לפי אובייקט שבאמת אומת, שיוך אטומי לדיווח, חסימת תמונה זרה/מזהה חוזר/מעבר קבוצה/קמפיין, איסור מסירת private key ללקוח, GET מורשה בלבד עם URL זמני קצר או פרוקסי, no public snapshots/AI/MCP/analytics/logs, ביטול הרשאות ומחיקה מבוקרת. דרישות פרטיות קטינים: להסיר EXIF/GPS, לא לבקש צילום פנים או מידע עודף, מדיניות שמירה/מחיקה מוסכמת, למנוע פרסום תמונות בהודעות פעילות, לדאוג לניהול ותלונות. אין להפעיל lifecycle שמוחק ראיות פעילות ללא מדיניות. אם עוברים להעלאה ישירה עם presigned PUT, להבטיח גודל/סוג/נתיב, מניעת overwrite, אימות בפועל והסגר לפני commit; CORS אינו הרשאה. לא לפתוח את ה-Bucket הפרטי לציבור. בדוק גם כשלי העלאה, רשת איטית, ניסיון חוזר, דחיסה, העלאות מקבילות. תמונות Studio נשארו במנגנון מסמכים פרטיים, לא לעבור לציבורי. מסלול הפרטי צריך להיכלל בחבילת ההשקה, בלי לפתוח סבב פיצ'רים שאינו קשור.

## 5. MCP — מצב הפעלה ודרישות
URL `https://npzqmbtnmmdonupjpvlz.supabase.co/functions/v1/givemitz-mcp`. 3 פעולות: list_campaigns, campaign_summary, draft_message. קריאה מצומצמת וטיוטות בלבד, ללא שליחה/פעולות כתיבה/חיוב. בדיקות session, consent, client_id, scope קמפיין וקבוצה, השעיה, audience מדויק. משתמש רגיל אינו יכול לנצל טוקן OAuth לניהול או סליקה. לפני שינוי ידני נמדדו discovery 404 feature_disabled ו-resource 503. המשתמש לאחר מכן הציג צילום מסך שבו Enable OAuth Server ירוק ו-Authorization Path `/oauth/consent`; Site URL עדיין `http://localhost:3000`. אין אישור readback חדש של ההגדרה; צריך לוודא שנשמרה. המשתמש אמר שאין עדיין כתובת פרונט. אין לקוחות OAuth שנרשמו או token exchange אמיתי שהוכח.

לאחר פריסת Claude/Lovable: להגדיר Site URL HTTPS מדויק, להטמיע consent patch בנתיב ולשלב כניסה קיימת, רישום לקוחות עם redirect URI אמיתי, לאפשר רק לקוחות מאושרים, DCR כבוי עד תמיכה בטוחה (אם Claude דורש DCR, זו התאמת קוד אמיתית ולא toggle עיוור). לבדוק access-token hook לפי צורך ל-aud הייעודי; לא לשנות aud של כניסה רגילה ולא להחליש אימות. `GIVEMITZ_MCP_RESOURCE`, `GIVEMITZ_MCP_CLIENT_IDS`, `GIVEMITZ_MCP_ALLOWED_ORIGINS`, `GIVEMITZ_MCP_ENABLED=false` עד מוכנות. אמת discovery, metadata, initialize/list/call, revoke/refresh, cross-tenant והפרדת API. הוסף במסכי הפרונט אזור "חיבור לעוזרי AI" עם העתקת URL, הוראות חיבור וביטול. חיבור בלחיצה יחידה וזמינות לפי תוכנית Claude/ChatGPT תלויים בתמיכת ספק; לא להבטיח אותם. אין לחשוף Supabase developer MCP ללקוחות.

## 6. סליקה — החלטה פתוחה
המשתמש כבר בעל חשבון Grow עם עמודי תשלום קבועים ו-Webhook. מסר שלא ניתן לשלוט בסכום בעמודים הקיימים. אין אישור שיש Make; המשתמש בחר לדחות את הדיון בסליקה. לא ליצור מנוי חדש או לשנות חשבון Grow בלי אישור. מסלול הבקאנד הפרוס `grow-make-billing` v3 הוא sandbox בלבד, לא מסלול ייצור. `create-checkout` מכין הזמנה עם מחיר שרת, מזהה request, link, אחר כך `verified-payment` עם HMAC SHA256, timestamp 300s, אימות טרי מול Grow על ידי Make, matching מזהה/סכום/מטבע, transaction unique, `gm_accept_grow_payment` ואז `gm_apply_verified_order` idempotent. קרא S40/S46, קוד ומסמכים, לא לעקוף חתימה. אפשרות חיבור ישיר ללא Make מותנית ביכולת שיוך מזהה הזמנה ייחודי ואימות מאובטח מול Grow. עמודים קבועים לא מאפשרים שינוי מחיר והנחה דינמיים דרך Control בלי מנגנון נוסף. שלושה עמודים אפשריים 249/349/100 ₪ אם התכונות מתאימות; לא לשייך תשלום לפי סכום או טלפון בלבד. נדרשים חוזה ספק, sandbox אמיתי, התאמת production, ביטולים/החזרים/מסמכים/פיוס, ניסיונות חוזרים ועסקה שלא תפעיל קמפיין זר. מחירים: חינם 10/72h, רגיל 249 ₪/80/30d, מורחב 349 ₪/350/30d, שדרוג 100 ₪ (שומר deadline), מחירונים והנחות ב-Control. לא לגבות בפועל לפני אישור.

## 7. פרונט, Studio, AI ותשתיות
למשתמש מנוי Lovable קיים; יעד אפשרי לאחסון פרונט ללא Vercel נוסף, בכפוף לתאימות הקוד ולמכסות. אין כתובת פרונט עדיין; אל תמציא. בדוק דרך Claude את המקור, framework, חוזה API ודרך הפריסה. לא להעביר בקאנד ל-Lovable Cloud או לייצר DB נוסף. `integration/workspace-client.mjs` מתחבר ל-Supabase URL, publishableKey ו-getAccessToken מה-session; `management.mjs`/CSS: mountControl, mountTeam, mountInviteAcceptance; `studio-editor-host.mjs`: createStudioEditorHost לפני `studio/editor.html`/editor-ui; `campaign-assistant.mjs` ו-CSS: mountCampaignAssistant. נדרשים auth אמיתי, RTL, 390/768/1440, נגישות, מסכים מותאמים וזרימות חיוב/צוות/Control. מיתוג, שמירה, עריכה, undo/redo, פורמטים ונתוני קמפיין מאומתים ב-Studio. פונטים מורשים להטמעה בנפרד (tools/prepare_studio_font.py, רישיון/gibuv/path); לא להפיץ קבצי פונט שלא אושרו. AI ספק אמיתי/מכסות/תקציב/הגבלות — עדיין לא הוגדרו; fallback דטרמיניסטי, ללא PII לספק. יש לבדוק גם האם כל דרישות Control המסחריות קיימות, למשל החזרים, קופונים, השעיה/הסרה ומגבלות כספיות. לא לטעון שכל הדרישות סגורות ללא ראיות.

## 8. קיבולת וקבלה מסחרית
40 קמפיינים במקביל יעד קבלה ראשוני: 3,200 משתתפים אם כולם רגילים, 14,000 אם כולם מורחבים; מספר חשבונות אינו מספר בו-זמניים. אין קיבולת מוכחת. הארכיטקטורה רב-קמפיינית, snapshots ציבוריים אמורים לצמצם פניות ל-DB; יש להפעיל/לאמת publisher, Vault, Cron, origin, storage, Turnstile, TLS, ניטור, גיבוי/שחזור ו-MFA operator. בדוק שה-public reads אינם מבצעים חישוב כבד/קריאה פרטית. עומסים מדורגים במחשב המשתמש: 100→500→1000→3000 (5000 יעד שאפתני היסטורי), traffic mix, bursts, submit/approve, תמונות, snapshot freshness, latency p50/p95/p99, שיעור שגיאות, DB/CPU/IO, עלות ספק. לא לבצע load ענן כבד בלי אישור ותקציב. עלויות Lovable שכבר משולם, Supabase, R2, Grow, AI, מיילים ומכסות: הערכות קודמות אינן מדידה. אמת מחירון נוכחי לפני החלטה.

## 9. סדר עבודה מעשי לצ'אט הבא
1. אמת חבילת מקור ומניפסט ו-read-only מצב ענן. קרא מפרט/מסמכים; רשום delta, לא חזרה ל-S37.
2. סגור את פער התמונות הפרטיות כהוכחת משימות על בסיס קיים; ניתן לבצע קוד ובדיקות ללא מפתחות R2 אמיתיים, לשמור כבוי. עדכן פרונט contract והנדאוף Claude. אם אין יכולת קוד/פריסה, אמור במדויק מה חסר והפק קוד ובדיקות שאפשר, בלי המצאת תוצאה.
3. תאם עם Claude את המקור העדכני, שלב את כל המתאמים, מסך MCP, מדיה, עוזר, Studio ו-Control; פרוס staging רק לפי מקור מאומת. אל תבקש מהמשתמש לחזור על הגדרות שכבר עשה.
4. כשהמשתמש מוכן, הזן סודות באמצעותו בלבד, אמת R2, OAuth, תשלומים, AI, דומיין, auth, MFA, publisher ו-Turnstile. אין לעקוף חסמים בכיבוי אימות. הקפד על בדיקות חיוב sandbox וללא מידע אמיתי של קטינים.
5. הרץ מסע מלא owner→campaign→missions→free→participant→submission/photo→review→score once→leaderboard/snapshot→upgrade, team scopes, rollback/restore, race/negative tests, ואז בדיקות עומס מאושרות. בדוק mobile/RTL. דווח PASS רק עם לוגים ואימות readback.
6. החלטת GO רק אחרי כל שערי הקבלה. דווח בדיוק מה קיים, נפרס, נבדק, לא נבדק, חסום ומי אחראי. אין אחוזי מוכנות מומצאים. עדכן קוד מקור ומניפסט, לא עוד סבב תכנון לשמו.
