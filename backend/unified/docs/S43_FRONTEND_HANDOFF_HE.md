# GiveMitz S43 — מסירה משולבת ל־staging

## מקור מחייב
מיגרציה 38 `20261124074544_s43_workspace_team_control_studio`, SHA256 `523dc8a25451e454e92865b123c488941a3867d3c633993cd2f90b2a34eee4d2` נפרסה. ארבע פונקציות Edge: campaign-api v21, snapshot-publisher v14, grow-make-billing v1, campaign-workspace v1. אין לפרוס את SQL בתיקיית `expansion/` שוב; אלו עותקי מקור של המיגרציה המאוחדת. `expansion/mcp/` הוא קוד מועמד בלבד. כל מגבלות ההפעלה של S41 עדיין תקפות. פרונט Claude נפרד; אין להחליפו בפרונט הרגרסיה או בהדגמת Studio.

## API חדש
POST `https://npzqmbtnmmdonupjpvlz.supabase.co/functions/v1/campaign-workspace`, `Authorization: Bearer <JWT>`, `apikey` ציבורי, Origin מורשה, JSON. משתמש חייב מייל מאומת. ה־actor נלקח רק מ־JWT שנבדק ב־Auth; OAuth tokens אינם מותרים ב־workspace. Control מחייב AAL2 וגם חברות בטבלת gm_platform_operators. אל תשתמש ב־service_role מהדפדפן. כל השגיאות הן `{code,error}`.

| action | שדות | תשובה |
|---|---|---|
| my-campaigns | ללא campaign_id | רשימת קמפיינים שבהם המשתמש חבר צוות פעיל (הקמפיינים שבבעלותו נשארים ב־API הקיים) |
| team-list | campaign_id | staff, invites ללא hash |
| team-invite | campaign_id,email,role,group_id?,permissions[] | id,ok,invite_token (חד־פעמי) |
| team-accept | invite_token | campaign_id,role |
| team-revoke | campaign_id,user_id | id,ok |
| team-cancel-invite | campaign_id,invite_id | id,ok |
| team-scope | campaign_id | role,group_id |
| team-queue | campaign_id,before_at?,before_id? | מערך עד 50 דיווחים ממתינים, לפי scope; cursor הוא created_at,id של הרשומה האחרונה |
| coach | campaign_id | context,steps[] |
| coach-complete | campaign_id,task_key,completed | context,steps[] |
| studio-draft | campaign_id,type,ai?,request_id? | type,headline,title,primary,metrics,text,requires_review,generation |
| control-overview | ללא | ספירת קמפיינים, פעילים, ארגונים, verified_amount_agorot, pending_reports, settings |
| control-campaigns | ללא | עד 100 קמפיינים (גרסה ראשונית, ללא דפדוף) |
| control-setting | key,value | ok |

הרשאות צוות: manager, guide, viewer. permissions: read חובה, review, studio, coach לפי בחירת הבעלים. viewer רק read; guide חייב group_id. Coach חוצה קבוצות ולכן אינו זמין לצוות עם group_id. studio מקבל נתונים מצטברים בהיקף ההרשאה, ללא פרופילים או שמות. אישור ודחייה משתמשים בפעולות `approve-submission`, `reject-submission` ובפעולות batch הקיימות ב־campaign-api; מסד הנתונים מאמת את ה־scope ומתעד את המדריך בפועל. ניהול צוות, תשלום, עריכת משימות והגדרות הליבה נשארים לבעלים בלבד. כדי לשנות הרשאה בשלב זה, הזמנה חדשה מאומתת או ביטול גישה; UI לעריכה ישירה עדיין לא נבנה. הזמנה ידנית באמצעות קישור שמכיל token ב־fragment, לא query/log, ותקפה 48 שעות. שירות מייל לא חובר.

## Studio / Coach
- `studio/render.mjs`: renderFlyer(canvas,design,{theme,font,numberFont,background,logo,format}) מחזיר Blob PNG. 8 presets × 8 types; square 1080×1080, story 1080×1920. זה בסיס עיצובי, לא 64/120 עיצובים מותאמים ידנית. העברת assets רק לאחר בדיקת CORS; אין קבלת raw SVG/URL בלתי מבוקרת.
- `studio/demo.html`: הדגמה עם נתוני דוגמה בלבד. `branch_examples.json`: דוגמאות סניפיות מעובדות מהודעות המשתמש; כותרות few-shot מצומצמות הוטמעו במתאם AI. סגנון בית ספר וקהילה הם התאמות, לא דוגמאות היסטוריות מוכחות. דוגמאות הפליירים המקוריים: ספירה לאחור, הישגים, התקדמות באחוזים, אבן דרך של משתתפים; לא להעתיק את הלוגו או את נתוני קמפיין התרומות.
- AI כיום מייצר כותרת קצרה בלבד (Gemini או OpenAI); עובדות נוצרות בקוד דטרמיניסטי מתוך נתוני אמת. אין שליחה אוטומטית, אין API ליצירת תמונת AI. אין שליחת מידע אישי או נתוני קמפיין לספק. מכסה כוללת לקמפיין לפי plan + platform setting, reservation אטומי, חסימת replay, fallback אם אין ספק מוגדר. `studio_enabled` ברירת מחדל false, `studio_campaign_limit` ברירת מחדל 5, `studio_model` gemini/openai. ספק חייב להגדיר מפתח ומודל ב־Edge secrets דרך Dashboard (`GIVEMITZ_GEMINI_KEY/MODEL` או `GIVEMITZ_OPENAI_KEY/MODEL`). לא נבדק חיוב ספק אמיתי.
- Coach: checklist מותאם ל־org_kind ושלב, progress נשמר. לא מדובר במערכת ייעוץ מלאה עם ניתוח מגמות והודעות מתוזמנות; פרסום נשאר באישור המנהל.
- פונטים: ההדגמה משתמשת בפונטים מותקנים. עדיין צריך לבחור פונטים עבריים מורשים, להקים registry עם רישיון וגרסה, להעלות לאחסון מורשה, לטעון FontFace לפני render ולבדוק את ייצוא PNG בכל הפונטים. אין חבילת פונטים מסחריים כלולה.

## Control / MCP — חסמים לפני הפעלה מלאה
Control בסיסי בלבד: מדדים, רשימת קמפיינים, 3 הגדרות Studio עם audit; עדיין אין ניהול מחירים, זכאויות, הנחות, השעיות, עריכה רוחבית, תמיכה, ניהול תוכן ופונטים ומכסות גלובליות. אין bootstrap אוטומטי ואין משתמש operator כרגע; לאחר כניסה מאומתת, MFA והרשאה מפורשת באמצעות מנהל מסד הנתונים, אפשר להוסיף UUID מדויק ל־gm_platform_operators. אין לאפשר קידום עצמי או impersonation.

MCP מועמד (`expansion/mcp/`): 3 כלים לקריאה/טיוטה בלבד, resource-bound OAuth, allowlist client_id, expiry, issuer. לא נפרס. לפני OAuth 2.1: להגן על campaign-api, grow-make-billing וכל נקודת כניסה של owner מפני OAuth tokens; להוסיף consent route, token hook עם aud ייעודי, רישום clients, ביטול גישה ו־rate limits, בדיקות חיבור אמיתיות ל־Claude ו־ChatGPT. אין להפעיל OAuth לפני הסגירה. לא לשלוח מפתח service_role לכלי MCP או לקליינט.

## מצב מסירה
S43 staging deployed, commercial launch blocked. 34/34 workspace, 33/33 Edge קודמות, 382/382 רגרסיה, 5/5 MCP candidate, PG17 משולב לפני ואחרי פריסה, בדיקת HTTP 403 ומנוע PNG בדפדפן. פרטי SHA וראיות ב־evidence/s43_deployed_readback.txt. המשך מסע authenticated HTTP, הגדרת Origins/Turnstile/Vault/Cron/OAuth, Grow/Make sandbox, UI של Control וצוותים ו־Studio, תבניות מקצועיות ופונטים נבחרים, ורק אז release.
