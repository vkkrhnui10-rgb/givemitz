# GiveMitz S50 — מסירה סופית לסביבת staging

**מצב: מקור משולב ופרוס; אין אישור מסחרי.** לא נוצר משתמש/קמפיין אמיתי, לא הופעל חיוב, AI בתשלום או MCP חיצוני. אין צורך בסבב הרחבה נוסף כברירת מחדל; יש להשלים את שערי הקבלה והפערים המפורטים כאן לפני השקה.

## מקור ומצב ענן
בסיס S49 SHA256 `3070430e0b36a3c08c0b7aeadb2af2ba41e6e6954348ef032d14cbdddeb8f3de`. הפרויקט staging `npzqmbtnmmdonupjpvlz`. 45 מיגרציות, האחרונה `20261124161507_s50_mcp_delegated_read_boundary.sql`, SHA256 `5586838a923fa87747b356e8e73ce0df6fb2c98a00145cbabf3a023bd4b0c5d9`. שישה שירותים: campaign-api v23, grow-make-billing v3, campaign-workspace v6, studio-editor v2, snapshot-publisher v14, givemitz-mcp v1. קוד כל השירותים נבדק מול הענן, כולל readback של workspace v6. תיקיית supabase/migrations משקפת היסטוריה; לא לפרוס מחדש expansion/ (כוללת מועמדים היסטוריים).

## אינטגרציה לפרונט הקיים
לא נמצא מקור פרונט Claude עדכני בחשבון המחובר. אין להחליף את הפרונט בעמודי הדמו. `integration/workspace-client.mjs`: ליצור מתאם עם projectUrl, publishableKey ו-getAccessToken המוחזר מה-session הקיים (לא להכניס service role לדפדפן). `integration/management.mjs` + CSS: `mountControl(root,client)` למסלול מפעיל MFA; `mountTeam(root,client,campaignId,{groups})` לניהול צוות; `mountInviteAcceptance(root,client,onAccepted)` לקבלת קוד חד-פעמי לאחר התחברות. הרשאות נבדקות בצד השרת, לא לפי תצוגה. `ownedCampaigns()` מחזיר מעטפת campaigns; `myCampaigns()` רשימת שיוכי צוות. חבר את מסכי המשימות, הדיווחים, ההגרלות, המשתתפים והתשלום הקיימים לפי החוזים S39–S49. ממשקי הניהול החדשים בסיסיים, נבדקו במתאם דמה ולא החליפו את הפרונט המקורי. הטמעת consent UI וזרימת OAuth בפועל עדיין חסרות.

Studio: העורך ב-studio/editor.html, התקן את createStudioEditorHost לפני טעינת editor-ui.mjs; העבר client, campaignId, userId; העורך מקבל סוגי פרסום זמינים בהתאם לשלב, עובדות מהשרת, רענון לפני ייצוא ואישור אנושי, וסימון בלתי ניתן להסרה של נתוני קבוצה. עריכת טקסט חופשי עדיין דורשת בדיקת המנהל לפני שיתוף. המיתוג נשמר ברמת קמפיין; חבר את assistant מהמודול campaign-assistant.mjs לפי S49. הפונטים המורשים אינם מופצים בחבילה; יש להתקין קבצים ברישיון ולהגדיר מזהים/גיבוב/נתיב. דמו standalone הוא נתוני דמה בלבד.

## MCP
שרת קריאה בלבד: list_campaigns, campaign_summary, draft_message (שמות מדויקים בקובץ core.mjs). אין שליחה, אין תשלום, אין גישה ישירה ל-DB. כל פעולה בודקת session, client, consent, הרשאת קמפיין וקבוצה והשעיה. כניסה רגילה לא משתמשת בטוקני OAuth. נקודת הקצה כבויה כברירת מחדל; HTTP 503 אומת. לפני הפעלה נדרשים OAuth native, רישום לקוחות אמיתיים, consent UI עם אימות redirect URI/לקוח, PKCE, audience ייעודי מדויק (access token hook מתאים ומאומת אם נדרש), הגדרת GIVEMITZ_MCP_RESOURCE, GIVEMITZ_MCP_CLIENT_IDS, GIVEMITZ_MCP_ALLOWED_ORIGINS. רק אחרי בדיקת התחברות וביטול בפועל אצל Claude/ChatGPT ניתן להפעיל GIVEMITZ_MCP_ENABLED. אין לשנות audience של כניסה רגילה. אין אישור חיבור MCP חיצוני בפועל.

## ראיות S50
202/202 Node; ארבע בדיקות דפדפן (editor, brand, assistant, management) מול דמה. 192 יצואי PNG בבדיקת brand. PG17 S50 לפני/אחרי פריסה עם rollback; OAuth סינתטי; ללא נתוני משתמש/קמפיין/לקוח לאחר הבדיקה. 37/37 public tables RLS, 0 direct reads, 0 exposed gm RPC; Security Advisor INFO בלבד rls_enabled_no_policy (deny-by-default). readback SHA של שירותים תואם. רגרסיית legacy מלאה 384 לא הורצה מחדש בסבב זה; הלוגים ההיסטוריים אינם תוצאת S50. אין positive live E2E או הוכחת עומס/מקביליות אמיתיים.

## שערי מסירה שאינם סגורים
1. מקור Claude העדכני, חיבור מסכים קיימים ורכיבים חדשים, פריסה ודומיין. מסלול צוות/Control/Studio מקצה לקצה עם משתמשים אמיתיים. 2. Bootstrap מפעיל מאומת ו-MFA; allowed origins; Turnstile; סודות פרסום ושחזור; Vault/Cron/jobs. 3. Grow/Make sandbox עם בדיקת תשלום/וובהוק/אימות/החזר בהתאם להסכם; אין PSP live מאומת ואין להפעיל חיוב אמיתי. 4. ספק AI אמיתי, מפתחות ומגבלות תקציב; רישוי והטמעת פונטים. 5. OAuth consent ולקוחות אמיתיים כפי שמפורט. 6. בדיקת קמפיין שלם בדפדפן עם נתונים חיים בסביבת staging, בדיקות concurrency/load ושחזור. אם מתגלים כשלים, מתקנים במסגרת קבלת המוצר. אין להכריז על מוכנות מסחרית לפני הוכחות. 
