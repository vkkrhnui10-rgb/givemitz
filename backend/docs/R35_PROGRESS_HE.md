# GiveMitz — R35 אינטגרציית ליבה ופרונט
26.11.2026 | COMMERCIAL NO GO

מקור R34 completion `c0c3558aa5e9100aaac4a90bf98478b5f61227f12147571fe923ce070fccd48d`; 508/508 רשומות SHA256, CRC ומלאי אומתו ישירות בארכיון. השינויים בעותק נפרד. אין Git repo מאומת, לא push/PR. מקור פרונט שסופק הוא Build בלבד; משימת Claude נמצאת ב-`R35_FRONTEND_INTEGRATION_HE.md`. מסמך `R34_COMPLETION_HE.md` נשאר מטריצת מוצר בסיסית, מסמך זה מעדכן רק את השורות הרלוונטיות ולא מבטל יתר דרישות.

## בוצע במקור
- `results-control-client.mjs`: facade לתוצאות R21 ו-Control R22 עם validation והשלכת שדות מותרת בלבד. `product-runtime.mjs`: חיבור ל-scope/סשן, דגלים ייעודיים resultsCertification/resourceHealth/milestones. ברירת מחדל false, כל aliases הגנריים ממשיכים חסומים אפילו אם הוגדר true. אימות לפני/אחרי בקשה, אין retry אוטומטי, אין polling חדש. אין claim לתוצאות ציבוריות סופיות. `studio-pro-host.mjs` משתמש ב-host הקיים, מוודא התאמת receipt של markPublished; SQL נשאר הסמכות.
- `campaign-experience.mjs`: route enum ל-`hash-c`, `path-c` ו-`legacy-campaign`. שומר תאימות ברירת המחדל הקודמת; Claude נדרש לבחור נתיב בפועל ולבדוק deep link ו-refresh. QR payload בלבד, לא QR מרונדר. אין שינוי בנתיבי שרת.
- 13 בדיקות ממוקדות נוספו: gating, session/campaign fence, projection, wrong scope/receipt, explicit confirmation, lost ACK/replay, exact cursor, no polling, route. נבדקו mocks/קוד, לא DB/Edge/דפדפן. רגרסיה: 483/483 Node, 6/6 MCP, 5/5 Python plan tests, exit 0; 470/470 baseline. SQL plan verifier אימת 46+12+3; אפס SQL executed. לוגים ב-`evidence/r35_integration`. לא הורצו בדיקות כבדות.
- אין שינוי במיגרציות/מועמדים, Edge functions, היסטוריה, מנוע ניקוד, תור דיווחים, תשתית או חשבונות. נשמרו שערים וסמכות. אין הוצאות/פריסה/חיוב/שינוי בענן.

## שינוי במטריצת האמת
| מסע | מצב | ראיה/פער |
|---|---|---|
| סיום | PARTIAL; facade CODE_TESTED | R21 preview/approve ורגרסיה; נדרשת קבלת PG17, race, public certification, final multi-prize והכרזה מורשית |
| צוות/Control | PARTIAL; facade CODE_TESTED | R22 on-demand/page; MFA/operator ו-DB לא הורצו, UI אמיתי טרם חובר |
| Studio | PARTIAL; milestones facade CODE_TESTED | host אחד עם gate; נדרשת קבלת SQL, RTL/פונטים/יצוא והפרונט |
| שיתוף | PARTIAL; route adapter CODE_TESTED | נתיב hash זוהה ב-Build, route configurable; actual UI integration/QR/PNG/deep link חסרים |
| אינטגרציה פרונט | BLOCKED אצל המנהל עד קבלת source | Build נבדק; Claude מקבל מקור מתאמים וחוזה מפורט. לא בוצעה אינטגרציית React בפועל |

## פערים שנחשפו או נשמרו
- R21 אינו freeze או פרסום סופי. SQL `public_final:false`, נדרש פרוטוקול פרסום מוסמך + ריבוי פרסים והוכחת מרוצים; אין PG fixture ייעודי R21/R22 בחבילה, נדרשות בדיקות אלה. אין לדלג עליהן.
- ההנדאוף מכוון ל-R2 snapshot CDN, אבל `public-snapshot-client.mjs` ו-Publisher משתמשים ב-Supabase Storage `givemitz-public-snapshots`, R2 כיום למדיה. לא ביצענו מעבר או כפילות כתיבה; לפני שחרור נדרשת החלטה מדודה/קבלה של נתיב יחיד, כולל purge ו-cache. אין לייחס ל-R2 snapshots הוכחה שלא קיימת.
- `enroll-participant` ו-`create-campaign` חסרי idempotency מוכח; אין auto retry בפרונט. נדרש תיקון חוזה לפני קבלה של lost ACK למסעות אלה. recovery רוטציה קיימת עם replay שעה; outbox ישן אינו ניתן לפענוח בטוקן חדש. נדרש לבדוק מדיניות UX וקבלת DB אמיתית.
- ACL רשת staging ממצא פתוח שאומת בסבב הקודם בלבד. לא נבדק מחדש בסבב זה ולא שונה. אין אישור להפעיל תיקון, SQL, scheduler או ספק. PG17/Deno מקומיים אינם זמינים. אין להציג ממצא קוד כקבלה.

## מקבץ הבא בצד המנהל
השלמת מנוע הגרלת הסיום מרובת הפרסים על ה-picker הקיים, פרסום תוצאות/זכייה מורשה, בדיקות SQL לסיום ול-Control, ואיחוד מסלול התקנה/שדרוג מקומי. טיפול בפערי idempotency ו-recovery במקביל לחיבור הפרונט. לאחר מכן מסעות R35 נוספים לפי המטריצה, R36 מדידה וביקורת, R37 קבלה. אין הוספת BI, שינוי מחיר או תשתית. אין PASS/GO ללא שערי ההנדאוף המקוריים.
