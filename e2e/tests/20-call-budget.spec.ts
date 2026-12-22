import { test, expect } from '../fixtures'
import { LIVE, mockLive, STAFF } from '../mock/live'

/** חיסכון: מי שרק צופה בדף קמפיין כמעט לא קורא לשרת, ודף שנשאר פתוח לא קורא לו שוב. העדכונים מגיעים מקובץ ציבורי אחד. */
test('דף קמפיין: תקציב קריאות לשרת', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone', 'אותו קוד בכל רוחב')
  const s = await mockLive(page)
  await page.clock.install()
  await page.goto(`${LIVE}/#/c/${STAFF.slug}`)
  await expect(page.getByRole('heading', { level: 1, name: STAFF.campaign })).toBeVisible({ timeout: 30_000 })
  await page.waitForTimeout(1500)
  const calls = () => s.calls.filter((x) => x.startsWith('campaign-'))
  const entry = calls().length
  expect(entry, calls().join(', ')).toBeLessThanOrEqual(2)
  for (let i = 0; i < 40; i++) await page.clock.runFor(15_000)
  expect(calls().length - entry, calls().join(', ')).toBe(0)
  expect(s.calls.filter((x) => x.includes('/public-snapshots/') || x.includes('givemitz-public-snapshots')).length, 'הדף ממשיך להתעדכן מהקובץ הציבורי').toBeGreaterThan(3)
})
