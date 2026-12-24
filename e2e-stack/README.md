# מסעות אמיתיים מול המערכת המקומית

בדיקות Playwright שרצות מול המערכת המלאה שעל המחשב (`scripts/stack/`): מסד עם כל המיגרציות והמועמדים, PostgREST,
כל פונקציות השרת ב-Deno, והאתר כפי שהוא נבנה ל-staging. אין כאן `page.route`, אין שרת מדומה ואין נתוני דמה.
התיקייה `e2e/` ממשיכה לבדוק את גרסת ההדגמה; כאן בודקים את מה שמשתמש אמיתי עובר.

    export DENO=/path/to/deno POSTGREST=/path/to/postgrest
    sudo -E bash scripts/stack/stack.sh start && sudo -E bash scripts/stack/stack.sh site
    npm --prefix e2e-stack ci && (cd e2e-stack && npx playwright install chromium)
    cd e2e-stack && npx playwright test

- כל בדיקה נכשלת על שגיאה בקונסול, על בקשה לכתובת שאינה מקומית, ועל כל תשובת 5xx של השרת בזמן הבדיקה (לפי יומן השער `/__log`).
  כל תשובות ה-4xx וכל הקריאות של הבדיקה נשמרות כצרופות (`server-4xx-5xx.json`, `server-calls.json`).
- "מכשיר נוסף" (`device('phone')`) הוא הקשר דפדפן נפרד לגמרי, כמו טלפון של אדם אחר.
- `sql()` קורא מהמסד המקומי בלבד, כדי לוודא דברים שלא רואים במסך (למשל שדיווח נשמר פעם אחת, או ששם נמחק באמת).
- דפדפנים ורוחבים: `GM_BROWSERS=chromium,webkit,firefox` ו-`GM_WIDTHS=320,390,1440`.
- ב-GitHub: `.github/workflows/e2e-stack.yml`, ידנית ופעם ביום.
