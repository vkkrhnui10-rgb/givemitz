# מערכת שלמה על המחשב

מרימה מסד PostgreSQL זמני עם כל השרשרת, PostgREST, את 13 פונקציות השרת (Deno) ואת האתר, בלי חשבון ובלי רשת חיצונית.
כך אפשר לעבור על מסע אמיתי (הרשמה, קמפיין, הצטרפות, דיווח, אישור, חידון) בלי נתוני דמה ובלי לגעת ב-staging.

    export DENO=/path/to/deno POSTGREST=/path/to/postgrest
    bash scripts/stack/stack.sh start      # מסד, פונקציות ושער
    bash scripts/stack/stack.sh site       # בניית האתר מול השרת המקומי
    # https://localhost
    bash scripts/stack/stack.sh functions  # אחרי שינוי בקוד השרת
    bash scripts/stack/stack.sh down       # עוצר, המסד נשמר
    bash scripts/stack/stack.sh stop       # עוצר ומוחק

מה מקומי ולא אמיתי: אימות הכניסה, האחסון, בדיקת "אני לא רובוט" וערוץ הזמן האמת נמצאים ב-`gateway.mjs`.
הם מחקים את התשובות של Supabase, כולל שתי נקודות שהפילו אותנו: קובץ חסר חוזר כ-400, ועדכון או מחיקה בלי WHERE נדחים.
הסודות נוצרים בכל התקנה ונשמרים רק ב-`GM_STACK_DIR`. דרוש root (שורה ב-/etc/hosts ופורט 443).
