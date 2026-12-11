# מערכת העיצוב של GiveMitz: מדריך קצר למסכים חדשים

כל מסך חדש נבנה מאותם חלקים כמו דף הבית, אשף הפתיחה, הדשבורד ודף הקמפיין. לא ממציאים צבע, גודל או כפתור חדש.
המקורות: `src/styles/tokens.css` (ערכים), `src/styles/system.css` (מחלקות `.ui-*`), `src/components/ui/kit.tsx` (רכיבי React).

## גופנים
- הגופנים נקראים רק דרך הטוקנים: `var(--font-sans)` לטקסט, `var(--font-num)` למספרים גדולים, `var(--font-logo)` ללוגו ול-"g" הגדולה. אסור לכתוב שם גופן ב-CSS של מסך.
- **Bingo** הוא גופן הלוגו (givemitz. וסימני ה-g). הבילד חותך אותו לאותיות לטיניות בלבד (‎~8KB, WOFF2, preload) ונכשל בלעדיו.
- **Polin** הוא גופן הטקסט (עם `ss01`). כשהקבצים נמצאים ב-`src/assets/fonts/polin/` הבילד חותך אותם לעברית + לטינית ומשתמש בהם; בלעדיהם הבילד מזהיר ("Polin files missing") ונשאר על Heebo.
- `scripts/check-font-licence.mjs` רץ אחרי כל בילד: דורש את Bingo, מתיר Polin, Heebo, Outfit וגופני הסטודיו עם רישיון, ונכשל על כל משפחה אחרת או על קובץ מותג שלא נחתך.

## סולם טיפוגרפיה (אפליקציה)
| תפקיד | גודל | משקל | מחלקה |
|---|---|---|---|
| כותרת עמוד (h1) | `clamp(26px, 3.4vw, 38px)` | `--fw-head` | `.ui-page-head h1` |
| כותרת כרטיס | 18px | `--fw-head` | `.ui-card__title` |
| כותרת חלק | 17px | `--fw-head` | `.ui-h3` |
| טקסט | 15–17px | `--fw-text` | ברירת מחדל |
| תווית שדה / כפתור | 15–16px | `--fw-ui` | `.ui-field__label`, `.ui-btn` |
| הערה קטנה | 13.5px | `--fw-text` | `.ui-fine`, `.ui-field__hint` |
| מספר גדול | 24–30px | `--fw-head` | `.ui-stat__v`, `.ui-facts dd` |
גדלי `--fs-display` / `--fs-h2` שמורים לדפי שיווק בלבד (דף הבית, ‎/for/*).

## צבע, פינות, צל
- צבעים רק מ-tokens: `--ink` (כותרות), `--text`/`--text-2`/`--muted` (טקסט), `--spark` (מותג, מילוי), `--spark-ink` (טקסט טורקיז), `--sun`/`--sky`/`--coral` (פעילות) עם `-soft` לרקע ו-`-ink` לטקסט עליו. בלי hex במסך.
- רקע עמוד `--paper`, כרטיס `--white`, קו `--line`/`--line-2`, שדה `--line-input` (ניגודיות 3:1).
- פינות: `--r-sm` שדות וכפתורים, `--r-md` שורות ופסים, `--r` אריחים, `--r-lg` כרטיסים וגיליונות, `--r-pill` צ'יפים. בלי px מעל 4.
- צל: `--sh-1` כרטיס, `--sh-2` ריחוף, `--sh-3` חלון. לא זוהר ולא צל צבעוני.
- משקלים: רק `--fw-light/text/meta/ui/head`. בלי 800.

## רכיבים לשימוש חוזר
- **ראש עמוד:** `<header className="ui-page-head"><div className="ui-page-head__t"><span className="ui-page-head__eyebrow">…</span><h1>…</h1><p className="ui-page-head__sub">…</p></div><div className="ui-page-head__acts">…</div></header>`
- **כפתורים:** `<Btn variant="primary|dark|ghost|soft|danger|wa" size="sm|lg">`; אייקון בלבד: `<IconBtn label>`; פעולה משנית בתוך טקסט: `className="ui-link"`.
- **בחירה:** 2–4 אפשרויות אחת מהן: `<Seg>`; סינון/בחירה מרובה/הצעות מהירות: `ui-chips` + `ui-chip` עם `aria-pressed`; כרטיס בחירה עם אייקון וסימון: `ui-opt`; אריח שנלחץ (ספרייה): `ui-tile`.
- **מבנה:** `ui-card` (+ `ui-card__title`, `ui-card__sub`), `ui-stack`, `ui-row`, `ui-grid-2/3/4`, `ui-inset` לבלוק רך בתוך כרטיס.
- **נתונים:** `ui-facts` (אריחי מספרים), `ui-stat`, `ui-table` בתוך `ui-scroll-x`, `Progress`.
- **מצבים:** טעינה `<Skel>`, ריק `<Empty icon title>`, שגיאה `<Banner tone="danger" action>`, מסך שלם `<StateScreen>`, הודעה `useToast()`, הדגמה `<DemoBadge>`.
- **טפסים:** `<Field>` או `ui-field` + `ui-input` / `ui-select` / `ui-textarea`; תיבת סימון עם `accent-color: var(--spark-ink)` ושטח מגע 44px.

## עשו / אל תעשו
- ✅ טלפון קודם (360–414px), אחר כך מחשב. שטח מגע 44px לפחות. מאפיינים לוגיים (`inline-start`) ל-RTL.
- ✅ תנועה רכה (`--ease-out`), תמיד עם `prefers-reduced-motion`. סיבוב קל (‎-4deg) לאייקונים במשבצת, כמו באשף.
- ✅ בדף הקמפיין הציבורי משתמשים בטוקנים של התבנית (`--sf`, `--tx`, `--accent`, `--on-accent`, `--tpl-r`) כדי שהרכיב ייראה נכון בכל שש התבניות.
- ✅ סימן ה-"g" של Bingo כקישוט רקע גדול ושקוף (`var(--font-logo)`), כמו בדף הבית.
- ❌ `<button>` בלי מחלקה משותפת (נבדק ב-`tests/brand-lint.test.ts`), hex, `var(--x, #fallback)` לטוקן שלא קיים, `font-weight: 800`, שם גופן ב-CSS.
- ❌ כפתור "בקרוב" לדבר שהשרת כבר נותן, ופקד שעובד לדבר שהשרת לא נותן.
- ❌ כותרת עמוד בגודל שיווקי (`--fs-h2`) בתוך האפליקציה.

בדיקות: `npm test` (כולל `brand-lint`, `design-system`, `brand-fonts`), `node scripts/check-contrast.mjs`, `npm run build` (בדיקת גופנים).
