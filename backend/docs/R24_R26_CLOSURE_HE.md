# GiveMitz R24–R26 — ביקורת דרישות, תיקונים ומסירת אינטגרציה
26.11.2026 | COMMERCIAL NO GO | אין פריסה. בסיס R23 SHA256 e3c89e3e1c83c097436c69c3c7d97af14caf0c0bf6c1d19ad1f1a11f894660b6. 357/357 רשומות בסיס אומתו ו-390/390 בדיקות Node עברו מחדש. המפרט המקורי נשמר ב-docs/HISTORICAL_PRODUCT_SPEC_HE.md ללא שינוי. זו ביקורת קוד ממוקדת מול סעיפי הדרישות וההנדאופים, לא קבלת מוצר מלאה. מקור Claude, PG17/psql, Deno ו-Supabase CLI אינם זמינים בסביבת העבודה. לא שונו שירותי ענן ולא הורצו ספקים.

## R24 — מטריצת דרישות
הסיווג כאן אינו PASS. "קוד" = נתיב קיים שנמצא במקור או בהנדאוף המאומת; "חלקי" = חסר חיבור/יכולת; "פתוח" = אין ראיה או מימוש מספיק. לא כל תת-דרישה בסעיפים נבדקה בנפרד.

| סעיף מפרט | נתיב בקוד / חוזה | פער שעדיין פתוח |
|---|---|---|
| 1 חזון, RTL, רב-ארגוני | campaign-api, campaign-workspace, product-runtime | פרונט אמיתי, בידוד DB תחת קבלה, מסע אמיתי |
| 2 אשף והקמה | create-campaign, admin-update-campaign, slug, activate-free, extend | מסע ארבע שאלות, שכפול, QR, פרטי/ציבורי, דמו וניסיון נפרדים אינם מוכחים בפרונט; אין לטעון שכולם קיימים |
| 3 שיווק והמרה | owner-prices, S46, billing Sandbox | אתר שיווקי, הרשמה Google/אימייל בפועל, preview, תשלום, מעבר חלק לשדרוג |
| 4 עורך קמפיין | admin-get/set-modules, admin-get/set-story, brand, Studio | עורך בלוקים חי, גרירה, נגישות והפחתת אנימציה; Studio V2 save/פונטים/שפות עיצוב כבויים |
| 5 משתתף ופרופילים | enroll/recover/progress/history/batch, R20 outbox; R26 insights | פרונט בחירה ושמירת טופס, קבלת recovery בדפדפן, תמונות, רשת חלשה; לא לזהות לפי IP |
| 6 משימות וטפסים | admin-save-draft-mission, mission-catalog, submit-report-batch, R3 proof | קבלה של כל סוגי שדות וגרסאות, עריכה, ביטול, שכפול, הוכחה פרטית וניקוי; אין הבטחת אימות פעילות פיזית |
| 7 ניקוד ויעדים | ledger, approve/reject, admin-adjust-score, snapshots, R21 | מרוצי DB, יעדים פרטניים, פרטיות והיסטוריה, תוצאות רשמיות ציבוריות; R21 אישור תמונה היסטורית בלבד |
| 8 משחקיות | admin-get/set-modules, participant-achievements/private-rank/ticket-wallet, daily-surprise-state, raffle routes | surprise, tickets ו-random raffle נעולים ב-S41; R26 לא פותח. היכל תהילה, גלגל, מנוע אוטומציות כללי, תצוגות אתגר/פרסים אינם מוכחים כמסע מלא. אין לעקוף נעילות |
| 9 פיד והודעות | publisher, public-snapshot-client R17, workspace messages | CDN/Cron, טריות, popups וקצב, פרטיות, הדמיה מסומנת. אין פעילות סינתטית כמידע חי |
| 10 דשבורד | team-dashboard, queue, participants, missions, coach, management | חמש לשוניות, סיור, פילטרים/חיפוש, approve all עם אישור, מצבי מסך בפרונט Claude |
| 11 צוות והפרדה | team-invite/accept/update/revoke, S45, auth fence | E2E הזמנה/ביטול/הרשאות מוגבלות, RLS ו-ACL DB, MFA operator |
| 12 שיתוף ודוחות | Studio export, coach, analytics, R21 | QR, שיתוף, CSV/דוחות, התראות לפי הסכמה, תוצאות רשמיות ציבוריות; אין הוכחת תמיכה מלאה בכל ערוץ |
| 13 מסחור | S46 prices/grants/discounts, grow-make-billing, reconcile-sandbox | חוזה Grow/Make, webhook אמיתי ב-sandbox, החזר ופיוס, קבלות/חשבוניות, החלטת חבילות והנחות, AI תקציב כסף; אין חיוב חי |
| 14 אבטחה ותפעול | R12–R23 candidates, operations, snapshots, R19 normalize, R20 encrypted outbox | PG17, Deno, live storage, retention, ACL, backup restore, observability, Turnstile, TLS, load, privacy/terms; אין GO |
| הרחבות המשתמש מאז המפרט | R3 הוכחות; R4–R9 Studio; R13 library; R16 adaptive; R17 finish; R21/R22 | עדיין דרושים חיבור וקבלת DB/פרונט/תשתיות; יעדי 30/15 שניות אינם SLA |

## R25 — תיקונים ממוקדים בפועל
- `participant-insights.mjs` ו-`product-runtime.mjs`: participant.progress(), achievements(), privateRank(), ticketWallet(), surpriseState(). כולם לפי אותו run/profile/device token, קריאה רק ביוזמת UI, בלי polling, בלי token חשבון, בלי DB fallback. projection ל-fields מוכרים, סירוב ל-ACK פגום, ביטול תוצאות ישנות בעת החלפת פרופיל. disabled מוצג ככבוי, לא אפס הישגים או כאילו אפשר להגריל. אין claim/draw. לא להפוך את הקריאות לרענון ציבורי או לקרוא לכל צופה. השרת נשאר מקור הסמכות.
- runtime generic campaign facade חוסם public-list/get, admin-media-upload-url הישן, admin-raffle-draw, participant-daily-surprise-claim ו-activate-paid. ההגנה הזאת היא UX ולא גבול הרשאה. ה-API הישן לא נמחק; מסלולי תאימות בשרת נשארו ללא שינוי. אין ליצור fallback לקריאות ציבוריות או ל-upload הישן. capability flags נוספים false: reportRecovery, raffleDraws, dailySurpriseClaim.
- Edge campaign-workspace: `GIVEMITZ_R13_STYLE_LIBRARY_ENABLED` ו-`GIVEMITZ_R5_MILESTONES_ENABLED` נדרשים במפורש, בדיוק true, לפני RPC עסקי; MFA ל-Control נשמר. Edge studio-editor: שמירת schema=2 דורשת `GIVEMITZ_R4_STUDIO_V2_SAVE_ENABLED=true`; v1 לא נחסם. אין לשנות ערכי env לפני קבלה. בדיקות handler עם RPC מדומה, לא Deno/DB חי. לא הוחלפה או נוספה מיגרציה. בדיקות R13 ישנות מציינות דגל QA מפורש כדי להמשיך לבדוק את אותם חוזים ללא הקלת assertions.

## R26 — מסירת אינטגרציה ושערים (לא שחרור)
1. מסור ל-Claude `unified/integration`, `unified/studio`, חוזי R14/R19–R23/R26. לא לפרוס demo/standalone/assistant_demo או לשכפל DB. יש לבקש ממנו את המקור האמיתי ולבדוק מה כבר קיים, לא להחליף אתר. חבר קודם owner+participant+moderator+CDN; RTL/mobile, שלוש רזולוציות, שגיאות. השתמש ב-runtime לשני סוגי ההקשר. recovery עדיין מועמד נפרד, לא להפעיל במקביל לתור R14; R20 מגדיר חוזה ובדיקות. אין להציג תכונה לא מתקבלת.
2. קבלה מקומית כשיאושר: 46 מיגרציות בסיס S50/R2, אחריהן מועמדים בנפרד במחשב מבודד (R3, R4, R5, R13, R17, R21, R22) לפי תלות, עם בדיקות ואימות תוצאות לפני כל שילוב. אין להתייחס לקבצים כאל מיגרציות מאושרות. לא להריץ את templates של Cron נגד מסד אמיתי. תעד בדיקות R12, בדיקות SQL הקיימות, והרשאות של R21/R22; חסרות בדיקות אינטגרציה לטרנזקציות R21/R22. יש לכתוב אותן לפני GO. Deno build/lock עדיין פתוח.
3. אחרי הקבלה: סודות והגדרות רק Dashboard/Vault; תיקון ACL, Cron/Publisher, R2, Auth, MFA, Turnstile, OAuth, TLS; staging קטן ורק באישור. השאר AI, billing, raffle, proof, V2, library, milestones, certification, health כבויים עד קבלה לפי תחום. אין פריסה אוטומטית של zip.
4. השלב המסחרי: מקור Grow/Make, sandbox מאומת, קבלה/חשבוניות, refund, תקציב AI אמיתי; החלטת פרטיות קטינים ו-retention, מדיניות מחיקה. ללא ספק/אישור אין לסמן שלם. גלגל/הגרלות/הפתעה אינם מופעלים עד קבלת הוגנות וחוקיות והסרת נעילת SQL במפורש. אם מחליטים על השקה מצומצמת, חייבים החלטה מפורשת על היקף, לא הסתרה שקטה של דרישות.
5. עומס: 40 קמפיינים, 14,000 חשבונות, עד 3,000 פעילים במבחן הראשון ו-5,000 כיעד היסטורי מותנה; תרחיש 40 מסיימים יחד, latency, lag, queue, retries, storage/DB/CPU, ללא חשיפה/כפל/אובדן. בדיקת שחזור וגיבוי, פיילוט ו-GO מפורש.

## סטטוס עבודה
אין עוד סבבי גרסה מלאכותיים. מועמד R26 נועד לשמש נקודת מסירה לקוד ואינטגרציה; לא "פיתוח הסתיים". תיקוני קוד נוספים יהיו לפי מטריצת פערים וראיות מהפרונט ומהקבלה. מסחרי NO GO; המחשב נדחה, אין בקשה לבצע פעולה כרגע.
