import { defineConfig, devices } from '@playwright/test'
import { LIVE_PORT, MOCK_KEY, MOCK_PROJECT } from './mock/live'
import type { Opts } from './fixtures'

/**
 * בדיקות מקצה לקצה על גרסת ההדגמה של GiveMitz.
 * השרת: `npm run dev` מהתיקייה הראשית, בכוח במצב הדגמה (כתובת Supabase ומפתח ריקים), כך שהנתונים נשמרים רק בדפדפן.
 * כל בדיקה רצה פעמיים: טלפון 390x844 ומחשב 1440x900.
 * המסלולים המלאים (07 עד 09) רצים גם ברוחב 320 וברוחב 768, ושם נבדקת רק גלישה לצדדים (overflowOnly).
 * שרת שני (פורט 5198) הוא אותה אפליקציה במצב "חי" מול שרת Supabase מדומה שכולו בתוך הבדיקה (e2e/mock/live.ts),
 * בשביל מסכים שאין להם הדגמה (מסך הצוות) ובשביל בדיקות התקלות (חלק ג). כתובת הפרויקט מומצאת והמפתח הוא מחרוזת דמה.
 * אין כאן שום כתובת של שרת אמיתי. כל בקשה שיוצאת מחוץ ל-localhost נחסמת ומכשילה את הבדיקה (e2e/fixtures.ts).
 */
const PORT = Number(process.env.E2E_PORT ?? 5199)
const BASE = `http://localhost:${PORT}`

const FULL = /(0[789]|1[24])-.*\.spec\.ts$/

/**
 * מנוע הדפדפן: E2E_BROWSER=webkit (אייפון) או firefox. ברירת המחדל, וזה מה שרץ על כל בקשת מיזוג, היא chromium.
 * שמות הפרויקטים זהים בכל מנוע (phone, desktop, w320, w768), כדי שכל בדיקה תתנהג אותו דבר; רק המנוע משתנה.
 * ב-webkit הטלפונים מקבלים את פרטי האייפון של Playwright (זהות הדפדפן, מגע, צפיפות פיקסלים), באותו גודל מסך כמו בכרום,
 * כדי שהבדל יעיד על המנוע ולא על גודל אחר. ל-firefox אין מצב "נייד" ב-Playwright, אז שם רק הרוחב והמגע.
 * ריצה של שלושת המנועים: .github/workflows/e2e-browsers.yml (ידנית).
 */
const BROWSER = (process.env.E2E_BROWSER ?? 'chromium') as 'chromium' | 'webkit' | 'firefox'
const phone = (width: number, height: number, dsf: number) => BROWSER === 'webkit'
  ? { ...devices[width < 360 ? 'iPhone SE' : 'iPhone 13'], viewport: { width, height } }
  : { viewport: { width, height }, deviceScaleFactor: dsf, isMobile: BROWSER !== 'firefox', hasTouch: true }
const desktop = BROWSER === 'webkit' ? devices['Desktop Safari'] : BROWSER === 'firefox' ? devices['Desktop Firefox'] : {}

export default defineConfig<Opts>({
  testDir: './tests',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 0,
  workers: process.env.E2E_WORKERS ? Number(process.env.E2E_WORKERS) : 3,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }]],
  outputDir: 'test-results',
  // צילומי הבסיס (tests/13-visual-baseline.spec.ts) נשמרים ב-e2e/shots/baseline/<project>/
  snapshotPathTemplate: '{testDir}/../shots/baseline/{projectName}/{arg}{ext}',
  use: {
    baseURL: BASE,
    locale: 'he-IL',
    timezoneId: 'Asia/Jerusalem',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    serviceWorkers: 'block',
    browserName: BROWSER,
    // כרום מותקן במקום אחר (למשל בסביבה בלי הורדות של Playwright): E2E_CHROMIUM_PATH=/path/to/chrome
    launchOptions: BROWSER === 'chromium' && process.env.E2E_CHROMIUM_PATH ? { executablePath: process.env.E2E_CHROMIUM_PATH, args: ['--no-sandbox'] } : {},
  },
  projects: [
    { name: 'phone', use: phone(390, 844, 3) },
    { name: 'desktop', use: { ...desktop, viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 } },
    // גלישה לצדדים בלבד, במסלולים המלאים
    { name: 'w320', testMatch: FULL, use: { ...phone(320, 640, 2), overflowOnly: true } },
    { name: 'w768', testMatch: FULL, use: { viewport: { width: 768, height: 1024 }, deviceScaleFactor: 2, isMobile: BROWSER !== 'firefox', hasTouch: true, overflowOnly: true } },
  ],
  webServer: [{
    command: `npm run dev -- --port ${PORT} --strictPort`,
    cwd: '..',
    url: BASE,
    timeout: 120_000,
    // שרת שכבר רץ על הפורט עלול להיות מחובר לשרת אמיתי, ולכן ברירת המחדל היא להפעיל שרת חדש במצב הדגמה.
    reuseExistingServer: process.env.E2E_REUSE_SERVER === '1',
    env: { VITE_GM_SUPABASE_URL: '', VITE_GM_PUBLISHABLE_KEY: '', VITE_GM_TURNSTILE_SITE_KEY: '', VITE_GM_ACCEPTED: '', VITE_GM_ACCEPTED_EXTRA: '' },
  }, {
    // מצב "חי" מול שרת מדומה בלבד: כל בקשה לכתובת הפרויקט נענית בתוך הבדיקה, וכל כתובת אחרת נחסמת (fixtures.ts).
    command: `npm run dev -- --port ${LIVE_PORT} --strictPort`,
    cwd: '..',
    url: `http://localhost:${LIVE_PORT}`,
    timeout: 120_000,
    reuseExistingServer: false,
    env: { VITE_GM_SUPABASE_URL: MOCK_PROJECT, VITE_GM_PUBLISHABLE_KEY: MOCK_KEY, VITE_GM_TURNSTILE_SITE_KEY: '', VITE_GM_ACCEPTED: 'extras,schools', VITE_GM_ACCEPTED_EXTRA: '', VITE_GM_PUBLIC_ORIGIN: '' },
  }],
})
