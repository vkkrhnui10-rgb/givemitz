import { defineConfig } from '@playwright/test'

/**
 * בדיקות מקצה לקצה על גרסת ההדגמה של GiveMitz.
 * השרת: `npm run dev` מהתיקייה הראשית, בכוח במצב הדגמה (כתובת Supabase ומפתח ריקים), כך שהנתונים נשמרים רק בדפדפן.
 * כל בדיקה רצה פעמיים: טלפון 390x844 ומחשב 1440x900.
 * אין כאן שום כתובת של שרת אמיתי. כל בקשה שיוצאת מחוץ ל-localhost נחסמת ומכשילה את הבדיקה (e2e/fixtures.ts).
 */
const PORT = Number(process.env.E2E_PORT ?? 5199)
const BASE = `http://localhost:${PORT}`

export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 0,
  workers: process.env.E2E_WORKERS ? Number(process.env.E2E_WORKERS) : 3,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }]],
  outputDir: 'test-results',
  use: {
    baseURL: BASE,
    locale: 'he-IL',
    timezoneId: 'Asia/Jerusalem',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    serviceWorkers: 'block',
    browserName: 'chromium',
    // כרום מותקן במקום אחר (למשל בסביבה בלי הורדות של Playwright): E2E_CHROMIUM_PATH=/path/to/chrome
    launchOptions: process.env.E2E_CHROMIUM_PATH ? { executablePath: process.env.E2E_CHROMIUM_PATH, args: ['--no-sandbox'] } : {},
  },
  projects: [
    { name: 'phone', use: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true } },
    { name: 'desktop', use: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 } },
  ],
  webServer: {
    command: `npm run dev -- --port ${PORT} --strictPort`,
    cwd: '..',
    url: BASE,
    timeout: 120_000,
    // שרת שכבר רץ על הפורט עלול להיות מחובר לשרת אמיתי, ולכן ברירת המחדל היא להפעיל שרת חדש במצב הדגמה.
    reuseExistingServer: process.env.E2E_REUSE_SERVER === '1',
    env: { VITE_GM_SUPABASE_URL: '', VITE_GM_PUBLISHABLE_KEY: '', VITE_GM_TURNSTILE_SITE_KEY: '', VITE_GM_ACCEPTED: '', VITE_GM_ACCEPTED_EXTRA: '' },
  },
})
