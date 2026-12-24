# מבחני עומס מקומיים

הסבר, תוצאות והמלצות: [docs/LOAD_REPORT.md](../../docs/LOAD_REPORT.md).

## על המסד בלבד (סיום 3 ו-4)

רץ רק מול Postgres 16 מקומי וזמני (`db.sh`). הסקריפטים מסרבים לכל כתובת שאינה מקומית.

- `db.sh start|stop`: מסד זמני עם כל המיגרציות והמועמדים.
- `join-report-approve.mjs [משתתפים] [מקביליות]`: הצטרפות, דיווח ואישור.
- `final-raffle.mjs [משתתפים] [כרטיסים] [מקביליות]`: הגרלה סופית על מאגר גדול.
- `live-quiz.mjs [שחקנים] [שאלות] [חיבורים]`: חידון חי.
- `lib.mjs`, `stats.mjs`: מדידה, אחוזונים ובדיקה שהמסד מקומי.

## על המערכת המלאה (חלק 8 של משימה 5)

רץ מול המערכת המקומית של `scripts/stack` (שער, פונקציות Deno, PostgREST, Postgres וערוץ החידון החי), כמו טלפון אמיתי.
מסרב לכל יעד חוץ מהשער המקומי (`gmlocal0000000000000.supabase.co` שמצביע ל-127.0.0.1) ומהמסד על 127.0.0.1.

    export NO_PROXY='*' NODE_EXTRA_CA_CERTS=/tmp/gm-stack/ca.pem
    node scripts/load/stack-reports.mjs 2000 360 3 1     # 2,000 משתתפים בשעה דחוסה ל-6 דקות, קמפיין אחד
    node scripts/load/stack-reports.mjs 2000 360 3 50    # אותו דבר על 50 קמפיינים במקביל
    node scripts/load/stack-quiz.mjs 500 6 200 many 30   # חידון חי, 500 שחקנים, 200 מהם בערוץ חי
    node scripts/load/stack-capacity.mjs report 15 1,10,50,200   # איפה המכונה נחנקת
    bash scripts/load/stack-fn-copy.sh start 9292 GIVEMITZ_R62_RATE_LIMIT=memory   # ניסוי לפני/אחרי על עותק נפרד

- `stack-lib.mjs`: בקשות דרך השער, מדידה אצל הלקוח, התאמה ליומן השער (`/__log`, בלי clear), הפרש pg_stat_statements (בלי איפוס),
  סריקות מלאות לפי טבלה, יומן המסד (עוצר על 40001) ומעבד לכל תהליך.
- המכסה של קמפיין חינמי היא 10. הסקריפטים מגדילים ב-SQL את המכסה רק של הריצה שהם יצרו עכשיו, כמו הפעלה בתשלום.
- הנתונים שנוצרים הם קמפיינים בשם "עומס ..." או "חידון עומס ..." של מנהלים `load-...@example.com`.
