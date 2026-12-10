# GiveMitz S45 — מסירה לאחר פריסה

מקור S43 שוחזר מחבילה `GiveMitz_S43_DEPLOYED_WORKSPACE_AND_MCP_CANDIDATE.zip` SHA256 `15c2ec4e69889994a1fc135a405fafea46326580bd45324c6ce11686c6cd8699`. בעת אימות נמצא S44 כבר פרוס. מקור מיגרציה 39 ושני קובצי workspace v2 הוחזרו במדויק מהענן (SHA בראיות). S45 נבנה קדימה מעליהם. אין לפרוס שוב את קובצי `expansion/` או `candidate_migrations/` — רק `supabase/migrations/` הם היסטוריית הענן. S45 מיגרציה 40 ו-workspace v3 כבר פרוסים ב-staging. שאר ה-Edge לא שונו בסבב זה.

## אינטגרציה עם הפרונט של Claude
`integration/workspace-client.mjs` מספק מתאם API אמיתי. להזריק `getAccessToken` של ה-session הנוכחי, URL של Supabase, ומפתח publishable בלבד. אין להחליף את הפרונט הקיים בהדגמת Studio. אין לשמור טוקן במתאם. הנתיבים והפעולות הקודמים נשארים בתוקף.

### הרשאות
- בעלים: שליטה בקמפיין והצוות והסליקה. מנהל משנה: `read` חובה; `review`, `studio`, `coach`, `missions`, `participants` לפי החלטת הבעלים. שתי ההרשאות האחרונות מאפשרות עריכת משימות ושיוך משתתפים רק למנהל ללא הגבלת קבוצה. מנהל לא יכול לערוך את הרשאותיו או לבצע סליקה בשם הבעלים.
- מדריך: חייב קבוצה, יכול לקבל `read`, `review`, `studio`. לא מקבל הרשאות חוצות קבוצות. צופה: `read` בלבד, רואה מדדים מצטברים ומשימות אך לא דיווחים פרטיים או רשימת משתתפים.
- `team-update` שומר את חוזה S44: campaign_id,user_id,role,group_id,permissions[]. קודי שגיאה קיימים. שינוי מבטל הזמנות פתוחות לאותו אדם; ההרשאה נבדקת בפועל בכל פעולה.
- `team-dashboard` עם campaign_id: role, permissions, group_id, participants, pending, impact, points, status, starts_at, ends_at, id,name,slug.
- `team-missions` עם campaign_id: עד 100 משימות וחוזי העריכה. `team-participants` עם campaign_id ובחירה before_at/before_id: עד 50 רשומות id,alias,group_id,created_at; מחייב review או participants. `team-queue` מחייב review. התור משתמש בקבוצה הנוכחית, הניקוד בהיסטוריית ledger.
- עריכת משימה ושיוך משתתף באמצעות פעולות S41 הקיימות (`gm_save_mission_s39` ו-`gm_admin_assign_group`) עם הרשאות חדשות. זהות המבצע המקורית נרשמת ב-audit. לא מבוצעת impersonation.

### Control
MFA/AAL2 + חברות מפעיל נדרשים לכל פעולת Control. S44: `control-overview`, `control-campaigns-page`, `control-organizations-page`, `control-orders-page`, `control-audit-page`, `control-assets-page` (limit/offset), `control-setting` (גם studio_daily_limit), `control-asset-save` (font/tip/message עם גרסה). S45: `control-campaign` (campaign_id, פירוט מצב וזכאות/מכסה/הכנסות מאומתות/צוות/AI); `control-extend` (campaign_id,ends_at ISO,reason 5–300 תווים). הארכה רק בתוך זכאות paid קיימת, ללא יצירת תשלום מזויף. תידרש החלטת מוצר נפרדת להענקת חבילות חינם מעבר למכסה, קופונים ושינוי מחירים; לא קיימים כרגע.

### Studio
`integration/studio-session.mjs` מחבר את `studio-assets` ואת `studio-draft` למנוע Canvas. 8 משפחות, 5 פריסות, 8 פרסומים, שני פורמטים — 128 שילובים נבדקו בפועל ב-Chromium. אלו אינם 128 עיצובים מותאמים ידנית. `studio/font-registry.mjs` תואם לנכסי S44: font kind, spec.path תחת `/studio-fonts/`, SHA256, family, license, redistribution_approved. טעינת WOFF2 מאותו origin בלבד, ללא redirect, תקרת 2MB, בדיקת magic bytes ו-SHA, FontFace. אין קובצי פונטים מופצים. מומלץ לבחור Noto Sans Hebrew / Noto Serif Hebrew / Noto Rashi Hebrew בכפוף לרישיון ולהטמעה בפועל. ההדגמה משתמשת בפונטים מקומיים בלבד. רקע ולוגו יועברו כ-Image שכבר נטען בבטחה מאותו origin או CORS מורשה. יש לשמור על נתוני אמת; לא לערוך את מספרי ההישגים ידנית.

## ראיות
87/87 בדיקות Node (כולל בדיקות הרחבה קודמות), 382/382 רגרסיה legacy מותאמת, 128/128 ייצוא PNG, PG17 לפני ואחרי פריסה, readback SHA, HTTP 403, 31/31 RLS. אין טענה למוצר מסחרי מוכן.

## חסמים שנותרו
MCP עדיין מועמד (לא פרוס ולא מחובר ל-Claude/ChatGPT), OAuth token isolation בכל נקודות הכניסה הישנות, consent, רישום clients ובדיקות אמיתיות. AI אמיתי לא הופעל (ספק/מפתח/תקציב). חסרים operator bootstrap עם חשבון מאומת/MFA, Origins/Turnstile/Vault/Cron, Grow/Make sandbox, הטמעת פונטים ברישיון, מסכי Control/Studio/צוותים בפרונט האמיתי ובדיקות E2E מלאות. השלמת Control למחירים/הנחות/זכאויות מיוחדות/השעיות ומנוע הודעות מלא עדיין פתוחה. אין לבצע production deployment או חיוב אמיתי.
