import { defineConfig } from '@playwright/test'
import base from './playwright.config'

/**
 * צילומי מסך של כל המסכים הראשיים בגרסת ההדגמה (npm run e2e:shots).
 * אותו שרת הדגמה כמו בבדיקות (playwright.config.ts), אבל תיקיית בדיקות אחרת: e2e/screens.
 * התמונות נשמרות ב-e2e/shots/<phone|desktop>/, והדף e2e/shots/index.html מציג אותן זו ליד זו (נבנה בסוף הריצה).
 */
export default defineConfig({
  ...base,
  testDir: './screens',
  outputDir: 'test-results-shots',
  reporter: [['list']],
  retries: 0,
  timeout: 240_000,
  globalSetup: './screens/clean.ts',
  globalTeardown: './screens/build-index.ts',
  use: { ...base.use, screenshot: 'off', trace: 'off' },
  projects: [
    { name: 'phone', use: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true } },
    { name: 'desktop', use: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 } },
  ],
})
