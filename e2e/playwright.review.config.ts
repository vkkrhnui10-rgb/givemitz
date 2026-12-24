import { defineConfig } from '@playwright/test'
import base from './playwright.config'

/**
 * סקירת עיצוב (משימה 5, חלק 11): כל מסך ראשי ב-320, 390, 768 ו-1440, בכל שבעת העיצובים, עם שמות ארוכים, בלי נתונים,
 * עם המון נתונים ובמצב שגיאה. אותו שרת הדגמה ואותו שרת "חי" מדומה כמו ב-e2e (playwright.config.ts), בלי שום שרת אמיתי.
 * הצילומים נשמרים ב-e2e/review-out/ יחד עם נתוני בדיקה (גלישה, טקסט חתוך, יעדי מגע קטנים, ניגודיות).
 * הרצה: `npx playwright test -c playwright.review.config.ts` (מתוך e2e/), או ה-workflow design-review.yml.
 */
export default defineConfig({
  ...base,
  testDir: './review',
  outputDir: 'test-results-review',
  reporter: [['list']],
  retries: 0,
  timeout: 300_000,
  workers: process.env.E2E_WORKERS ? Number(process.env.E2E_WORKERS) : 3,
  use: { ...base.use, screenshot: 'off', trace: 'off', actionTimeout: 15_000, navigationTimeout: 30_000 },
  projects: [
    { name: 'w320', use: { viewport: { width: 320, height: 640 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true } },
    { name: 'w390', use: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true } },
    { name: 'w768', use: { viewport: { width: 768, height: 1024 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true } },
    { name: 'w1440', use: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 } },
  ],
})
