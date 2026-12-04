# מפת מסך → מתאם → פעולת שרת (live)

| מסך | קריאה ב-`api` | פעולה בשרת (R37) |
|---|---|---|
| כניסה / הרשמה | `auth.signInWithGoogle/signInWithEmail/signUpWithEmail/signOut/current` | Supabase Auth (PKCE) |
| הקמפיינים שלי | `campaigns.list` | `campaign-api: list-my-campaigns` |
| דשבורד (טעינה) | `campaigns.get` | `get-admin-campaign` + `admin-mission-catalog` |
| אשף, סוף | `campaigns.slugAvailable`, `campaigns.create` | `slug-available`, `create-campaign` (R35, idempotent) + `admin-set-slug` |
| הגדרות / משימות | `campaigns.update` | `admin-update-campaign` (expected_version), `admin-set-slug`, `admin-save-draft-mission` |
| הפעלה / סיום | `campaigns.setState` | `activate-free`, `cancel-public-campaign` |
| סקירה | `snapshot`, `participants`, `reports.list`, `reports.decide` | CDN snapshot v2, `admin-list-participants`, `campaign-workspace: team-queue`, `approve/reject-submissions-batch` |
| פיצ'רים | `features.list/set` | `admin-get-modules`, `admin-set-modules` |
| משתתפים: קבוצה | `profiles.assign` | `admin-assign-group` |
| דף קמפיין / קבוצה | `watchPublic`, `campaigns.bySlug` | `storage/.../snapshots-v2/<slug>.json` בלבד |
| הצטרפות | `profiles.register` (+Turnstile) | `public-get` (run), `enroll-participant` (R35) |
| שחזור | `profiles.restore` | `recover-profile` (מסובב סודות) |
| דיווח / היסטוריה | `reports.submit`, `reports.forProfile` | runtime participant: `submit-report-batch`, `participant-report-history` |
| שדרוג בתשלום | `billing.checkout` | **לא זמין** (Grow לא אושר) |

בדיקות: `npx vitest run` (חוזה מול transport מדומה, לא קבלת DB/Edge).
