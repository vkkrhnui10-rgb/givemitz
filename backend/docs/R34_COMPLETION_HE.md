# GiveMitz — נקודת המשך לאחר עבודת האיחוד R34
26.11.2026 | מועמד קוד | COMMERCIAL NO GO

## מקור וראיות
מקור מחייב לפני השינויים: `GiveMitz_R34_ARCHITECTURE_SIMPLIFICATION_CANDIDATE_20261126.zip`, SHA256 `d2e972144f457ea1906b52e7541df71992b3d765ed9a95f508074ff1bc6c2444`. חבילת ההעברה, CRC, כל 485 הרשומות, מלאי ונתיבים נבדקו; המקור המקורי נשמר ללא שינוי. 46 המיגרציות ההיסטוריות וארבעת קובצי locked_sources זהים למקור. קבצי ההנדאוף והפרומפט המקוריים נשמרו ב-docs. מסמך זה מוסיף עדכון מצב, אינו מבטל את דרישות המוצר.

ראיות חדשות: `evidence/r34_completion/`. `run_summary.json` מציין פקודות, סביבה, תוצאות וגבולות. `changed_source_files.json` מכיל SHA לפני ואחרי לכל קובץ קוד ששונה. `source_verification.json` מפרט את אימות המקור. `final_node.log`: 470/470, 0 כשל/דילוג, exit 0; baseline 460/460. `final_mcp.log`: 6/6 exit 0. `final_plan_tests.log`: 5/5 exit 0; `final_plan.log`: 46 בסיס + 12 מועמדים + 3 קובצי מפעיל, אימות מקור בלבד. בדיקות Node כוללות mocks, חוזים ובדיקות סטטיות; אינן קבלת DB/Edge/דפדפן/ספק. לא הרצת עומס. לא פריסה. לא שינויים בענן. לא הוצאה או חיוב.

נקראו ההנדאוף, הפרומפט, מסמכי הכניסה, תוכנית השחרור, המפרט ומסמכי ההיסטוריה בחלקים הרלוונטיים למקבץ, וכן קוד המסלולים ששונו והבדיקות. טרם הושלמה ביקורת שורה-שורה של כלל המקור וכל מסמך היסטורי ארוך; אין להסיק מכך קבלת תחומים שלא נבדקו.

## שינוי 1: מסע דיווח עם הוכחה, בתוך תור ההתאוששות הקיים
- `unified/integration/{recoverable-report-outbox,durable-report-session,product-runtime,feature-policy}.mjs` ושער משימה ב-`unified/supabase/functions/campaign-api/index.ts`.
- לאחר קבלת מסלול התאוששות והוכחות בלבד: `acceptedFeatures:{reportRecovery:true,proof:true}`. ברירת מחדל false; אין הפעלה בפריסה על סמך בדיקות אלה. ללא recovery ה-proof נשאר סגור. אין תור שלישי, אין אחסון תמונה בתור, אין ספק חדש.
- משתתף: `await p.ready()`, `await p.enqueue({missionId,requestId,quantity,answers},{mode:'REQUIRED',image:preparedPngBlob})` (או OPTIONAL לפי כלל משימה; NONE לדיווח ללא הוכחה). `requestId` UUID קבוע. הכנת PNG מתבצעת במנגנון המדיה הקיים לפני הקריאה. `p.flush()` מפורש; אין שליחות ברקע. העלאה קודמת לדיווח; מצב READY מוצפן ונכתב בדיסק לפני batch. אין העברת פרטי הוכחה בתוכן הדיווח. האכיפה המחייבת בצד השרת נותרת נדרשת בבדיקת SQL R3.
- אם תשובת batch אבדה, ה-UUID והמטען נשארים; לאחר reload נשלח אותו דיווח בלבד, ללא העלאה חוזרת שכבר נרשמה READY. אין מחיקה לפני ACK מוכח. `await p.acknowledge(requestId)` לאחר קליטת תוצאת accepted/duplicate במסך. בדוק חוזה ותצוגת תוצאות סופיות/דחויות לפי API הקיים.
- אם תשובת העלאה אבדה לפני כתיבת READY, לאחר reload התמונה לא קיימת בזיכרון. `p.status().proofNeedsImage` מציין מזהים; `await p.provideProofImage(requestId,preparedPngBlob)` מחייב התאמת SHA256 של הבתים. אותו קובץ שעבר עיבוד מחדש אינו בהכרח אותם בתים; זו מגבלת UX שיש לבדוק בדפדפן אמיתי. `PROOF_UPLOAD_UNCONFIRMED`, `PROOF_IMAGE_REQUIRED`, `PROOF_NOT_AVAILABLE` אינם דיווח שהתקבל. הצג פעולה מפורשת. אין fallback שקט.
- אם לא ניתן להחזיר את אותה תמונה, `await p.discardUnsentProof(requestId,{confirmed:true})` אפשרי רק כשהוכחה טרם סומנה READY בתור ולכן טרם נשלח batch דרך המסלול הזה. יש להסביר למשתמש שהדיווח יבוטל; לדיווח חדש UUID חדש. יתכן אובייקט R2 יתום; נדרש אימות מסלול cleanup/retention הקיים. לא למחוק פעולה שאולי כבר נשלחה. אין שמירת Blob בדיסק או הצפנת תמונה בתור. מגבלת זיכרון תמונה 2MB ומצטבר 8MB.
- מנהל: `campaign.proof.read(submissionId)`, `inventory({beforeAt,beforeId})`, `remove({proofId,confirmed:true})`. גישה לפי scope החשבון והקמפיין, אימות לאחר await, פעולות מוגבלות לפי capability, אין URL ציבורי להוכחה. אין פרטי תמונה או טוקנים בראיות. אין שינוי למנגנון הניקוד.
- 8 בדיקות חדשות `unified/tests/r34-proof-recovery.test.mjs`, כולל lost ACK פעמיים, scope, ready marker disk failure, explicit cancel, disabled paths. משתמשות ב-memory adapter/crypto/Blob ולא ב-IndexedDB או Web Locks אמיתיים. נדרש בדפדפן אמיתי: שתי לשוניות, reload, quota/eviction, אחזור טוקן, אובדן קישור, expiry/retry/cleanup R2, מעבר פרופיל, דיווח חובה שלא ניתן לעקוף, קבלת Deno/DB. אין לקבל את ה-feature לפני אלה.

## שינוי 2: ליבה משותפת לבחירת כרטיס הגרלה
- מועמדים שלא נפרסו: `unified/supabase/candidates/r27_raffle_approval_candidate.sql` ו-`r29_daily_raffle_candidate.sql`. מיגרציות מיושמות לא שונו. `gm_raffle_pick_ticket` הוא picker פנימי INVOKER עם search_path ריק, service_role בלבד; משתמש בנתוני כרטיסים קיימים, campaign/run/day/exclusion, rejection sampling 64bit, סדר יציב ו-cap קיים. אין הרשאה ישירה ל-anon/authenticated. המתקשרים ממשיכים לנהל הרשאות, נעילות, כללים קפואים, idempotency ותיעוד. קבלת נעילות, grants, races ותוכנית שאילתה מחייבת DB בפועל.
- מאמת קבלות אחד ב-`unified/supabase/functions/_shared/raffle-sample.mjs` משמש את `integration/raffle-client.mjs` ואת `campaign-workspace/daily-raffle.mjs`. שתי בדיקות JS חדשות לגבולות sample/index/count. נוספו assertions ל-`unified/tests/r29_daily_raffle_pg17.sql` (טרם הורץ) ל-ACL, scope, exclusion ו-empty result. תוכנית SQL ננעלה מחדש רק לשני המועמדים ששונו. עדיין אין הגרלת סיום מרובת פרסים, פרסום זוכים מוסמך, preflight מוצרי או קבלה משפטית; אין טענה שמנוע ההגרלות השלם נסגר.

## אבטחה ותשתית
`evidence/r34_completion/staging_acl_readback.json` הוא תיעוד מתומצת של קריאת SQL אמיתית בלבד ב-`givemitz-staging` PG17.12. ל-anon ו-authenticated עדיין USAGE על net ו-EXECUTE על http_get/post/delete. לא נוסתה קריאת רשת דרך פונקציות אלה. חסם השקה; אין להפעיל `operations/r15_network_acl_candidate.sql` בענן בלי אישור מפורש, בדיקת תלויות והרצת local rehearsal. לאחר תיקון: readback grants כולל PUBLIC, והרצת תרחישי מפעיל/Publisher מבודדים לפני שינוי staging. לא לבצע הפעלת scheduler או מסלול חי. אין בממצא לבדו הוכחת ניצול או חשיפה דרך HTTP.

## מטריצת מצב מוצר אחת — לפי סדר ההנדאוף
`CODE_TESTED` מתייחס לשכבת הקוד המצוינת בלבד; שורה רחבה שיש בה פער נשארת PARTIAL/BLOCKED. אין LOCAL_ACCEPTED/STAGING_ACCEPTED חדשים במקבץ זה. ראיות קודמות נשמרו כמות שהן; אין לייחס אותן לפריסה חדשה.

| מסע | מקור/מסלול | מצב | ראיה/פעולה הבאה |
|---|---|---|---|
| אשף וקמפיינים | S41 / R32 | PARTIAL | תבניות, preview, config clone אטומי, ריבוי/עמוד ושדרוג, פרונט אמיתי |
| משימות | S37 / R3 / campaign-api | PARTIAL | שער proof חדש נבדק; קבלת DB והשלמת תזמון, גרסאות, audience, bulk review |
| משתתף ודיווח | R20 / R34 / integration | CODE_TESTED (proof/recovery בלבד) | 8 בדיקות חדשות; PG/Deno/R2/דפדפן חסומים; להשלמת המסע גם פרופילים ו-history |
| ניקוד ותחרות | score_ledger / R33 | PARTIAL | מנוע יחיד נשמר; בדיקת מירוצים, חלונות, הצגה וסמכות |
| משחקיות | S25 / R26 / R32 | PARTIAL | רצפים, אתגרים, דרגות, הפתעה, יעדים והישגים לפי המפרט; אין מנוע נקודות נוסף |
| הגרלות | R27/R29 | PARTIAL | picker משותף, 2 בדיקות JS; PG fixture פתוח; סיום רב-פרסים ופרסום מוסמך חסרים |
| חנות | R30/R31 | PARTIAL | קבלה של stock/wallet/corrections/races ומימוש, UX ואספקה קבוצתית לפי המפרט |
| סיום | R17/R18/R21 | PARTIAL | facade ייעודי resultsCertification עדיין סגור; pending, version/digest, final snapshot וגרסת תוצאה |
| יבוא/יצוא | R32 | PARTIAL | dedup/preview/שורות והרשאות, CSV injection, Excel, מסלולי יצוא מוסמכים |
| שיתוף ותוצרים | R32 / Studio | PARTIAL | QR, share, big screen, תעודות מוסמכות, RTL אמיתי |
| Studio | R4–R9/R13/R27/R28 | PARTIAL | milestones facade סגור; ספריית סגנונות/שמירה/היסטוריה ויצוא אמיתי, 6 פונטים self-hosted |
| צוות ו-Control | S45/R22 | PARTIAL | health/page facade עדיין סגור; MFA/scopes, דפדפן וניטור ללא BI נוסף |
| מסחר | S40/S46/R23 | BLOCKED | Grow sandbox וקבלה; אין live, אין שינוי מחיר; reconciliation/refund/receipt |
| מדיה ואבטחה | R3/R19/R15 | BLOCKED | ACL staging אמיתי פתוח, R2 private/public, retention, Turnstile, backup/restore, grants |
| AI/MCP | S43/S44/R16/S50 | PARTIAL | 6 בדיקות MCP מקומיות; consent אמיתי, budget, ללא ספק חי |

## נקודת ההמשך
1. לסגור facade ייעודי עבור resultsCertification, resourceHealth, milestones לפי חוזי R21/R22/Studio ולא לפתוח generic escape hatch. להשאיר gates סגורים עד קבלה. להשלים final multi-prize ופרסום תוצאות זכייה בתוך המנוע הקיים, לא engine נוסף.
2. להמשיך במסעות R35 לפי `R34_MASTER_HANDOFF_ORIGINAL_HE.md`, לא לפתוח תשתית חדשה. לחבר את מקור הפרונט האמיתי של Claude/Lovable מוקדם. לא זוהה בחבילה מקור UI מלא; נדרש קישור או ZIP של הקוד האמיתי, לא דמו. אין ריפו Git מאומת מהחבילה; לא ביצענו push או PR לפרויקט אחר.
3. PG17 מקומי/מבודד ו-Deno אינם זמינים בסביבת הסבב. R12 runner מגן מפני כתיבה ל-DB מרוחק ודורש מסד ריק/schema; הוא אינו מתקין/מאמת בעצמו את כל R34 candidates. לפני הרצה: לבנות מסלול התקנה/שדרוג מקומי נעול המבוסס על plan עם הסכמות והרחבות המתאימות, להפעיל את ה-fixtures עם ON_ERROR_STOP ובדיקות רגרסיה, ולא להשתמש ב-staging כתחליף. ראה `operations/r12_pg17_acceptance.py`, `unified/tests/*pg17.sql`, ה-plan. אין להפעיל קובצי מפעיל אוטומטית. לא נדרש להריץ עומס לפני אישור משתמש.
4. R36: מדידת query plans, ACL/security, idle publisher, נפח/עלויות בפועל מול מכסות Supabase Free ו-R2; שום שדרוג או הנחת קיבולת לא נבחרו. R37: קבלה מקומית ובדפדפן, sandbox, pilot ואישור GO מפורש. מסמכי ההנדאוף המקוריים מחייבים את כל שערי הקבלה.

הכרעה: COMMERCIAL NO GO. התקדמות קוד מוכחת, לא מוצר שהתקבל.
