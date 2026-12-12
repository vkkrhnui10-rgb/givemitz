# GiveMitz: דוח קבלה סופי (FINAL_ACCEPTANCE), 11.12.2026

**סוקר:** Worker 6, סקירה עצמאית. לא כתבתי קוד במערכת הזאת ולא שיניתי קוד מוצר בסקירה.
**בסיס:** `claude/integration` @ `eb6d6d2` (ענף `claude/ws-review`).
**staging:** givemitz-staging `npzqmbtnmmdonupjpvlz` בלבד. קריאה, ובדיקות בתוך BEGIN…ROLLBACK (לפי ההרשאה של הבעלים). לא הוחל שום candidate, לא נפרסה שום פונקציה, לא שונו סודות או הגדרות.
**סטטוס: COMMERCIAL NO GO** (לא השתנה).

## כללי הקריאה של הדוח
- **PASS** רק כשיש ראיה שאני הרצתי או קראתי בעצמי (פקודה + פלט, או קובץ + שורה). ראיה של עובד אחר מצוטטת בשמה ומסומנת "(ראיה קודמת)".
- **אין בסביבה הזאת דפדפן** (Playwright/Chromium לא מותקנים, `~/.cache/ms-playwright` חסר) **ואין HTTPS מהקונטיינר ל-`*.supabase.co`**. לכן אף זרימת UI לא נבדקה בטלפון או בדסקטופ, ואף קריאת HTTP לפונקציית Edge לא נבדקה. בדיקות jsdom (vitest) הן ראיה חלקית בלבד.
- לכל יכולת יש שני פסקים:
  - **שרת/DB:** ה-RPC וה-SQL שהיכולת נשענת עליהם (PG16 מקומי ו/או staging PG17).
  - **קצה לקצה:** Edge + UI + טלפון ודסקטופ. בלי דפדפן ובלי HTTP אין כאן PASS לאף יכולת עם ממשק.
- "FAIL — waits on owner: …" = הפריט חסום על פעולה או החלטה של הבעלים, לא על באג.

---

## 1. ריצות שהרצתי בעצמי (02:25–02:35 UTC)

| פקודה | תוצאה |
|---|---|
| `npx tsc -b` | exit 0, בלי פלט |
| `npm test` (vitest) | **25 קבצים, 209/209 עברו**, exit 0 |
| `npm run build` | exit 0. `dist`: 22 קבצי פונט (5 Heebo + 17 פונטי סטודיו). `OK: no Polin / Bingo font file, @font-face or url()`. אזהרה: השם `Bingo` מופיע ב-`StartPage` (שם בלבד, בלי קובץ) |
| `npm run build:public` | exit 0. 5 קבצי Heebo בלבד. אותה אזהרת שם Bingo. אחר כך `git checkout -- dist-public && git clean -fd dist-public` (שוחזר למצב המחויב) |
| `npm run build:staging` | exit 0. 22 קבצי פונט. בדיקה של `dist`, `dist-staging`, `dist-public`: **0 התאמות** ל-`service_role` / `sb_secret_` / `SERVICE_ROLE`. **0 טוקני JWT** בבילד. בבילד יש רק את כתובת הפרויקט ומפתח `sb_publishable_…`. `.env.staging` מכיל רק `VITE_GM_SUPABASE_URL` ו-`VITE_GM_PUBLISHABLE_KEY` (בלי מפתח Turnstile ובלי `VITE_GM_ACCEPTED`) |
| `backend/unified: node --test tests/*.test.mjs` | **569/569 עברו**, 0 נכשלו, exit 0 |
| `backend/operations: python3 r34_verify_release.py` | `VERIFIED SOURCE ONLY: 46 baseline migrations, 29 ordered candidates, 3 manual operator files. NO SQL EXECUTED.` exit 0 |
| `git log --name-status -- backend/unified/supabase/migrations backend/unified/supabase/candidates` | **אף מיגרציה או candidate לא נערכו (M/D/R) מעולם.** מאז ההחלה הראשונה (10.12 20:50 UTC) נוספו רק קבצים חדשים |

### 1.1 DB מקומי חד-פעמי (PG 16.15, `/tmp/pg16-w6`, פורט 54336)
- `PGSOCK=/tmp/pg16-w6/sock PGPORT=54336 tools/local_pg16_harness.sh`: בסיס + 46 מיגרציות (שתי מיגרציות scheduler מדולגות בכוונה ע"י הרתמה) + **כל 29 ה-candidates** → `rebuilt`. התוצאה: 173 פונקציות ו-56 טבלאות ב-public.
- (`tools/local_pg16_harness_env.sh` נכשל באשכול טרי עם `role "anon" does not exist`, כי בשונה מהרתמה הראשית הוא לא יוצר את ה-roles. ראו D10.)
- כל `*_pg17.sql` רץ על עותק טרי (`create database t template gm_tpl`) עם `ON_ERROR_STOP=1`. קבצים שאין בהם ROLLBACK (`r2_media`, `s41`, `s42`, `s46`–`s50`) עטפתי ב-BEGIN…ROLLBACK:

| קובץ | תוצאה |
|---|---|
| e2e_flow_staging, private_proof (`R3_DB_QA_PASS`), pro, r13, r17, r27, r28_history, r29, r31, r33, r36 (`…PASS`), r37 (`…PASS`), r45, r46, r48, r49 (`R49 PASS`), r49_staging (`R49 STAGING PASS`), r50, r51 (`R51 PASS`), r52 (`R52_DB_QA_PASS`), r53 (`R53_DB_QA_PASS`), r54 (`R54_DB_QA_PASS`), r55 (`R55_DB_QA_PASS`) | **PASS** (rc=0) |
| r2_media (`R2_DB_QA_PASS`), s41 (`S41_INTEGRATED_SERVICE_ROLE_PASS`), s42 (`S42_…PASS`), s46, s47, s48, s49, s50 (עטופים) | **PASS** (rc=0). אחרי ה-ROLLBACK: 0 משתמשים ו-0 קמפיינים |
| r35_creation_idempotency | **נדחה ע"י ה-preflight שלו** (rc=3, `column "active" does not exist`: ה-preflight דורש PG17 מקומי, וב-stub המקומי ל-`cron.job` אין עמודת `active`). לא עקפתי. ראו D11 |
| s41 בלי עטיפה | `QA not service role` (rc=3). זו בקרה שלילית צפויה, כי `SET LOCAL` מחוץ לטרנזקציה לא חל |

**31/32 PASS. אחד (r35) נדחה ע"י ה-preflight.** בקרה שלילית: קובץ שזורק שגיאה מחזיר rc≠0 (r35, s41 בלי עטיפה).

### 1.2 staging (PG 17.12). הקריאות שלי, לפי הסדר
1. `list_migrations`: **72** = 46 בסיס + 26 candidates (R3…R52). האחרונה: `20261211015005 r52_snapshot_proof_type_candidate`. **R53, R54 ו-R55 לא הוחלו.** אישרתי: `gm_r28_studio_history_document_check` עדיין `schema = '2'` בלבד, ו-`to_regclass('public.gm_r54_quiz_keys')` = null.
2. טביעת קטלוג: `count||md5(string_agg(name(args)=md5(pg_get_functiondef)))` על כל הפונקציות ב-public:
   - staging: `165 2c748bd7f8e23aec4fd242ddb5bdcec3`
   - DB מקומי שבניתי עד R52 בלבד: `165 2c748bd7f8e23aec4fd242ddb5bdcec3`. **זהה.** גם הטבלאות זהות: 55 מול 55.
3. ספירות בהתחלה: users 0, campaigns 0, payment_orders 0, gm_platform_operators 0, audit_events 0, `cron.job` **0**.
4. בקרה שלילית: `BEGIN; DO … RAISE EXCEPTION 'W6_NEGATIVE_CONTROL_EXPECTED_FAILURE'; ROLLBACK;` → השגיאה חזרה (P0001). כלומר קריאה שעוברת בלי שגיאה = כל ה-assertions עברו.
5. בדיקות בתוך BEGIN…ROLLBACK:

| בדיקה | תוצאה | users/campaigns אחר כך |
|---|---|---|
| r52_snapshot_proof_type | **PASS** | 0/0 |
| e2e_flow_staging (הקובץ כמו שהוא) | **FAIL, צפוי:** `42501 Document unavailable` ב-`gm_r28_studio_history_read`, בשורה 32 של בלוק ה-DO (היסטוריה של schema-1 צריכה את R53). כל הצעדים לפניו עברו: אשף (MANUAL/AUTO), זר לא קורא קמפיין, דרגות, הזמנת מדריך ואישור, הפעלה חינמית (10), הצטרפות ×2, אישור אוטומטי עם ניקוד מיידי, תור המדריך ואישור, סה"כ 15, יעד אישי פרטי, סנאפשוט v2 (דרגות, בלי שמות כשהם מוסתרים, נקודות 15), שמירת סטודיו ×2 וקריאה חוזרת | 0/0, 0 orders |
| זנב e2e (נגזר: אותם צעדים בלי שתי שורות ההיסטוריה ובלי ה-UPDATE של שעון הכפל) | **PASS**: שמירה וקריאה של סטודיו, זר נחסם, `gm_r49_double_hour start` → active, ביטול מדריך וחסימה שלו | 0/0 |
| private_proof | **PASS** (כולל: הסנאפשוט מכיל `REQUIRED`, ואין בו path, hash או id של הוכחה) | 0/0 |
| r48_personal_goal | **PASS** | 0/0, audit 0 |
| r50_paid_activation_window | **PASS** | 0/0, orders 0 |
| r51_late_paid_activation | **PASS** | 0/0, orders 0 |
| s41_integrated (עטוף) | **PASS** (כולל P2302 להגרלה, ו-0 פונקציות `gm_*` שזמינות להרצה ע"י anon/authenticated) | 0/0, orders 0, operators 0, audit 0, submissions 0, ledger 0 |
| r49_double_hour_staging | לא הרצתי. ב-11.12 הקריאה נתקעה על שאלת אישור של Supabase, ולא ניסיתי שוב לפי ההנחיה. ראיה קודמת: PASS ב-`stage2_staging_tests_2026-12-10.md` | — |

6. **מצב סופי (02:31:17 UTC):** migrations 72, אחרונה 20261211015005, **auth.users 0, campaigns 0, payment_orders 0, gm_platform_operators 0, audit_events 0**, storage.objects 0, cron.job 0.

### 1.3 Edge על staging
`list_edge_functions` (כולן verify_jwt=false): campaign-api v27, snapshot-publisher v16, studio-editor v4, campaign-media v3, campaign-workspace v9, grow-make-billing v5, givemitz-mcp v2. **campaign-proof ו-campaign-seo לא נפרסו.**

| פונקציה | איך אומת | תוצאה |
|---|---|---|
| campaign-api v27 | `get_edge_function` שלי, sha256 מתוך ה-JSON מול הענף | `campaign-api/index.ts` ce85c323… = ce85c323…, `_shared/final-ticket-wallet.mjs` e90866f1… =, `_shared/reward-shop.mjs` 5eb1c18c… =. **3/3 MATCH** |
| snapshot-publisher v16 | `get_edge_function` שלי. קראתי את הקוד, השורות הייחודיות קיימות בענף, וההעתק ב-`/home/claude/deployed-after` זהה בבתים לקובץ בענף (`cmp`) | MATCH. hash מתוך ה-JSON לא חושב בנפרד |
| studio-editor v4, campaign-media v3 (3 קבצים), campaign-workspace v9 (9 קבצים) | ההעתקים ב-`/home/claude/deployed-after/` (ראיה קודמת: `staging_deploy_2026-12-11.md`), מול sha256 שחישבתי בענף | MATCH |
| campaign-workspace/messages.mjs | אותה שיטה | **MISMATCH**: פרוס 513d97e1…, ענף c9f9a2b1… (מעבר `\u202x` לתווי bidi מילוליים, ראו D2) |
| grow-make-billing v5, givemitz-mcp v2 | ראיה קודמת (`edge_drift_2026-12-10.txt`) | MATCH, לא אומת מחדש |

---

## 2. טבלת יכולות

| # | יכולת | שרת/DB | קצה לקצה | ראיה |
|---|---|---|---|---|
| 1 | הרשמה (signup) | **FAIL**: אין ראיה. הבדיקות יוצרות `auth.users` כ-fixture, ו-Supabase Auth (מייל, אימות, MFA) לא נבדק | **FAIL — waits on owner:** הגדרות Auth, MFA ו-Turnstile בדשבורד. אין דפדפן | `tests/live-adapter.test.ts` ("signed out: owner calls are forbidden") היא jsdom בלבד |
| 2 | אשף יצירה | **PASS** | FAIL (אין Edge ואין דפדפן) | staging: e2e (מצבי AUTO/MANUAL), s41 (צורת האשף, 2 קבוצות, 2 משימות). מקומי: s41 |
| 3 | קמפיין חינמי | **PASS** | FAIL | staging: `gm_activate_free` → participant_limit 10 (e2e, s41) |
| 4 | הצטרפות משתתף | **PASS** | **FAIL — waits on owner:** מפתח Turnstile. בלי site key ההצטרפות חסומה בכוונה, ו-`.env.staging` בלי מפתח | staging: `gm_enroll_with_recovery` ×2 (e2e, s41). `src/api/index.ts:16` (`enrollment: !!cfg.turnstileSiteKey`) |
| 5 | דיווח | **PASS** | FAIL | staging s41: מגבלה יומית `DAILY_LIMIT_REACHED`, batch, היסטוריה פרטית, זר נחסם. vitest: UUID נשמר בניסיון חוזר (jsdom) |
| 6 | אישור ידני | **PASS** | FAIL | staging: מדריך מאשר את הקבוצה שלו (e2e). אישור ודחייה ב-batch, וזר FORBIDDEN (s41) |
| 7 | אישור אוטומטי | **PASS** | **FAIL — waits on owner:** שער `auto-approval` ב-`VITE_GM_ACCEPTED` לא פתוח בבילד של staging | staging e2e: משימת AUTO מאושרת עם שורת ledger אחת. `src/config/live.ts:37` |
| 8 | דף ציבורי | **PASS** (projection + allow-list) | **FAIL — waits on owner:** אין cron ב-staging (`cron.job`=0) ואין אובייקט ציבורי (`storage.objects`=0), כי ה-publisher מעולם לא הורץ. אין דפדפן | staging: s41 (hidden/initials/full והחזרה ל-hidden, בלי profile ids), e2e. `snapshot-publisher/index.ts:94,152,190,195` |
| 9 | מסך גדול: מצב פתיחה ומצב תוצאות | PASS (אותו סנאפשוט כמו #8) | FAIL. jsdom בלבד, לא נבדק על מקרן או בדפדפן | vitest `tests/screen-modes.test.tsx`, 9 בדיקות (רצפים ≤3, results בלי הצטרפויות, פרטיות hidden/initials, reduced motion) |
| 10 | דרגות (levels) | **PASS** | FAIL | staging e2e: `campaign.levels` בסנאפשוט = מה שנשמר. מקומי r46. vitest levels/live-adapter |
| 11 | יעד אישי (פרטי) | **PASS** | FAIL | staging r48 (פרטי, credential בלבד, זר נחסם, לא בסנאפשוט ולא ברשומת הבעלים). ראו D9 על חולשה בבדיקה |
| 12 | שעת כפל | **PASS** | FAIL | מקומי: r49 ו-r49_staging PASS. staging: `start` → active (הזנב הנגזר שלי). ניקוד ×2 ב-staging: ראיה קודמת `stage2_staging_tests_2026-12-10.md`. ב-11.12 לא הורץ שוב (קריאה תקועה) |
| 13a | סטודיו: שמירה | **PASS** | FAIL | staging e2e: שמירה v1→v2, `get` מחזיר version 2, זר `insufficient_privilege`. vitest studio/studio-ui (jsdom) |
| 13b | סטודיו: היסטוריה | **FAIL** (staging): `42501 Document unavailable` (הריצה שלי). מקומי עם R53: PASS | **FAIL — waits on owner:** אישור R53 ודגל `GIVEMITZ_R28_STUDIO_HISTORY_ENABLED`. **ובנוסף באג אמיתי D1:** אין ממשק היסטוריה בסטודיו החדש | e2e ב-staging. `studio-editor/index.ts:19`. `src/api/live/studio.ts` (אין קריאת history). `FlyerEditor.tsx:162` (undo/redo בלבד) |
| 13c | סטודיו: הורדה וייצוא | — (צד לקוח) | **FAIL**: אין ראיה. ב-jsdom אין canvas (`HTMLCanvasElement.getContext not implemented` בפלט של vitest) | `ExportSheet.tsx:66,96` לא נבדק בפועל |
| 14 | צוות והרשאות | **PASS** | FAIL | staging e2e: הזמנה, קבלה, תור לפי היקף, אישור, ביטול → חסימה. private_proof: מדריך של קבוצה קודמת נחסם |
| 15a | תשלום: חלון 30 יום והפעלה מאוחרת (אפשרות א) | **PASS** | **FAIL — waits on owner:** sandbox של Grow ו-Make | staging r50: תשלום לא מתחיל קמפיין, `activate_by = verified+30d`, ההפעלה בלחיצה. r51: איחור של 40 יום → deadline = verified+60d (30 יום מסוף החלון). 70 יום → נדחה בלי שינוי. אין cron ב-R50 עד R55 (grep). UI: `src/pages/dashboard/ctx.ts:25-32` |
| 15b | הקופה נשארת סגורה | **PASS** | **PASS** (קוד + בילד) | `src/api/index.ts:16` (`checkout: !!cfg.accepted?.billing`). ב-`.env.staging` אין `VITE_GM_ACCEPTED`. `grow-make-billing/index.ts:41` (sandbox בלבד, אחרת 503) |
| 16 | סוג הוכחה בדף הציבורי | **PASS** | FAIL (UI ב-jsdom בלבד) | staging r52 + private_proof (רק `proof_mode`, בלי פרטים). `snapshot-publisher/index.ts:180` (enum בלבד, נפרס v16 = ענף). `src/components/campaign/modules.tsx:42-45`. ראו D6 |
| 17 | אתגר יומי | PASS מקומי (r54). **לא קיים ב-staging** | **FAIL — waits on owner:** אישור R53, ואחריו R54 | `r54_modules_pg17` מקומי PASS. staging: `gm_r54_quiz_keys` null |
| 18 | משימת בזק | כמו #17 | **FAIL — waits on owner:** R53/R54 | כמו #17 |
| 19 | חידון | כמו #17 | **FAIL — waits on owner:** R53/R54 | כמו #17. vitest: התשובה הנכונה לא נחשפת (jsdom) |
| 20 | חנות פרסים | PASS (r31 ב-staging, ראיה קודמת. r54 מקומי: רכישה לא משנה דירוג) | **FAIL — waits on owner:** הדגל `GIVEMITZ_R30_REWARD_SHOP_ENABLED`. **ובנוסף D5:** אין ממשק בעלים לניהול החנות | `r54_modules_pg17.sql:133-147`, `r31…:28`. `campaign-api/index.ts:407,584`. `requests/ws-modules.md:217` |
| 21 | הגרלות וגלגל נעולים | **PASS** | **PASS** (נעילה בשרת + ממשק נעול) | staging s41: `random_raffle` → P2302, `raffle_tickets.locked=true`. `src/api/live/mappers.ts:166` (`legalApproved:false`). `src/api/live/modules.ts:25` (`raffles:false, wheel:false`). `Features.tsx:81` |
| 22 | ביצועים בקנה מידה | PASS מקומי עם R55 (ראיה קודמת: `w5_load_and_explain.md`, `w1b_r55_load.txt`: 50 קמפיינים ו-6,000 משתתפים, 0 deadlocks, מסכים שטוחים ב-×2) | **FAIL**: R55 (deadlocks בין מאשרים, ושאילתות שגדלות עם כל הפלטפורמה: team dashboard, feed של הסנאפשוט) **לא ב-staging**. Lighthouse מובייל ≥90 לא נמדד (האחרון 63–71) | `w5_bundle.md` ("Lighthouse was NOT run"). staging migrations 72 |
| 23 | אבטחה | PASS לחלקים שנבדקו: 0 `gm_*` ל-anon/authenticated (s41 staging), אין service role ואין סוד בבילד (סריקה שלי), allow-list בסנאפשוט, W5 S2–S6 הוחלו ונפרסו (`campaign-api/index.ts:462-472,696-699,930-932`, v27 = ענף) | **FAIL**: אין בדיקת HTTP חיה. אין rate limit לפי IP ב-Edge (S7). אין CSP (S12). **waits on owner:** Turnstile, MFA, הגדרות Auth | `w5_security_review.md`. `w5_advisors.md` (ראיה קודמת: INFO בלבד) |
| 24 | נגישות (WCAG AA) | — | **FAIL**: jsdom ו-axe בלבד. בלי דפדפן, בלי קורא מסך, בלי ניגודיות מרונדרת. חריגות ידועות: Pricing בלי h1, `.wz__prog` (D7) | `tests/a11y-sweep.test.tsx:34-40` (KNOWN). `w4_axe_results.md`. `w4_contrast.md` (R6 הוחל: `--on-color` ב-`dashboard.css:238,262,312`, `campaign-page.css:558`) |
| 25 | פונטים ורישיונות | **PASS** | **PASS** (בילד) | 3 בילדים: אין קובץ, `@font-face` או `url()` של Polin או Bingo. 17 פונטי סטודיו + 17 קבצי רישיון OFL ב-`public/studio-fonts/licenses/`. Heebo ב-OFL. השם Bingo עדיין מופיע (D8) |
| 26 | התאמה בין staging לענף | **PASS** עד R52 (טביעת קטלוג זהה) | **FAIL**: R53–R55 לא הוחלו. `campaign-workspace/messages.mjs` MISMATCH. campaign-proof ו-campaign-seo לא נפרסו | §1.2, §1.3 |

### סיכום ספירה
- **שרת/DB (26 שורות עם פסק שרת. ל-13c, 22 ו-24 אין פסק שרת נפרד):** **PASS 21** (2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13a, 14, 15a, 15b, 16, 20, 21, 23 חלקי, 25, 26) · **FAIL 5** (1 signup, 13b היסטוריה ב-staging, 17–19 שעוברים מקומית אבל לא קיימים ב-staging).
- **קצה לקצה (29 שורות):** **PASS 3** (15b, 21, 25) · **FAIL 26**:
  - **11 מסומנים "waits on owner"**: 1, 4, 7, 8, 13b, 15a, 17, 18, 19, 20, 23.
  - **15 נכשלים בגלל חוסר ראיה (אין דפדפן ואין HTTP) או ליקוי**: 2, 3, 5, 6, 9, 10, 11, 12, 13a, 13c, 14, 16, 22, 24, 26. ב-22 וב-26 חלק מהחסר תלוי באישור R53.

---

## 3. התאמה לכללי הבעלים

| כלל | פסק | ראיה |
|---|---|---|
| Supabase Free, חיסכון במשאבים | PASS (עיצוב) | אין realtime ואין cron חדש. publisher עם גלים מוגבלים (`PUBLISH_MAX_JOBS` 20, מקבילות 4) |
| סנאפשוט ציבורי דרך CDN עם throttle, בלי realtime | **PASS** | `grep '\.channel(\|postgres_changes\|realtime'` ב-src: אין מנוי. `public-snapshot-client.mjs`: POLL=90s + jitter, 20s/10s בסוף, עוצר כשהלשונית מוסתרת, backoff עד 5 דק', `credentials:'omit'` |
| אין שאילתות שגדלות עם כל הפלטפורמה | **FAIL ב-staging** (PASS מקומי עם R55) | `w1b_r55_load.txt`: team_dashboard 91.6ms/143,934 buffers, גדל ל-170,935 ב-×2. עם R55: 3.6ms ושטוח. R55 לא הוחל |
| מנוע ניקוד אחד, מסלול דיווח ושחזור אחד | **PASS** | R54: "No new score/points table". מכפילים ב-trigger על `score_ledger`, וזה נבדק מקומית: "multipliers stacked", "double hour broken". החנות לא נוגעת ב-ledger |
| אין דמו שמוצג כאמיתי | **PASS** (קוד + jsdom) | `CampaignPage.tsx:524-526` (באנר דמו רק כש-`api.mode==='demo'` או בקמפיין לדוגמה). vitest "campaign page shows the 'no server' demo banner only in demo mode". `live-adapter`: "a removed or stale snapshot is 'unavailable', never old data and never demo" |
| אין PASS בלי ראיה | נשמר בדוח הזה | — |
| אין סודות ואין service role בקליינט | **PASS** | סריקת בילדים (§1). ב-src אין `service_role`. `scripts/sync-integration.mjs:23` חוסם קוד שרת |
| פונטים בלי רישיון לא נכנסים לבילד | **PASS** (עם הערה D8) | §1, #25 |
| מיגרציות שהוחלו לא נערכות, ו-candidates חדשים עם drift guard בתוכנית השחרור | **PASS** | git log (אין M/D/R). `r34_verify_release.py` 29 בסדר. ב-R50–R55 יש 40 שורות של `md5(`/DRIFT |
| COMMERCIAL NO GO | **PASS** | לא שונה |
| כל שינוי UI עובד בטלפון ובדסקטופ | **FAIL** (אין ראיה) | אין דפדפן. `w4_responsive_audit.md` הוא סטטי בלבד ומציין בעצמו שאין בדיקה חזותית |
| החלטת 10.12: אפשרות א | **PASS** (שרת, staging) | r50/r51 על staging (§1.2). ראו שאלה ב-§5 על היום ה-60 |
| החלטת 10.12: proof_mode כסוג בלבד | **PASS** (שרת + Edge) | r52 + private_proof על staging. `snapshot-publisher/index.ts:180` |

### הגדרת "גמור" של הבעלים
| תנאי | פסק |
|---|---|
| `claude/integration` ירוק בכל הבדיקות | **PASS** (§1: tsc, 209/209, 569/569, 3 בילדים, release verify, 31/32 pg17 ו-r35 נדחה ע"י ה-preflight שלו) |
| staging תואם לענף | **FAIL** (#26) |
| אין FAIL ב-FINAL_ACCEPTANCE חוץ מפריטים שמחכים לבעלים | **FAIL** (ליקויים D1–D8 בהמשך, ו-UI בלי דפדפן) |
| הארטיפקט הציבורי מעודכן | **FAIL**: `dist-public` בגיט הוא מ-`506d1d1` (22.11), ומאז יש 112 קומיטים ב-src. HANDOFF עצמו אומר שהארטיפקט לא כולל קומיטים מ-`3bc2ae6` והלאה |
| HANDOFF.md מסכם במסך אחד מה נשאר ל-GO | **FAIL**: HANDOFF מיושן (72 בדיקות במקום 209, 528 במקום 569, candidates עד R47 במקום R55, staging "R3 עד R47" במקום R52) |

---

## 4. ליקויים אמיתיים (לא פריטי בעלים)

| # | חומרה | ליקוי | ראיה |
|---|---|---|---|
| D1 | בינונית | **היסטוריית גרסאות בסטודיו לא מחוברת ב-UI החדש.** "היסטוריה" ב-FlyerEditor היא undo/redo מקומי. `src/api/live/studio.ts` לא קורא ל-`history-list`/`history-get`. גם אחרי R53 והדגל, אין ממשק להציג גרסאות קודמות | `FlyerEditor.tsx:162-175`, `studio.ts` (save/remove/brand בלבד). רק `demoStudio` שומר גרסאות |
| D2 | נמוכה | `campaign-workspace/messages.mjs` ב-staging שונה מהענף: ה-escapes `‪-‮⁦-⁩` הגיעו לשרת כתווי bidi מילוליים. המשמעות זהה, אבל הבתים שונים ובקוד המקור יש תווי bidi. התיקון המוצע (`String.fromCharCode`) לא הוחל בענף | `staging_deploy_2026-12-11.md` §3. sha פרוס 513d97e1… מול ענף c9f9a2b1… |
| D3 | נמוכה | `HANDOFF.md` מיושן (מספרים ומצב) | §3 |
| D4 | נמוכה | `dist-public` המחויב מיושן (מ-22.11). הארטיפקט הציבורי לא עודכן | `git log -1 -- dist-public` = 506d1d1. `requests/ws-perf.md:8-11` |
| D5 | בינונית | **חנות פרסים בלי ממשק בעלים** (קטלוג, הפעלה, הזמנות). גם אחרי הדגל, החנות לא תיפתח מהמוצר | `requests/ws-modules.md:217-219`. `Features.tsx:119-120` מציג סטטוס לקריאה בלבד |
| D6 | נמוכה (סמויה) | משימה עם `proof_mode=REQUIRED` מציגה "דורש תמונה", אבל לזרימת הדיווח אין העלאת תמונה, והשרת דוחה `gm_submit` בלי הוכחה (`invalid_parameter_value`, נבדק ב-private_proof). כרגע הבעלים לא יכול לסמן REQUIRED מה-UI (אין כתיבה של proof_mode ב-liveAdapter), ולכן זה עולה רק אם REQUIRED נקבע בדרך אחרת | `private_proof_pg17.sql:15`, `mappers.ts:55` (קריאה בלבד), `requests/ws-modules.md:220-222` |
| D7 | נמוכה | נגישות: לדף Pricing אין `<h1>`. `aria-label` על div (`.wz__prog` ב-StartPage) | `tests/a11y-sweep.test.tsx:37-39` (KNOWN) |
| D8 | נמוכה | השם `Bingo` עדיין ב-font-family (בלי קובץ. אם הפונט מותקן אצל המבקר, הוא ישמש). W4-R1 לא הושלם | `src/pages/start/start.css:3`, `src/pages/start/glyphs.tsx:7`. אזהרת `check-font-licence` בכל בילד |
| D9 | נמוכה (בדיקה) | ב-r48 בדיקת הדליפה של היעד לסנאפשוט חלשה: `LIKE '%120%' AND LIKE '%"goal": 120%'` לא תתפוס דליפה בשם מפתח אחר | `r48_personal_goal_pg17.sql` (שורת "goal leaked to snapshot") |
| D10 | נמוכה (כלים) | `tools/local_pg16_harness_env.sh` לא יוצר את ה-roles anon, authenticated ו-service_role, ולכן נכשל באשכול טרי | ההרצה שלי: `role "anon" does not exist` |
| D11 | נמוכה (כלים) | אי אפשר להריץ את `r35_creation_idempotency_pg17.sql` ברתמה המקומית (ה-preflight דורש PG17, וב-stub של `cron.job` אין `active`). אין לבדיקה הזאת סביבה זמינה | §1.1 |
| D12 | נמוכה | אבטחה: אין rate limit לפי IP ב-Edge (יש רק מגבלות DB לכל פרופיל) ואין CSP | `w5_security_review.md` S7, S12 |

---

## 5. מה מחכה לבעלים (לא ליקויים)
1. **אישור שאלת האישור של Supabase להחלת R53** (ALTER TABLE … DROP CONSTRAINT), ואחריו R54 ו-R55 לפי הסדר עם guards. זה פותח את: היסטוריית הסטודיו בשרת, אתגר יומי, בזק, חידון, ותיקוני העומס (deadlocks ושאילתות שגדלות עם הפלטפורמה). אחר כך צריך להריץ ב-staging את e2e_flow_staging, r49, r53, r54 ו-r55.
2. דגלי סביבה בפרויקט: `GIVEMITZ_R28_STUDIO_HISTORY_ENABLED`, `GIVEMITZ_R30_REWARD_SHOP_ENABLED` (ובלי D1 ו-D5 אין להם ערך מעשי).
3. מפתחות Turnstile (site key בבילד, secret בפרויקט) ו-MFA, בדשבורד.
4. sandbox של Grow ו-Make (`GIVEMITZ_GROW_MAKE_MODE=sandbox` וה-webhook), ואחר כך ריצת sandbox מלאה לפני `VITE_GM_ACCEPTED=billing`.
5. התקנת מתזמן (cron) ל-snapshot-publisher ב-staging. בלי זה הדף הציבורי והמסך הגדול לא יציגו נתונים.
6. דומיין ו-Cloudflare, ואחריהם Lighthouse מובייל מול ה-CDN האמיתי.
7. בדיקה משפטית: הגרלות וגלגל (כרגע נעולים ב-P2302), תנאים ופרטיות.
8. פריסה של campaign-proof ו-campaign-seo, ופריסה מחדש של campaign-workspace אחרי תיקון D2.
9. שאלת מוצר (אפשרות א): ב-R51, אחרי 60 יום מהתשלום, ההפעלה נדחית (התקופה כבר עברה) ואין מסלול החזר. צריך לאשר שזו הכוונה.
10. שאלת מוצר (W5 S10): campaign-api מאפשר טיוטות לפני אימות מייל (רק `activate-free` דורש אימות).
11. **בדיקת קצה לקצה בטלפון ובדסקטופ** על הבילד של staging. אפשר רק ממחשב עם דפדפן וגישה ל-`*.supabase.co`.

## 6. מה לא נבדק כלל
- כל זרימת UI בדפדפן אמיתי (320–1440, טלפון ודסקטופ), קורא מסך, ניגודיות מרונדרת, Lighthouse.
- כל קריאת HTTP לפונקציות Edge (CORS, rate limit, ולידציה בפועל).
- Supabase Auth, Turnstile, MFA, Grow ו-Make, R2, cron.
- `get_advisors` לא הורץ מחדש (ראיה קודמת של W5 מ-10.12).

---

## 7. עדכון אחרי סבב התיקונים (המאחד, 11.12.2026 03:00–03:15 UTC)

הסעיף הזה נכתב ע"י המאחד ולא ע"י הסוקר העצמאי. הפסקים בסעיפים 1–6 נשארים כמו שנכתבו. כאן רק מה שהשתנה מאז, עם ראיה שהרצתי בעצמי.

**בסיס:** `claude/integration` @ `8dd1e3a` (אחרי מיזוג ws-fix-studio ו-ws-fix-app, יישום הבקשות לקבצים המשותפים, תיקון D2).

### 7.1 ריצות
| פקודה | תוצאה |
|---|---|
| `npx tsc -b` | exit 0 |
| `npx vitest run` | **29 קבצים, 240/240** |
| `node --test tests/*.test.mjs` (backend/unified) | **573/573** |
| `npm run build`, `build:public`, `build:staging` | exit 0. `OK: no Polin / Bingo font file, @font-face or url()`, **ואין יותר אזהרת השם Bingo** |
| `python3 backend/operations/r34_verify_release.py` | exit 0, 29 candidates |
| staging אחרי הפריסה | users 0, campaigns 0, migrations 72, אחרונה 20261211015005 |

### 7.2 ליקויים: מה השתנה
| # | מצב חדש | ראיה |
|---|---|---|
| D1 היסטוריה בסטודיו | **תוקן בקוד** (חלונית "גרסאות קודמות", שחזור שומר גרסה חדשה, חסום עד `studio-history`). עדיין לא פעיל ב-staging: צריך R53 + דגל שרת + טוקן בבילד | `tests/studio-history.test.tsx` עובר. קומיטים a83a6a7, 500b5c1, 6cf1977 |
| D2 messages.mjs | **תוקן ונפרס.** campaign-workspace v10: **10/10 קבצים sha256 זהים לענף** (קריאה חוזרת אוטומטית). givemitz-mcp v3 נפרס עם אותו תיקון. בדיקת sha256 אוטומטית שלו לא רצה (התשובה לא נשמרה לקובץ), נבדק ידנית | `d2_redeploy_2026-12-11.md`, `tests/d2-messages-safetext.test.mjs` |
| D3 HANDOFF | **עודכן** | `HANDOFF.md` |
| D4 דף ציבורי | **נבנה מחדש ועודכן** (`dist-public` @ 8dd1e3a, Heebo בלבד, 0 מחרוזות סוד). הגרסה הקודמת של הדף כללה קבצי Polin ו-Bingo, והגרסה החדשה לא | קומיט 8dd1e3a |
| D5 ממשק בעלים לחנות | **תוקן בקוד** (קטלוג, פתיחה וסגירה, הזמנות). חסום עד הדגל `GIVEMITZ_R30_REWARD_SHOP_ENABLED` | `tests/reward-shop-owner.test.tsx` עובר. קומיט 68dc3a4 |
| D6 הוכחה בתמונה | **נבנה אבל כבוי** מאחורי `private-proof`. נשאר חסום בצד הלקוח (F1 ב-`requests/integrator-followups.md`): צריך החלטה בין שתי דרכים | `tests/proof-flow.test.tsx` עובר |
| D7 נגישות | **תוקן**: h1 בדף המחירים, progressbar באשף. רשימת KNOWN בבדיקת axe ריקה | `tests/a11y-sweep.test.tsx` |
| D8 השם Bingo | **תוקן**: `var(--font-logo)`, Heebo כברירת מחדל | בילד בלי אזהרה |
| D9–D12 | לא השתנו | — |

### 7.2א סקירה נוספת של סבב התיקונים (03:15 UTC)
סוקר קריאה-בלבד מצא 2 באגים חמורים ו-5 קלים. תוקנו: ניהול החנות נשלח לפונקציה הלא נכונה (עכשיו campaign-workspace, ועם טוקן `reward-shop` בבילד), כפתור ההיסטוריה דורש גם אישור בבילד, משימה עם תמונה לא עוברת לאישור אוטומטי, הודעת שגיאה שגויה בביטול. נשארו: F1 (הוכחה בתמונה, כבוי בכל בילד), ושני ממצאים קלים. ראיה: `fixround_fixes_2026-12-11.md`. אחרי התיקון: vitest 244/244. תוקנו גם ממצאים 4 ו-6.

### 7.3 מה עדיין FAIL (ולמה)
- **התאמת staging לענף (#26):** R53, R54 ו-R55 לא הוחלו, כי ההחלה נעצרה על שאלת אישור של Supabase שרק הבעלים יכול לענות עליה. campaign-proof ו-campaign-seo לא נפרסו.
- **כל זרימת UI בטלפון ובדסקטופ:** אין דפדפן ואין גישת HTTP ל-`*.supabase.co` מהסביבה הזאת. אין PASS בלי ראיה.
- **הרשמה, Turnstile, MFA, Grow/Make, cron לדף הציבורי:** מחכים להגדרות של הבעלים.
- **סטטוס: COMMERCIAL NO GO.**

### 7.4 staging עד R55 (11.12.2026 07:15–07:40 UTC, אחרי אישור הבעלים)
- R53, R54 ו-R55 הוחלו לפי הסדר עם drift guard. 75 מיגרציות. טביעת הקטלוג `173 07f608bf31761451d04a964a551f00bf` זהה לבנייה המקומית.
- בתוך ROLLBACK: e2e_flow_staging **PASS** (כולל היסטוריה ל-schema 1), r53 **PASS**, r54 **PASS**, r55 **PASS**. בסוף כל ריצה 0 משתמשים ו-0 קמפיינים, ובבדיקה הסופית גם 0 דיווחים, 0 שורות ניקוד, 0 היסטוריה, 0 מפתחות חידון.
- r49_double_hour_staging **PASS** (08:18 UTC, בניסיון השלישי. בשני הניסיונות הראשונים שאלת האישור של Supabase לא נענתה). 0 משתמשים ו-0 קמפיינים.
- משנה את הפסקים: #13b (שרת) PASS ב-staging, ועדיין מחכה לדגל `GIVEMITZ_R28_STUDIO_HISTORY_ENABLED` ולטוקן בבילד. #17, #18, #19 PASS ב-staging (שרת). #22: R55 ב-staging, נבדק פונקציונלית (r55). Lighthouse עדיין לא נמדד. #26: DB תואם לענף. נשארו campaign-proof ו-campaign-seo לא פרוסים.
- ראיה: `staging_r53_r55_2026-12-11.md`.

---

## 8. נספח שלב 2 (ws-docs, 11.12.2026)

הסעיף הזה נכתב ע"י עובד התיעוד ולא ע"י סוקר. הוא מסכם את הראיות של עובדי שלב 2, של הסוקר העצמאי ושל המאחד. הפסקים בסעיפים 1–7 לא משתנים. מפת היכולות המלאה: `CAPABILITY_MAP.md` בשורש.

**בסיס:** `claude/integration` @ `4d5541d` (מ-`d09c352`: 11 candidates חדשים R56–R63, R65–R67; R64 לא קיים).

### 8.1 מה השתנה בשלב 2
| תחום | candidate | ראיה |
|---|---|---|
| תיבות הפתעה, פתיחה מונפשת, חיבורים בין התחומים | R56, R61 | p2_boxes_surprise_boxes.md, p2_boxes2.md, p2_glue_round2.md |
| מחולל, תבניות, שכפול מתקדם | R57 | p2_generator_templates_duplication.md |
| נתונים מהשרת, אוטומציות, ארגון, העברת בעלות | R58 | p2_ops_analytics_automations.md |
| משימות מתקדמות, הוכחה בתמונה, אזור אישי, PWA | R59 | p2_participant_gamification_proof_pwa.md |
| רכישות, קונסולת ניהול, דפי נחיתה | R60 | p2_commerce_journeys_admin_marketing.md |
| מגבלות שימוש, CSP, התאוששות, ביצועים, גיבוי, נגישות | R62 | p2_infra_*.md |
| בתי ספר ולמידה מרחוק | R63 | p2_schools.md |
| חנות פרסים (משתתף, בעלים, קטגוריות) | R65 | p2_shop.md |
| MCP: כלי קריאה וטיוטה, תיבת "טיוטות מ-Claude" | R66 | p2_mcp.md |
| מבצע עירוני | R67 | p2_city.md, p2_city_explain_150.txt |
| גישה ל-auth.users ממסלולי service_role (תבניות R57, לקוחות בקונסולה R60, יצירת קמפיין R35): עוזרי SECURITY DEFINER, בלי הרשאה על auth.users | R68 | p2_r68_auth_users_access.md |
| פונטי מותג ומעבר עיצוב על מסכי שלב 2 | — | p2_brand.md |

### 8.2 ריצות על הראש
| פקודה | תוצאה | מי הריץ |
|---|---|---|
| `python3 backend/operations/r34_verify_release.py` | `VERIFIED SOURCE ONLY: 46 baseline migrations, 40 ordered candidates, 3 manual operator files.` | ws-docs, @4d5541d |
| `node --test tests/*.test.mjs` (backend/unified) | `# pass 685 # fail 0` | ws-docs, @4d5541d |
| vitest | 541 עוברות | המאחד, סבב 4 (לא הורץ מחדש ב-ws-docs: אין node_modules בעץ הזה) |
| pg17 מלא (PG16 מקומי, כל המיגרציות + 40 candidates) | `TOTAL pass=43 fail=1` (r35, D11) | p2_city.md (אחרון עם קובץ); המאחד אחרי סבב 4 |
| מרוצים | `R56_RACE_PASS`, `R56_GOAL_RACE_PASS` (×4), `R58_CONCURRENT_TICKS_PASS` | p2_fixes_round3.md |
| בילדים | בדיקת פונטים: `OK: Bingo logo face present; only allowed families`; כותרות אבטחה נבדקות בכל בילד | p2_brand.md, p2_infra_csp_headers.md |

### 8.3 סקירה עצמאית של שלב 2 (P2-R1-01…14)
סקירה: `claude/ws-p2review` @ e426dab, `p2_review_round1.md` (בענף ההוא). קובץ ה-repro הועתק ל-`backend/unified/tests/p2_review_round1_pg17.sql` ומדפיס עכשיו `P2_REVIEW_R1_CLEAN` (ראיה: p2_fixes_round3.md). אין ממצא Critical או High.

| id | חומרה | נושא | מצב | ראיה |
|---|---|---|---|---|
| P2-R1-01 | בינונית | אוטומציה "תן תיבה" קראה לפונקציה שלא קיימת | **תוקן** (R58 קורא ל-`gm_r56_box_grant`, `box_id` חובה) | p2_glue_round2.md; repro: `done/BOX_GRANTED` |
| P2-R1-02 | בינונית | שרשרת: נקודות תיבה → אוטומציה → בונוס → תיבה נוספת | **תוקן** (כלל אחד: `gm_r56_trigger_points`) | p2_fixes_round3.md; repro: 120-points box=0 |
| P2-R1-03 | נמוכה | תיבה סגורה כבר פתחה משימה נסתרת | **תוקן** (פתיחה ב-`gm_r56_open_box`) | repro: sealed box refused (23514) |
| P2-R1-04 | בינונית | שכפול הפך משימה נסתרת לגלויה ולא העתיק תיבות/אוטומציות/חוקים | **תוקן** | repro: hidden in copy=t, boxes 4, rules 2 paused |
| P2-R1-05 | בינונית | משימת בונוס שנפתחה לא ניתנת לדיווח; demo שונה מ-live | **תוקן** | p2_glue_round2.md, p2_fixes_round3.md (demoHiddenTasks) |
| P2-R1-06 | נמוכה | public-get החזיר משימות נסתרות | **תוקן** (`public-missions.mjs`, נכשל סגור) | p2-fixes.test.mjs |
| P2-R1-07 | בינונית | כל אישור סכם מחדש את כל הקמפיין | **תוקן** (`gm_r56_run_totals` + fan-out) | perf: 4.38→2.11 ms; `R56_GOAL_RACE_PASS` |
| P2-R1-08 | בינונית | המחולל אמר "בקרוב" לתיבות שקיימות בשרת | **תוקן** (תיבות אמיתיות, טקסט הוחלף) | p2_glue_round2.md, p2_fixes_round3.md |
| P2-R1-09 | נמוכה | chunk הכניסה גדל ל-119.6/120 KB | **תוקן** (טעינה ראשונה 98.7 KB gz) | p2_infra_performance.md |
| P2-R1-10 | נמוכה | אין מספרי תיבות בנתונים | **תוקן** (R61) | repro: `extensions.boxes.granted=6` |
| P2-R1-11 | נמוכה | נקודות תיבה גלויות לפני הפתיחה | **נשאר, החלטת בעלים** (HANDOFF נספח, החלטה 1) | p2_fixes_round3.md |
| P2-R1-12 | נמוכה | העברת בעלות העבירה רכישות וצוות | **תוקן** (חסימות, צוות מושהה, קבלות לבעלים הקודם) | repro: `PAID_NOT_ACTIVATED`, staff_paused=1 |
| P2-R1-13 | נמוכה | AI בלי מכסה | **תוקן** (`gm_r57_ai_draft_take`, ה-AI עדיין כבוי) | r57-generator test |
| P2-R1-14 | נמוכה | תקלה בתיבה אחת ביטלה את שאר התיבות של אותו אישור | **תוקן** (savepoint לכל תיבה) | repro: other box granted=t |

### 8.4 עדכון ליקויים ופריטים משלב 1
| # | מצב חדש | ראיה |
|---|---|---|
| D8 השם/הפונט Bingo | **הוחזר בכוונה לפי החלטת הבעלים** ("תחזיר את הפונט פולין ובינגו"): לוגו Bingo כ-subset של 8.1 KB בכל בילד, ובדיקת הפונטים דורשת אותו. **אין רישיון מתועד בריפו** (בקובץ: "Commercial License"). זה כבר לא ליקוי קוד אלא החלטת רישיון של הבעלים. Polin נטען רק כשקבצי הניסיון קיימים (gitignored), אחרת Heebo | p2_brand.md §1; קומיט 565cb6e |
| F1 הגדרת תמונה למשימה | **נפתר בקוד** (דרך ב: שער `proofMode` נפרד ב-`feature-policy.mjs`, בלי תלות ב-`reportRecovery`; עותק vendored זהה בבתים). צפייה בתמונות ע"י בעלים ומדריך נבנתה. **עדיין חסום בהפעלה:** פריסת campaign-proof עם סודות R2 פרטיים, `GIVEMITZ_PRIVATE_PROOF_ENABLED`, ובדיקה אחת מקצה לקצה ב-staging לפני הטוקן `private-proof` | p2_participant_gamification_proof_pwa.md; קומיט 5277eec |
| D11 r35 ברתמה המקומית | לא השתנה (ה-FAIL היחיד ב-pg17) | p2_city.md |
| D12 rate limit ו-CSP | **נבנו** (R62 + `abuse-guard.mjs`; `_headers` עם CSP). מחכים להחלה, פריסה ו-Cloudflare Pages | p2_infra_abuse_limits.md, p2_infra_csp_headers.md |

### 8.5 מה עדיין FAIL (ולמה)
- **שום UI של שלב 2 לא נבדק בדפדפן אמיתי, בטלפון או בקורא מסך.** אין דפדפן בסביבה. כל בדיקות הממשק הן jsdom + axe. אנימציית התיבות נבדקה רק במרנדר offline (`p2_boxes2/*.mp4`).
- **שלב 2 לא ב-staging:** R56–R67 לא הוחלו; campaign-proof, campaign-seo, commerce-api, platform-admin לא נפרסו, ו-campaign-api, campaign-workspace, snapshot-publisher, givemitz-mcp, grow-make-billing לא נפרסו מחדש. מחכה ל"כן" של הבעלים (סדר: HANDOFF.md).
- **מתזמן:** אין cron. בלעדיו אוטומציות רצות רק ב"הפעלה עכשיו", חלוקת יעדים באישור הבא, retention של תמונות ו-cleanup של MCP לא רצים.
- **הגדרות בעלים משלב 1** (Auth, Turnstile, MFA, Grow/Make sandbox, דומיין) לא בוצעו.
- **רישיונות:** Polin (ניסיון) ו-Bingo (אין רישיון מתועד).
- **סטטוס: COMMERCIAL NO GO.**
