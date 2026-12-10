# R10 | מתאם קריאה ציבורית חסכוני והכנה לקבלת עומס

בסיס העורך: R9, כל הקבצים הקודמים נשמרו. בסיס חוזה ציבורי: S50+R2, snapshot-publisher v14, SQL S41/V2. אין כאן איחוד R3 או SQL מועמד של Studio ל-staging, אין מיגרציה או פריסה. הוספנו מודול חדש עצמאי `integration/public-snapshot-client.mjs`.

## שילוב בפרונט Claude

הקם מופע אחד ברמת האפליקציה (לא בכל קומפוננטה). המודול קורא רק snapshot V2 ב-storage הציבורי, ללא auth, ללא timestamp ב-query, ללא קריאה ל-Edge או fallback ל-DB. כל רכיבי אותו slug חולקים fetch ותזמון. אין localStorage. אין שיתוף בין טאבים; מטמון הדפדפן/CDN עשוי לצמצם תעבורה אך לא הוכח בענן.

```js
import {createPublicSnapshotClient} from './integration/public-snapshot-client.mjs';
const publicSnapshots = createPublicSnapshotClient({projectUrl:'https://npzqmbtnmmdonupjpvlz.supabase.co'});
const stop = publicSnapshots.subscribe(slug, state => {
  // loading: skeleton; ready: render state.data only as text / safe components;
  // unavailable: clear ALL visible snapshot data and show localized notice.
});
// Unmount / route change: stop(); teardown app: publicSnapshots.dispose();
```

מצבי `loading`, `ready`, `unavailable`. קודי שגיאה `NOT_AVAILABLE`, `TEMPORARY`, `INVALID_OR_EXPIRED`, `INVALID_PAYLOAD`, `OLDER_SNAPSHOT`, `EXPIRED`. אין לדרוס נתונים ציבוריים באופטימיות לאחר דיווח. דיווחים, אימות פרופיל ומידע אישי נשארים במסלולי הכתיבה/קריאה המאומתים הקיימים. אין לצרף token ל-CDN; אין `innerHTML` מתוכן snapshot. אין להתייחס לנתון כזמן אמת; הצג generated_at, countdown לפי end_at, וסטטוס RUNNING/UPCOMING/ENDED. אין לטעון דרך `campaign-api` אם snapshot חסר. הלקוח אינו מנגנון הרשאות או גבול פרטיות במקום publisher.

רענון גלוי 90–120 שניות; אין רענון כשמסך מוסתר; חזרה למסך מרעננת אם הגיע המועד. חיבור ראשון מיידי, timeout 12 שניות, backoff עד 5 דקות+ג'יטר. 404/403/410 מסירים מידע ישן. גיל snapshot מקסימלי מוצע 20 דקות לקמפיין פעיל ו-3 ימים לסיום (החלטת מוצר לבדיקה, שעון מכשיר נדרש). אין הבטחת takedown מיידי מול CDN; אסור להחליש purge. ה-SQL מפרסם idle כל 15 דקות, ו-cache 90 שניות; החסימה היא guard בלבד ולא SLA. אם רוצים לשמור תוצאות היסטוריות מעבר ל-3 ימים, נדרש חוזה מוצר ופרטיות ייעודי.

## ראיות וקבלה

- `node --test tests/r10-snapshot.test.mjs` — מתאם עם fetch ו-clock מדומים, 16 בדיקות.
- `node tests/r10-traffic-simulation.mjs` — 14,000 מופעים מקומיים של המתאם, 40 slugs, 3 רכיבים לכל צופה, 10 דקות וירטואליות, תרחיש הגעות במהלך דקה. מודל cache יחיד עם TTL 90s; אינו CDN אמיתי. לא הופעלו 14,000 דפדפנים או שרת, ואין אומדן עלות מוכח. אין load בענן.
- `operations/r10_snapshot_health_readonly.sql` — מדדי תור/lease/כשל/Cron; due_candidates כולל משימות שאולי אינן זכאיות לפרסום לפי תנאי ה-claim. אין סודות.
- read-only staging: 0 jobs, 0 failures, 0 active Cron jobs, 0 active snapshot Cron jobs. אין פירוש שהשירות עומד בעומס; אין קמפיינים בתור. אין להפעיל Cron בלי סוד Job ב-Edge וב-Vault, מקור ותיאום מאומתים.

## שערי קבלה שנותרו (לא סומנו PASS)

1. לשלב במקור Claude בפועל ולהריץ בדפדפן (מסלול ציבורי ופרטי, מצב רשת חלשה, טאב מוסתר, ניתוק, מעבר slug, invalidation). לבדוק cache-hit בפועל ואי קריאה ל-DB לכל צופה.
2. לתאם secret ב-Dashboard/Vault ו-Cron, לאמת snapshot אמיתי והסרה; אין סודות בחבילה. publisher כיום תובע עד 20 jobs ומעבד סדרתית, lease 120s; למדוד p95/queue age לפני הגדלת מקביליות. אין לשנות lease או לפרסם ישירות מהלקוח. 40 קמפיינים אינם 40 קריאות DB לכל צופה אלא עבודה מחזורית למפרסם.
3. במחשב המשתמש, על DB בדיקות עם נתונים סינתטיים בלבד: 40 קמפיינים, 3,200/14,000 משתתפים; עומס הדרגתי 100→500→1000→3000 פעילים, בנפרד עומס קריאות וכתיבות, bursts של דיווחים ואישורים, retries ו-idempotency, תורים, p50/p95/p99, שגיאות, CPU/IO, freshness, CDN hit ratio. למדוד עלויות רק לפי שימוש אמיתי; אין להעמיס על staging בלי אישור.
4. עריכת Studio נשארת מקומית לפי R9; לא נבדקה קיבולת כתיבות, תמונות R2 או שמירת Studio בענן. מודולי v1 לא השתנו. אין GO מסחרי.
