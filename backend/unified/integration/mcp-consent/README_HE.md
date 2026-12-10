# GiveMitz MCP — השלמת הפעלה מעל S50

## מצב מאומת
- פרויקט staging: npzqmbtnmmdonupjpvlz.
- כתובת: https://npzqmbtnmmdonupjpvlz.supabase.co/functions/v1/givemitz-mcp
- OAuth discovery: HTTP 404, feature_disabled. Protected resource: HTTP 503, MCP not configured. אפס OAuth clients פעילים ואפס משתמשים.
- אין שינוי בהגדרות הענן או בפריסה בסבב זה. מחבר Supabase הזמין אינו מספק פעולת שינוי Auth config או Edge secrets.

## חיבור למסך הקיים
חבר oauth-consent.mjs אל הנתיב /oauth/consent בפרונט GiveMitz. השתמש בלקוח Supabase הקיים, לא ב-service_role. ודא שגרסת ה-SDK הנעולה בפרויקט כוללת auth.oauth ואת skipBrowserRedirect. העבר clients מתוך תצורת פרונט מאושרת, למשל מערך אובייקטים עם id, name, callbacks (כתובות HTTPS מדויקות הרשומות בספק), scopes (רק סקופים שאושרו בפועל). הרשימה צריכה להתאים לרשימה בצד השרת. אל תשתמש בכתובות דמה. מסך הכניסה הקיים חייב להחזיר לנתיב מקומי /oauth/consent עם authorization_id מקודד, בלי open redirect. אין להוסיף שירות כניסה מקביל. הרץ node --test oauth-consent.test.mjs (6 בדיקות יחידה עברו; אין בדיקת OAuth אמיתית או בדיקת DOM מלאה).

## הגדרות ענן
1. פתח https://supabase.com/dashboard/project/npzqmbtnmmdonupjpvlz. Authentication > OAuth Server: Enable OAuth 2.1. Authorization Path = /oauth/consent. ודא Site URL הוא כתובת HTTPS של הפרונט שבו המסך נפרס. אל תשנה Site URL קיים ללא בדיקת מסעות התחברות רגילים.
2. השאר Dynamic Client Registration כבוי במימוש S50. רשום ידנית את לקוח Claude/ChatGPT באמצעות callback המדויק שמוצג על ידי אותו לקוח. אם הלקוח דורש DCR בלבד, אין התאמה מוכחת למימוש allowlist הנוכחי; אין לפתוח DCR או לוותר על הרשאות בלי התאמת קוד ובדיקות.
3. ודא שמפתחות JWT תומכים בזרימת OAuth הנבחרת. בדוק access token אמיתי: aud חייב להיות כתובת ה-MCP המדויקת, client_id חייב להיות רשום, issuer חייב להיות https://npzqmbtnmmdonupjpvlz.supabase.co/auth/v1, וקיימים session_id ותוקף תקין. אם Supabase מנפיק aud=authenticated, נדרש Custom Access Token Hook מותאם רק ללקוחות MCP המאושרים (תוך שמירה על יתר claims ועל hook קיים). אין לשנות את ה-audience של כניסה רגילה או להחליש את בדיקת השרת. יש לבדוק גם התאמה ל-getUser ול-refresh אמיתי; לא אומת כיום.
4. Edge Functions > Secrets: הגדר GIVEMITZ_MCP_RESOURCE לכתובת ה-MCP לעיל, GIVEMITZ_MCP_CLIENT_IDS למזהים המאושרים מופרדים בפסיק, GIVEMITZ_MCP_ALLOWED_ORIGINS רק למקורות מדויקים אם הלקוח דורש Origin. אל תפעיל wildcard. GIVEMITZ_MCP_ENABLED=false עד שקיימים המסך, הלקוחות והגדרות OAuth. הפעל true רק בסביבת staging לצורך בדיקת החיבור בפועל, החזר false אם הבדיקה נכשלת.
5. בדוק OAuth discovery 200; resource metadata 200; קריאת MCP ללא אסימון 401; חיבור לקלוד ובחירת משתמש בדיקה מאומת; initialize/tools/list; list_campaigns, campaign_summary, draft_message; חסימת קמפיין זר; חסימת token ל-API ניהול/סליקה; ביטול consent, refresh וביטול צוות. אין הכרזה על GO בלי אלה.

מסמכים: https://supabase.com/docs/guides/auth/oauth-server/getting-started ; https://supabase.com/docs/guides/auth/oauth-server/token-security ; https://supabase.com/docs/reference/javascript/oauth-server-approveauthorization
