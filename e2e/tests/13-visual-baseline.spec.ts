import type { Page } from '@playwright/test'
import { test, expect } from '../fixtures'
import { createCampaign, skipTour } from '../flows'
import { LIVE, mockLive, newState, signedIn, STAFF } from '../mock/live'

/**
 * צילומי בסיס לבדיקות חזותיות עתידיות: מסך ראשי אחד לכל תפקיד, בטלפון 390 ובמחשב 1440.
 * הצילומים שמורים ב-e2e/shots/baseline/<phone|desktop>/ (נשמרים בגיט; שאר e2e/shots לא).
 *
 * הבדיקה כבויה בריצה הרגילה: צילום מסך תלוי בגרסת הדפדפן ובגופנים של המכונה, ו-CI רץ על כרום אחר.
 * - יצירה או עדכון של צילומי הבסיס: E2E_VISUAL=1 npx playwright test tests/13-visual-baseline.spec.ts --update-snapshots
 * - השוואה מול הבסיס:               E2E_VISUAL=1 npx playwright test tests/13-visual-baseline.spec.ts
 * כשמעדכנים את הבסיס, מסתכלים על התמונות לפני שמכניסים אותן.
 */
test.beforeEach(async ({ page }, info) => {
  test.skip(!process.env.E2E_VISUAL, 'צילומי בסיס רצים רק עם E2E_VISUAL=1')
  test.skip(!['phone', 'desktop'].includes(info.project.name), 'בסיס רק ל-390 ול-1440')
  // שעה קבועה: ברכת הבוקר, לוח השנה ו"עוד X ימים" לא משתנים מיום ליום
  await page.clock.setFixedTime(new Date('2026-12-21T10:00:00+02:00'))
})

/** מסך יציב לצילום: בלי אנימציות, בלי סמן, גופנים טעונים, והדף בראש. */
async function settle(page: Page) {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect(page.locator('.route-wait')).toHaveCount(0)
  await page.evaluate(() => document.fonts.ready)
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.waitForTimeout(600)
}

const SHOT = { animations: 'disabled', caret: 'hide', maxDiffPixelRatio: 0.01 } as const
// מספרים שמשתנים מריצה לריצה (שעון, "לפני X דקות", ספירה לאחור) מוסתרים
const dynamic = (page: Page) => [page.locator('time, .num-live, [data-live-clock], .ui-net')]

test('משתתף: דף הקמפיין', async ({ page }) => {
  await page.goto('/#/c/demo')
  await expect(page.getByRole('heading', { level: 1, name: 'סיירת עם כלביא' })).toBeVisible()
  await settle(page)
  await expect(page).toHaveScreenshot('participant-campaign.png', { ...SHOT, mask: dynamic(page) })
})

test('מנהל: דשבורד, סקירה', async ({ page, health }) => {
  test.setTimeout(120_000)
  const created = await createCampaign(page, health)
  let base = '/#/dashboard/demo'
  await page.goto(base)
  await skipTour(page)
  if (await page.getByText('הקמפיין לא נמצא').isVisible()) base = '/' + created.dashboard.replace(/^\//, '')
  await page.goto(base)
  await skipTour(page)
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await settle(page)
  await expect(page).toHaveScreenshot('manager-dashboard.png', { ...SHOT, mask: dynamic(page) })
})

test('מדריך: מסך הצוות', async ({ page, context }) => {
  await signedIn(context)
  await mockLive(page, newState())
  await page.goto(`${LIVE}/#/staff/${STAFF.campaignId}`)
  await expect(page.getByRole('heading', { level: 1, name: STAFF.campaign })).toBeVisible()
  await settle(page)
  await expect(page).toHaveScreenshot('guide-staff.png', { ...SHOT, mask: dynamic(page) })
})

test('מורה: מסך המורה', async ({ page }) => {
  await page.goto('/#/teach/demo')
  await expect(page.getByRole('heading', { level: 1, name: /מסך המורה/ })).toBeVisible()
  await settle(page)
  await expect(page).toHaveScreenshot('teacher.png', { ...SHOT, mask: dynamic(page) })
})

test('מפעיל: בית', async ({ page }) => {
  await page.goto('/#/control')
  await expect(page.getByRole('heading', { level: 1, name: 'ניהול GiveMitz' })).toBeVisible()
  await settle(page)
  await expect(page).toHaveScreenshot('operator-home.png', { ...SHOT, mask: dynamic(page) })
})
