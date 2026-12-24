import { defineConfig, devices } from '@playwright/test'

/**
 * מסעות אמיתיים מול המערכת המקומית המלאה (scripts/stack): Postgres עם כל המיגרציות והמועמדים, PostgREST,
 * כל פונקציות השרת ב-Deno, והאתר כפי שהוא נבנה ל-staging. בלי page.route, בלי mock ובלי נתוני דמה.
 * לפני ההרצה: bash scripts/stack/stack.sh start && bash scripts/stack/stack.sh site (ראו README.md כאן).
 * התעודה של השער המקומי חתומה ברשות מקומית, ולכן ignoreHTTPSErrors. אין כאן שום כתובת של שרת אמיתי.
 *
 * דפדפנים: GM_BROWSERS=chromium,webkit,firefox (ברירת מחדל chromium). רוחבים: 390 (טלפון) ו-1440 (מחשב),
 * ו-320 כשמבקשים GM_WIDTHS=320,390,1440.
 */
const browsers = (process.env.GM_BROWSERS ?? 'chromium').split(',').map((b) => b.trim()).filter(Boolean)
const widths = (process.env.GM_WIDTHS ?? '390,1440').split(',').map(Number)
const shape = (w: number) => w >= 1000
  ? { viewport: { width: w, height: 900 }, deviceScaleFactor: 1, isMobile: false, hasTouch: false }
  : { viewport: { width: w, height: w < 360 ? 640 : 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }
const engine = { chromium: devices['Desktop Chrome'], webkit: devices['Desktop Safari'], firefox: devices['Desktop Firefox'] } as const

export default defineConfig({
  testDir: './tests',
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: 0,
  workers: process.env.GM_WORKERS ? Number(process.env.GM_WORKERS) : 2,
  timeout: 240_000,
  expect: { timeout: 20_000 },
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }], ['json', { outputFile: 'results.json' }]],
  outputDir: 'test-results',
  use: {
    baseURL: 'https://localhost',
    ignoreHTTPSErrors: true,
    locale: 'he-IL',
    timezoneId: 'Asia/Jerusalem',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    serviceWorkers: 'block',
  },
  projects: browsers.flatMap((b) => widths.map((w) => ({
    name: `${b}-${w}`,
    use: { ...engine[b as keyof typeof engine], browserName: b as 'chromium' | 'webkit' | 'firefox', ...(b === 'chromium' ? { launchOptions: { args: ['--no-proxy-server'], env: Object.fromEntries(Object.entries(process.env).filter(([k]) => !/proxy/i.test(k))) as Record<string, string> } } : {}), ...(b === 'firefox' ? { ...shape(w), isMobile: false } : shape(w)) },
  }))),
})
