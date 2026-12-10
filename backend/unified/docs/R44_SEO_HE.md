# R44: הופעה בגוגל (מועמד מקומי, לא נפרס, לא נבדק על PG17)

## מה זה
בעל קמפיין מפעיל מתג אחד, "הופעה בגוגל" (ברירת מחדל: כבוי). בהגדרות > פרסום וחבילה הוא רואה גם תצוגה מקדימה של התוצאה בגוגל. כל מה שמאחורי הקלעים נבנה אוטומטית.

## מה גוגל רואה
- רק שם הקמפיין, התיאור, הכתובת והארגון. אין שמות משתתפים, לוחות תוצאות או דפי קבוצות (הם נשארים noindex). ילדים ונוער בקמפיינים, ולכן ברירת המחדל כבויה.
- כותרת עד 60 תווים, תיאור עד 155, מקף רגיל בלבד, canonical מוחלט על נתיב אמיתי `/c/<slug>` (לא hash, שגוגל לא מאנדקס).
- Schema: WebPage, BreadcrumbList, Organization. בכוונה בלי Event, FAQ, HowTo, SearchAction או דירוגים.
- קמפיין שלא בחר להופיע, טיוטה או בוטל: `noindex, nofollow` (וגם כותרת X-Robots-Tag). כתובת שלא קיימת מחזירה 404 אמיתי.
- `/sitemap.xml` מכיל רק קמפיינים שהפעילו את המתג, עם lastmod אמיתי. `/robots.txt` מתיר הכול ומצביע על ה-sitemap (בלי חסימת בוטים של AI).

## קבצים
- צד לקוח (campaign-platform): `src/lib/seo.ts`, כרטיס `GoogleCard` ב-`Settings.tsx`, hook בדף הקמפיין, `tests/seo.test.ts`.
- צד שרת: `candidates/r44_campaign_search_candidate.sql`, `functions/_shared/seo-core.mjs`, `functions/campaign-seo/index.ts`, פעולה חדשה `admin-set-search` ב-`campaign-api`, `tests/r44-seo.test.mjs`.

## מה עוד לא נעשה (חוסם עד שיוחלט)
1. דומיין אמיתי: כרגע `https://givemitz.example` (placeholder). להגדיר `VITE_GM_PUBLIC_ORIGIN` בבנייה ו-`GM_PUBLIC_ORIGIN` בפונקציה. תזכורת נקבעה ל-2026-12-11.
2. Cloudflare: לנתב `/c/*`, `/sitemap.xml`, `/robots.txt` לפונקציה `campaign-seo`; כל השאר נשאר סטטי.
3. הפעלת המועמד: הכנסת r44 ל-`operations/r34_release_plan.json` עם hash, הרצה על PG17 והוספת בדיקת DB. עד אז המתג בצד הלקוח כבוי בלייב ("מחכה לעדכון שרת").
4. החיבור מצד הלקוח הלייב: קריאה ל-`admin-set-search` (הפעולה קיימת בשרת, לא בצד הלקוח).
5. תמונת שיתוף (og:image) לא נוספה: כתובות מדיה ציבוריות עוד לא סגורות, ותמונות בקמפיינים עם נוער דורשות החלטה.
6. IndexNow (Bing) ו-Search Console: אחרי שיש דומיין אמיתי.
7. הדף נטען כ-SPA. התגיות המדויקות נשלחות בשרת, אבל תוכן הדף עצמו לא עובר SSR; זו מגבלה ידועה של גוגל מול SPA.
