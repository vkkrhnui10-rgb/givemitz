# R6 — ערכת מותג והשראה, חוזה תוספת ל-R5
R6 מבוסס על ZIP R5 מאומת, אינו משנה את מסמך v2 או מודולי v1. השינוי הוא בשכבת יצירה בלבד, לא מיגרציה. כל תוצר עובר validatePro ומשתמש במנוע הרינדור הקיים. לא לפרוס SQL ישן. אין שמירה בענן או ספק AI פעיל.

## מסלול משתמש
1. עד 5 פליירים להשראה (PNG/JPEG/WebP, 12MB לקובץ, עד 16MP לאחר פענוח). הניתוח מקומי בדפדפן, מדגמי עד 96×96: צבעים דומיננטיים, צבע מודגש בניגודיות, בהירות ואזור בעל שונות בהירות נמוכה. התוצאה אינה OCR, זיהוי פונט, זיהוי לוגו או שחזור שכבות; quietZone מוצע כמידע בלבד ולא משמש לחיתוך אוטומטי. הצעת הרוב משתמשת בדוגמה הראשונה בטון המוביל; לא אימון מודל. אין להבטיח חיקוי מדויק של מותג. אין להשתמש בתמונת פלייר השראה עצמה כרקע.
2. הצג הצעת צבעים וסגנון, אפשר אישור/שינוי. רק אישור מפורש acceptPalette משנה את צבעי המותג. בחר לוגו ורקע נקי בנפרד, cropX/cropY, מסגרת, bold/editorial/balanced, preferredMode. הדחיסה נעשית דרך importImage של R5, בהתאם לתקציב 2.2M תמונות ו-2.4MB מסמך. 
3. בחר שני מזהי פונט (כותרות/טקסט ומספרים) מתוך רשומות מאושרות ב-Control בלבד. אין העלאת פונט חופשי ואין הפצה של פונט. host.generate מאמת ומטעין פונט מאושר לפי registry הקיים, כולל SHA256. ההדגמה משתמשת בפונט גיבוי. אין להציג זיהוי אוטומטי של שם הפונט.
4. יצירה של ארבע חלופות; המועדפת מופיעה ראשונה. פרסום נתוני אמת/הישגים רק דרך host. מקור נתוני ההישג וסף קפוא נשמרים מ-R5. פלט ניתן לעריכה דרך createEditor ללא שינוי. אין פרסום אוטומטי.

## API מחייב
```js
import {analyzeReferences,createKit,validateKit,importBrandImage,composeKitVariants} from './studio/brand-reference.mjs';
const suggestion=await analyzeReferences(files); // {palette,style,preferredMode,quietZone,referenceCount,method,needsReview}
const state=await host.brand();
// brand: validateBrand schema 1; אם state.brand===null יש לבנות brand תקין עם צבעי ברירת מחדל
let kit=createKit(brand,{suggestion,acceptPalette:true,frame:true,cropX:.5,cropY:.5});
kit=await importBrandImage(logoFile,kit,'logo');
kit=await importBrandImage(backgroundFile,kit,'background');
const {variants,facts}=await host.generate('achievement','square',{kit,milestone});
// host requires state.can_edit for kit override; rejects unapproved font and stale requests.
// generate WITHOUT kit unchanged. preparePro/paintPro/export and existing editor unchanged.
```
Kit schema=1 exact keys: brand (v1), style (bold/editorial/balanced), preferredMode (existing 4 modes), frame boolean, cropX/cropY 0..1. Kit is input only, not persisted or embedded in v2. Reflow in R5 rebuilds from base and mode, so R6 style overrides and manual edits may be lost; regenerate with kit in quick flow, require explicit confirmation in advanced flow. Keep kit in component state scoped to campaign/session; do not add to localStorage or upload reference files by default. If switching campaign invalidate host and discard state. No kit.save endpoint; capabilities.save remains false. Existing brand persistence and R5 SQL unchanged. For durable kit settings, design server contract and PG17 acceptance separately. Error codes: REFERENCE_FILE, REFERENCE_COUNT, REFERENCE_PIXELS, REFERENCE_EMPTY, REFERENCE_ANALYSIS, IMAGE_DIMENSIONS, BRAND_KIT, IMAGE_KEY, PRO_QUOTA, BRAND_EDIT_FORBIDDEN, FONT_NOT_APPROVED. Bitmap decode errors can be browser-native. 

## Local preview
studio/brand-kit-preview-standalone.html: open on desktop browser; fake campaign values explicitly labeled, no auth, no network, no production approval. UI supports reference analysis, explicit apply, manual palette/style, file uploads, four previews and PNG download. The API supports approved fonts in authenticated host; standalone preview does not support font files.

## Evidence and scope
28 Node tests (22 R5 + 6 R6), 108 R6 composition documents validated at runtime (3 styles×3 formats×2 milestone states×4 variants); 12 R6 real Chromium PNGs, plus 12 R5 milestone regression exports and standalone UI smoke. 49 R5 JSON Schema examples; no new v2 fields. Synthetic references/background only. No human design acceptance or real font verification. No PG17, no Deno, no deploy. Browser HTTP access blocked in test environment, so real Chromium tests use inline standalone modules. See logs. This is a candidate, not commercial GO.
