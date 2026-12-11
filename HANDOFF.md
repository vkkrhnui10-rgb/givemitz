# GiveMitz: מסמך העברה (11.12.2026)

פלטפורמת קמפיינים קהילתיים למעשים טובים (סניפים, בתי ספר, עמותות). עברית RTL. הבעלים: הלל. סטטוס: **COMMERCIAL NO GO**.

## כללים מחייבים
- Supabase Free. עשרות קמפיינים במקביל, סנאפשוט ציבורי דרך CDN עם throttle, בלי realtime. מנוע ניקוד אחד, מסלול דיווח ושחזור אחד.
- בלי פריסה, כסף, ספק חי או שינוי בענן בלי "כן" מפורש. בלי סודות בצ'אט ובקוד, בלי service role בקליינט.
- לא עורכים מיגרציות שהוחלו: כל שינוי הוא candidate חדש עם drift guard ושורה ב-`backend/operations/r34_release_plan.json`.
- עובדים רק על `claude/integration`. לא ממזגים ל-main. בלי דמו שמוצג כאמיתי, בלי PASS בלי ראיה, בלי Polin/Bingo בתוצרים.

## איך מריצים (כולם ירוקים @ 6cbcc77)
`npx tsc -b` · `npm test` (244) · `npm run build` / `build:public` / `build:staging` · `cd backend/unified && node --test tests/*.test.mjs` (573) · `python3 backend/operations/r34_verify_release.py` (29 candidates). בדיקות DB: `backend/unified/tests/*_pg17.sql`, מקומית עם `tools/local_pg16_harness.sh`, ב-staging רק בתוך BEGIN…ROLLBACK.

## איפה זה עומד
- **staging** `npzqmbtnmmdonupjpvlz`: 46 מיגרציות + R3…R52. 0 משתמשים ו-0 קמפיינים. Edge: campaign-api v27, snapshot-publisher v16, studio-editor v4, campaign-media v3, campaign-workspace v10, givemitz-mcp v3, grow-make-billing v5 (כולם מהענף).
- **בענף ולא ב-staging:** R53 (היסטוריית סטודיו ל-schema 1), R54 (אתגר יומי, בזק, חידון, חנות), R55 (עומס: 0 deadlocks, מסכים שטוחים). campaign-proof, campaign-seo.
- **הדף הציבורי** (ארטיפקט פרטי "GiveMitz · דף הבית") עודכן מ-`dist-public` @ 6cbcc77.
- דוח קבלה: `FINAL_ACCEPTANCE.md`. ראיות: `backend/unified/evidence/unified/`. פתוחים פנימיים: `requests/integrator-followups.md` (F1–F3). טוקנים לבילד (`VITE_GM_ACCEPTED`): auto-approval, public-media, results, billing, studio-pro, studio-history, reward-shop, private-proof. כרגע אף אחד לא פעיל.

## מה נשאר ל-GO (לפי סדר)
1. **אישור שלך בדשבורד Supabase** לשאלת האישור של R53, ואז R54 ו-R55 לפי הסדר, ובדיקות e2e, r49, r53, r54, r55 ב-staging.
2. **בדיקת קצה לקצה בטלפון ובדסקטופ** על `build:staging`, ממחשב עם דפדפן (בסביבת העבודה שלי אין דפדפן ואין גישה ל-supabase.co).
3. **הגדרות דשבורד שלך:** Turnstile, MFA, הגדרות Auth, דגלי `GIVEMITZ_R28_STUDIO_HISTORY_ENABLED` ו-`GIVEMITZ_R30_REWARD_SHOP_ENABLED`, cron ל-snapshot-publisher, sandbox של Grow ו-Make.
4. פריסה של campaign-proof ו-campaign-seo (צריך אישור), והחלטה על F1 (הוכחה בתמונה).
5. דומיין ו-Cloudflare, rate limit ו-CSP, Lighthouse מובייל.
6. בדיקה משפטית: תנאים, פרטיות, הגרלות (נעולות ב-P2302).
7. שאלות מוצר פתוחות: `docs/OWNER_STEPS_HE.md` סעיף 9.
