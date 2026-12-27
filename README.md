# GiveMitz

פלטפורמה בעברית (RTL) לקמפיינים קהילתיים של מעשים טובים: דף קמפיין, דיווחים, קבוצות, חידונים חיים ודשבורד למנהל.

המערכת עדיין לא פתוחה למכירה. פתוח לפני השקה: `docs/RELEASE_CHECKLIST.md`, ופעולות של בעל המוצר: `docs/OWNER_STEPS_HE.md`.

## מבנה

- `src/` האתר (Vite, React, TypeScript).
- `backend/unified/supabase/` מיגרציות, פונקציות שרת, ומועמדי SQL (`candidates/PENDING.md` מפרט מה עוד לא הוחל).
- `tests/` בדיקות יחידה, `e2e/` בדפדפן (מצב הדגמה), `e2e-stack/` מול שרת מקומי אמיתי.

## הרצה ובדיקה

```bash
npm ci
npm run dev          # מצב הדגמה, בלי שרת
npx tsc -b           # טיפוסים
npm test             # בדיקות יחידה
node --test backend/unified/tests/*.test.mjs
npm run test:sql     # שרשרת SQL על Postgres זמני
npm run e2e:install && npm run e2e
npm run build        # npm run build:staging לאתר הבדיקות
```

## ענפים ופריסה

- `claude/integration` הוא הענף המעודכן. Cloudflare Pages בונה ממנו את אתר הבדיקות.
- פונקציות השרת נפרסות ידנית בלבד: Actions, Deploy Edge Functions to staging, על `claude/integration`.
- שינוי במסד: קובץ מועמד חדש, לא עריכה של קובץ שכבר הוחל, ומחילים רק באישור.
- סודות לא נכנסים לריפו. ב-`.env.staging` יש ערכים ציבוריים בלבד.
