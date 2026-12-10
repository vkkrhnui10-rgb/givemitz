# GiveMitz — Cloudflare R2 | מסירת חיבור תמונות ציבוריות

## מצב מאומת 25.11.2026
מקור: GiveMitz_S50_FINAL_STAGING_SOURCE.zip, כל SHA256SUMS.txt אומתו לפני השינוי. בפרויקט staging `npzqmbtnmmdonupjpvlz` הותקנה migration `20261125111527_r2_public_brand_media` ונפרסה פונקציה `campaign-media` v1. קוד שני הקבצים נבדק ב-readback. ה-DB עבר QA עם משתמשים וקמפיינים זמניים בטרנזקציה שבוטלה, לפני ואחרי ההתקנה; לאחר מכן 0 משתמשים ו-0 רשומות מדיה. HTTP ללא Origin מורשה החזיר 403. 213/213 בדיקות Node, מהן 11 חדשות. אין עדיין בדיקת PUT/GET מול חשבון R2 אמיתי או דפדפן של הפרונט העדכני. Security advisor: 38 ממצאי INFO מסוג RLS enabled no policy (חסימה מכוונת לגישה ישירה), ללא WARN/ERROR בתוצאה שנבדקה.

## מה משתנה
לוגו ותמונת שער המיועדים לפרסום: קריאה ישירה מ-CDN של Cloudflare, העלאה דרך Edge מאומת. הנתיב מוגבל לקמפיין ולסוג, והקובץ נרשם כ-ready רק אחרי PUT מוצלח. בקשה חוזרת עם אותו UUID ואותם בתים משתמשת באותו מפתח. שינוי גוף באותו UUID נדחה. המערכת מגבילה לוגו ל-512KiB, שער ל-2MiB, 60 הקצאות לבעלים ב-24 שעות, 200 הקצאות לקמפיין ו-3 ניסיונות כתיבה להקצאה שלא הושלמה. ההגבלות הן בחירות התחלתיות; נדרש ניטור/מדיניות מחיקת מדיה יתומה והקלה מבוקרת של מכסות בעתיד. אין מחיקה אוטומטית בשלב זה. בקשות ישנות ל-Supabase Storage נשארות נתמכות; אין העברה אוטומטית של אובייקטים ישנים. snapshot JSON, תמונות Studio בתוך מסמכים פרטיים, ומדיה פרטית של משתתפים אינם מועברים ל-R2 בשינוי הזה. אין להעלות אותם ל-bucket הציבורי.

## הפעלה
1. Cloudflare Dashboard > R2 Object Storage: צור bucket ייעודי, למשל `givemitz-public-media-staging` (יש לבחור שם זמין). חשבון R2 דורש הפעלה בחשבון המשתמש; אין לנו חיבור ניהולי ל-Cloudflare. בחר API token עם Object Read & Write לבאקט הזה בלבד. אין להעביר מפתחות דרך הצ'אט או Lovable frontend.
2. לצורך בדיקה בלבד ניתן להשתמש בכתובת public development URL של R2 (`r2.dev`). מסחרית: custom domain ייעודי למדיה בלבד, לא דומיין האפליקציה. הגדר HTTPS ו-Cache Rules מתאימים, `X-Content-Type-Options: nosniff`, CSP `default-src 'none'; sandbox`, ללא cookies וללא סקריפטים. בעת מחיקה/הסרה יש לבצע purge לנתיב המתאים. אין להפעיל public access על bucket עם מידע פרטי. אין צורך ב-CORS ל-PUT כי ההעלאה היא server-to-server. אם משתמשים בתמונות בקנבס, הגדר GET CORS רק ל-origin המורשה ובדוק export.
3. Supabase Dashboard > Edge Functions > Secrets: הגדר את המשתנים הבאים, לא בקוד המקור:
   - `GIVEMITZ_R2_ACCOUNT_ID`: Account ID (32 hex)
   - `GIVEMITZ_R2_PUBLIC_BUCKET`: שם ה-bucket
   - `GIVEMITZ_R2_ACCESS_KEY_ID`: R2 S3 Access Key ID
   - `GIVEMITZ_R2_SECRET_ACCESS_KEY`: R2 S3 Secret Access Key
   - `GIVEMITZ_R2_PUBLIC_ORIGIN`: כתובת HTTPS בלבד, ללא slash סופי/נתיב/פרמטרים
   - `GIVEMITZ_ALLOWED_ORIGINS`: כתובות פרונט מורשות מדויקות (שמור קיימות; לא wildcard)
   - `GIVEMITZ_R2_ENABLED`: השאר false עד שה-bucket והפרונט מוכנים, לאחר מכן true בסביבת staging בלבד.
4. לפרונט של קלוד/Lovable: העתק `integration/campaign-media-client.mjs`. במסך לוגו/שער, לאחר בחירת תמונה המיועדת לפרסום, בצע דחיסה וניקוי metadata (decode/re-encode מקומית) לתוך JPG/PNG/WebP בגודל מותר. קרא `uploadCampaignMedia({supabaseUrl,publishableKey,getAccessToken,campaignId,kind,file,requestId})`. requestId = crypto.randomUUID() פעם אחת לכל קובץ; ב-retry השתמש באותו מזהה ואותם בתים. לאחר הצלחה, שמור `public_url` ב-`logo_url` או `cover_url` דרך `admin-update-campaign` עם `expected_version`. במקרה conflict טען גרסה עדכנית לפני שמירה; במקרה 503 הצג הודעה ולא כתובת מזויפת. אין להציג העלאה כאילו הצליחה לפני תשובת השרת. הוסף למסלול הקיים feature switch של הפרונט; אל תעביר אותו ל-R2 לפני הקבלה. אין fallback שקט ל-Supabase במקרה כשל ב-R2.
5. בדיקת קבלה אמיתית: חשבון QA מאומת, העלאת לוגו ושער, GET מה-CDN עם MIME נכון ו-Cache-Control, שמירת כתובת בקמפיין, תצוגה בדשבורד וב-snapshot פומבי לאחר פרסום; בידוד שני קמפיינים, MIME אסור, גודל יתר, retry, תקלות ספק, no-origin ו-OAuth, CORS ו-cache purge. ודא שהחשבון לא מתקרב למכסה, ושהקבצים שהוחלפו ניתנים להסרה בתהליך תפעולי. נדרשת בדיקת תוכן תמונה מלאה/מידות ו-policy להסרת מידע לפני GO מסחרי: קוד השרת כרגע בודק חתימות בסיסיות ומגבלת בתים ולא מפענח תמונה מלאה. ה-bucket הציבורי הוא לפריטים שמנהל אישר כציבוריים בלבד.

## אימות מקור
- migration SHA256: a6ab90a1d46f312813f8125a51803ca0bb6d636da19d17136a75d44e49d4d23b
- edge index.ts SHA256: fb7948ffcd11718b98bdee2aa344466a911d582a40f9eaae0364896b65f299f5
- edge core.mjs SHA256: 62817eab4a3518f1f4bfcdd2b8a4f01782d2ae6a037937e8b240e3ddeacd6f2d
- bundle returned by deploy: ef75fde76cc5950f09ed09d1e63c3373a3250ebcdf9a7421d175a7f7eb614b1a
- tests/r2_media_pg17.sql SHA256: 8d2ac6d1b91d5eee1eb41f28b477f818fae9ac1d5d71a23d38c97b05b961e1a1
- מקורות: https://developers.cloudflare.com/r2/api/s3/api/ ; https://developers.cloudflare.com/r2/reference/consistency/ ; https://developers.cloudflare.com/r2/api/s3/presigned-urls/

מצב: STAGING_DEPLOYED / R2_ACCOUNT_CONFIGURATION_AND_LIVE_ACCEPTANCE_REQUIRED. לא production GO.
