# S49 — מחולל הודעות והדרך לקמפיין מוצלח
מקור: S48, תוספת S49 נפרסה ל־staging. 44 מיגרציות; campaign-workspace v5. עיין ב־evidence/s49_deployed_readback.txt.

## חיבור פרונט
- ייבא `createWorkspaceClient` מ־`integration/workspace-client.mjs` עם token אמיתי של המשתמש, origin ודומיין מוגדרים; אין service_role בפרונט.
- ייבא `mountCampaignAssistant` מ־`integration/campaign-assistant.mjs` ואת CSS התואם. הפעל `mountCampaignAssistant(container,{client,campaignId,onAction})`. `onAction` מקבל `team` או `review-queue` לניווט במסכי הפרונט. `destroy` בעת החלפת קמפיין.
- `client.messageOptions(campaignId)` מחזיר `types`, `org_kind`, `group_scoped`, `ai_configured`. אין חיוב או שימוש במכסה בקריאה זו.
- `client.studioMessage(campaignId,type,{tone,length,emoji,ai,request_id})`: `tone=auto|warm|formal|energetic`, `length=short|normal|long`. `request_id` חובה ב-AI, UUID חדש לכל ניסיון מודע; אין retry אוטומטי. התשובה כוללת text, facts, headline, title, as_of, phase, group_scoped, generation, ai_status, requires_review. `MESSAGE_UNAVAILABLE` (409) — רענון, `LIMIT_OR_CONFLICT` — אפשר להציע תבנית ללא AI. אין שליחה אוטומטית. קישור לקמפיין יש להוסיף בפרונט רק מנתיב ציבורי אמיתי ומאומת; לא לספק למודל.
- 10 סוגים, 6 פרופילים. סגנון youth בלבד נובע מדוגמאות הסניף (studio/branch_examples.json); שאר הסגנונות הותאמו בנפרד. ה-AI בוחר 5 אינדקסים בינריים ממאגר משפטים: לא יצירה חופשית של עובדות; ההודעה המלאה מורכבת עם עובדות שרת. ספקים gemini/openai עם timeout וגבול פלט 128. עובדות/שמות לא נשלחים. מכסה קיימת משותפת למחולל הפליירים וההודעות, עם switch, plan cap, campaign cap, global daily cap. ניסיון שנשלח יכול לצרוך מכסה גם אם ספק נכשל, כדי למנוע ניצול לרעה. לא נבדקה חשבונית ספק בפועל.
- `coach` ו־`coachComplete` שומרים על החוזה הקיים ומוסיפים phase, recurring ו-action. משימות יומיות נמדדות בתאריך מקומי של הקמפיין; סטטוס יום קודם לא נחשב. ההמלצות מתחשבות באישור היום, תור ממתינים, משתתפים, יעד וזמן. מדריך מוגבל לקבוצה לא מקבל נתוני coach כלל-קמפייניים.

## שערי השקה
S49 backend ו־VM tests עברו, גם PostgreSQL rollback לפני/אחרי deploy. אין credentials של ספק AI ואין E2E עם ספק בפועל. לא בוצעה אינטגרציה בפרונט האמיתי. פונטים מורשים, auth/origin, Turnstile, Grow/Make, publisher cron, MCP/OAuth ומסע קמפיין מלא נשארים שערי קבלה. אין GO מסחרי. S50: MCP מאובטח ואינטגרציה סופית; אל תחליף את מקור S49 בגרסה מוקדמת.
