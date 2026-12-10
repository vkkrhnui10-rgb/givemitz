# Studio Pro R5 — חוזה מועמד לביקורת Claude
בסיס R4 מאומת. אין שינוי במודולי v1. זהו delta לקוד GiveMitz, לא פריסה ולא חוזה production מאושר. קובצי R4 המקוריים זמינים גם בנפרד. לא להטמיע אוטומטית SQL לפני PG17.

## קבצים מחייבים
- studio/pro-model.mjs — validatePro, composeVariants, createEditor, textFor, validateMilestone, resolveColor, sizeEstimate.
- studio/pro-render.mjs — preparePro, paintPro, measureLayer, exportPro, importImage.
- integration/studio-pro-host.mjs — חיבור מאומת; אין לשכפל לוגיקה.
- docs/studio-v2.schema.json — JSON Schema Draft 2020-12 לכל שדות base/scene/assets/meta. בדיקות runtime נוספות: ייחוד מזהים, הפניות נכסים, גבולות שכבות v1, מגבלת UTF-8, תלות טבעת בסוג milestone, רישוי פונט, הרשאה. schema כשלעצמו אינו אישור שמירה/הרשאה.
- tests/pro.test.mjs, tests/r5.test.mjs, tests/r5_browser.py, tests/r5_schema.py, tests/pro_browser.py.
- sql/r4_studio_candidate.sql ו-tests/pro_pg17.sql — מועמדי R4 היסטוריים, לא תואמים לכל תוספות R5; אין להריץ כמיגרציה מוכנה. sql/r5_milestones_candidate.sql — SQL מועמד חדש, טרם נבדק ב-PG17. backend/campaign-workspace/index.ts — שינוי מועמד על בסיס S50+R2, לא קוד שנפרס.

## מסמך
schema=2; base הוא v1 ללא שינוי; scene הוא מערך שכבות לפי סדר ציור מהתחתון לעליון; assets מערך {id,data}; meta חדש אופציונלי לקריאת R4, בהפקה R5 תמיד {mode,milestone}. milestone=null לפרסום רגיל. milestone={id,kind,threshold,unit,observed_at} עבור הישג. observed_at הוא מועד זיהוי ראשון בשרת, לא בהכרח זמן חציית הסף. kind=amount|percent|participants. ערך ויחידה קשורים ל-milestone, headline קשור ל-milestoneHeadline. הטקסט החופשי אינו נתון מאומת; אין לטעון שכל פיקסל ב-PNG חתום בשרת.

שכבות: text / image / shape; מסגרת=shape עם stroke וגרדיאנט שקוף; progress-ring רק עבור percent. x,y הם מרכז מנורמל ביחס לקנבס, w,h מנורמלים; size/strokeWidth/spacing/shadow בפיקסלי עיצוב; זוויות במעלות. scrim אופציונלי ל-text: ניגודיות מדגמית מחושבת מאחורי טקסט שטוח ולא מסובב; אין הבטחה ליחס ניגודיות בכל פיקסל או בשכבת טקסט שקופה/מסובבת/עם גרדיאנט. צבעי מותג: @bg,@accent,@fg,@onAccent,@highlight. resolveColor לצבע בתצוגה. hex מותאם נשאר קבוע. צבעי נייטרל עיצוביים יכולים להישאר hex. אל תציג token בשדה color picker ללא resolveColor.

## API מסלול מהיר
```
const host = createStudioProHost({client,campaignId,userId,confirmExport,origin});
const caps = await host.capabilities(); // {save:false,export:boolean,fonts:boolean}
const milestones = await host.milestones(); // R5 backend candidate required
const {variants,facts} = await host.generate('achievement','square',{milestone: milestones[0]});
// each variant = {mode,label,why,document}
const resources = await preparePro(variant.document,{resolveFont:await host.fontResolver()});
paintPro(canvas,variant.document,facts,resources,{scale:.4});
const blob = await host.export(canvas,variant.document,{scale:1}); // null on cancel
```
במסלול הישגים נדרש backend תואם ומיגרציה; אם אינו זמין, להסתיר milestones ולא להמציא נתונים. generate ו-export עושים verify לפי מזהה מול השרת; export בודק שוב אחרי אישור המשתמש. אין סימון אוטומטי 'פורסם' מהורדה. אחרי שהמנהל מאשר שפרסם בפועל, host.markPublished(m,{confirmed:true}) (בעלים בלבד בשרת). אין פעולה חיצונית שמפרסמת. מסלול milestones אינו זמין כרגע למדריך מוגבל לקבוצה; מסלולים קיימים נותרים עם סימון קבוצה קבוע. רשימת milestones מבוססת על סכומים מאושרים, משתתפים רשומים ואחוז יעד; ספים קבועים, עד 8 יחידות, מוגבלת ל-120 הצעות; לא scheduler או push, נוצר בעת list מורשה. שינוי יעד/ירידה מתחת לסף/ריצה חדשה מחייבים חסימה ב-verify. לא נמדד עומס.

## API מסלול מתקדם
```
const edit = createEditor(document);
edit.update(id,{color:'#112233'});
edit.resizeLayer(id,{w:.6,h:.2,keepAspect:true}); // w קובע; היחס הנוכחי נשמר
edit.rotateLayer(id,32,{step:15}); // 30 מעלות
const box=measureLayer(canvas,edit.get(),facts,id,resources);
// box = {size,lines,width,height,x,y,centerX,centerY,rotation,coordinateSpace}
paintPro(canvas,edit.get(),facts,resources,{quality:'draft',scale:.65});
const proposal=edit.reflow('story'); // no mutation, requiresConfirmation
// after explicit approval, rebuild layout and preserve base content/brand/milestone:
const applied=edit.reflow('story',{confirm:true});
const asset=await importImage(file,edit.get(),{id:'asset-1'});
edit.addAsset(asset,imageLayer('layer-1',{source:asset.id}));
```
reflow הוא בנייה מחדש של קומפוזיציה מתאימה יחסית לפורמט; לא שימור שכבות ידניות. תמיד לדווח manualChangesMayBeLost ולקבל אישור. Undo משחזר את המסמך הקודם. למסמכי legacy אין reflow אוטומטי. edit.format הישן מנרמל בלבד, לא להשתמש בו במסלול המהיר. אין חופש עריכה בלתי מוגבל מעבר לסוגי שכבות הנתמכים. quality draft מרנדר ברוחב עד 540, לא להוריד את הרינדור הזה. export חוזר לרזולוציה מלאה.

## תקציב נכסים ושמירה
2,400,000 UTF-8 bytes למסמך כולל base; 2,200,000 תווי data URI מצטברים ב-R5 (כולל לוגו ורקע); עד 1,200,000 לנכס יחיד ועד 12 נכסים נוספים, לא הבטחה ש-12 תמונות גדולות נכנסות. importImage מפענח קובץ, מגבלת 12MB/16MP, מקטין ומקודד מחדש WebP לפי תקציב שנותר; אין הבטחת איכות לכל קובץ. sizeEstimate מחזיר bytes,imageBytes,remaining,maxAsset,maxAssets,assetCount. reserve נוסף 4096 bytes בהעלאה. JSON schema לא בודק תקרה מצטברת; validatePro כן. אין R2 פרטי עבור נכסי Studio בסבב זה.

save=false במפורש. אין לנסות save/delete של R5 בענן, לא להציג כפתור שמירה או 'נשמר'. SQL R4 לא מספיק ל-meta/tokens/scrim/ring. נדרש validator שרת תואם R5, PG17, בדיקות CRUD/revoke/409/quotas וקבלת פרונט לפני הפעלה. host שומר על קריאת legacy כעותק; שגיאות host כוללות code/status: SAVE_NOT_AVAILABLE 503, MILESTONE_CONFLICT 409, MILESTONE_SCOPE 403, STALE_REQUEST 409; WorkspaceError שומר code/status של השרת. שגיאות validatePro/importImage עדיין Error.message יציב (PRO_QUOTA,PRO_ASSET,PRO_LAYER וכו') ולא כולן StudioProError.

## פונטים
אין להפיץ קובצי פונט בחבילה. font-registry קיים ללא שינוי, fontResolver קורא רק assets מאושרים ב-Control, בודק SHA256 ונתיב HTTPS, טוען WOFF2. fonts ב-capabilities מציין רשומה תקינה, לא הוכחת הורדת פונט/תצוגה. נדרש רישום אמיתי מורשה ב-Control עם spec כולל redistribution_approved,license,sha256,family,path תחת /studio-fonts/, העלאה בידי מנהל הפרונט, ואימות תצוגה. טרם הוכחה רשומה פעילה/נגישות. הייצוא המקומי משתמש בפונט גיבוי. אין להציג איכות טיפוגרפית כגמורה.

## QA ותיאום
22/22 Node (14 בדיקות חוזה R4 שהותאמו להשבתת שמירה + 8 בדיקות R5); 768 שילובי R4 נבדקים במסגרת מבחן אחד. 49 מסמכים מול JSON Schema. בדפדפן 15 PNG מסלולי R4 ו-12 PNG של milestone, מדידות/רינדור draft/ייבוא WebP/בדיקת scrim/ייצוא host עם שרת מדומה. דוגמאות milestone הן נתוני בדיקה ורקע סינתטי, לא קמפיין חי. לא PG17, Deno, עומס, שרת R5 חי, שמירה, בדיקות הרשאה DB בפועל, מותגים וצילומים אמיתיים או קבלת עיצוב מקצועית. אין GO.

Claude: בצע ביקורת נגד schema וקוד בפועל; הצע תיקוני חוזה לפני חיבור. התמקד במסלול מהיר; אל תיצור מודל מקביל או תפעיל יכולות כבויות. ממשק מתקדם על אותו מודל לאחר קבלה. לא להתייחס ל-R4 handoff ישן כמקור מחייב לאחר R5.
