# R14 — חוזה חיבור מרכזי לפרונט

בסיס R13 מאומת. אין שינוי ב-46 המיגרציות או בארבעת מועמדי SQL, אין פריסה, אין סודות ואין הפעלת ספק. `unified/integration/product-runtime.mjs` הוא מודול composition root חדש. המודולים הישנים אינם מוחלפים; אין ליצור מנוע/DB נוסף. מקור Claude לא הועבר, לכן הקוד כאן הוא מתאם לשילוב בפרונט הקיים ולא הפרונט עצמו.

## שימוש

```js
import {createProductRuntime} from './integration/product-runtime.mjs';
const runtime = createProductRuntime({
  projectUrl, publishableKey,
  readSession: () => currentVerifiedSession(),
  confirmExport: async (doc, freshDraft) => showExportReview(doc, freshDraft)
});
// currentVerifiedSession() מחזיר null או {userId, sessionId, accessToken}.
// sessionId הוא session_id של סשן Supabase הקיים, לא UUID חדש בכל refresh.
// אין לבצע getUser ברשת בכל קריאה; להשתמש במצב ה-auth של המארח.
const account = runtime.openAccount({userId, sessionId});
const campaign = account.openCampaign(campaignId);
const dashboard = await campaign.api.dashboard();
const variants = await campaign.studio.generate('achievement', 'square');
// בתצוגה מהירה ובמתקדמת משתמשים באותו host ומודל מסמך.
const unsubscribe = runtime.subscribePublic(slug, state => renderPublic(state));
// unmount: unsubscribe();
```

`account.api` הוא WorkspaceClient קשור לסשן, מיועד לדפי החשבון/Control; לא ראיה לסמכות Control. כל הרשאה נבדקת בשרת. `campaign.api` מיועד למסכים של קמפיין נבחר: dashboard, teamList/teamUpdate/invite/revoke, queue, participants, missions, coach/coachComplete, assets, messageOptions, studioMessage, studioPublicationOptions, studioDraft, ownerPrices; המתאם מציב campaignId, ולכן **לא** להעביר אותו שוב. `campaign.api.workspace(action,fields)` ו-`campaign.api.campaign(action,fields)` כופים campaign_id; אין להעביר run/profile שרירותיים כתחליף לאימות שרת. `campaign.studioV1` לשימור מסלול v1; `campaign.studio` ל-v2. מתאמי תצוגה ישנים המקבלים client,campaignId צריכים account.api או מתאם מפורש; אין להעביר את campaign.api כתחליף ישיר לחתימה הישנה.

החלפת קמפיין פותחת scope חדש וסוגרת את הקודם; החלפת חשבון/סשן סוגרת את כל ההקשרים של החשבון. יש לקרוא resetAccount באירוע logout/שינוי auth ולהסיר תצוגה ישנה מיידית. רענון token באותו session_id מותר. תשובות מאוחרות נפסלות ב-fence, גם אם fetch מדומה מתעלם מ-AbortSignal. ביטול בקשה אינו rollback של כתיבה שהגיעה לשרת. אחרי מעבר לא לבצע פעולה חלופית אוטומטית; לקרוא מחדש מצב. ה-fence הוא מנגנון UX ובידוד, לא גבול הרשאה ולא תחליף לשרת. readSession נבדק לפני ואחרי בקשה, ללא בקשת אימות רשת נוספת אם המארח מספק cache מקומי. אל תציג token, session_id או payload בדיווח שגיאות.

## משתתפים ודיווח

```js
const p = runtime.openParticipant({campaignId,runId,profileId,deviceToken});
const requestId = crypto.randomUUID();
p.enqueue({missionId, requestId, quantity:1, answers:{}});
const results = await p.flush();
// accepted הוא קליטת דיווח, לא אישור או ניקוד.
// retry: הצג אי-ודאות; flush נוסף רק בעקבות פעולה מפורשת, עם אותו UUID.
// acknowledge(requestId) רק עבור terminal, אחרי הצגת התוצאה.
const page = await p.history({limit:30});
```

הקשר משתתף אינו משתמש בטוקן חשבון. שינוי participant עם תור לא מוכרע חסום ב-REPORT_UNCONFIRMED. היסטוריית הדיווחים נקראת לפי campaign/profile והטוקן המדויק. היא כוללת את כלל הריצות של הפרופיל באותו קמפיין, לכן לא להסיק אי-קיום דיווח מעמוד יחיד ולא לסמן ACK אוטומטי לפי התאמה חלקית. יש להציג סטטוס שרת. retry מפורש עם UUID קיים הוא מסלול הטיפול הרגיל. resetParticipant דורש confirmed:true אם קיים תור לא מוכרע; רק לאחר אזהרה מפורשת או החלפת credential כפויה, ובמעבר משתמש יש למחוק את המידע הישן. dispose() סוגר הכל. אין אחסון מתמשך של תמונה או credential, אין הבטחה להתאוששות אחרי סגירת דפדפן. בעת recovery נדרש לקרוא היסטוריה ולא ליצור UUID חדש אוטומטית.

## שערי יכולת

`candidateCapabilities` מקפיא proof, studioV2Save, styleLibrary, milestones, publicMedia, billingLive, mcpLive, aiLive ל-false. אין להציג אותם כפעילים או להדליק באמצעות localStorage/URL. גם API ישירים דרך המודולים הישנים כפופים למגבלות הפריסה והשרת. זהו חוזה UX של המועמד, לא דגל הרשאה סמכותי. v1 save קיים בשרת; v2 save חסום. תצוגת הציבור עשויה להחזיר unavailable כי Cron לא מופעל; אין fallback ל-DB. יצירה רגילה נשארת מקומית. public media/R2 והסליקה לא הופעלו. אל להעתיק פונטים לא מאומתים או להציג אותם כמותקנים. קוד ההפעלה החדש ייכתב רק אחרי קבלת PG17/Edge ו-readback.

## בדיקות

12 בדיקות R14 עם transport מדומה: origin/key, scope כפוי, תוצאות מאוחרות, auth refresh, שינוי auth לפני/אחרי בקשה, gates, דיווח scoped, retry עם UUID, היסטוריה, logout בעת בקשה וסגירת root. 330/330 בדיקות מקור מאוחד ו-6/6 MCP consent. לא בדיקת דפדפן של פרונט Claude, לא קבלת PostgreSQL, לא עומס ולא deploy. השלב הבא: חיבור אמיתי של Claude או המשך סגירת קוד תשתיות בלי הרצות מחשב, לפי המשתמש.
