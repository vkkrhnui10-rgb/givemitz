import { test, expect } from '../fixtures'
import { createCampaign } from '../flows'

// מחיקת חשבון: לא בלחיצה אחת, אפשר להתחרט, והמצב נשאר אחרי רענון.
test('החשבון שלי: בקשת מחיקה, חרטה, ורענון', async ({ page, health }) => {
  await createCampaign(page, health)
  await page.goto('/#/campaigns')
  await page.getByLabel(/הפרופיל שלי/).click()
  await page.getByRole('menuitem', { name: 'החשבון שלי' }).click()
  await expect(page.getByRole('heading', { name: 'החשבון שלי' })).toBeVisible()
  const email = (await page.locator('.acc__who dd').nth(1).innerText()).trim()
  await page.getByRole('button', { name: 'מחיקת החשבון' }).click()
  const box = page.getByRole('dialog', { name: 'למחוק את החשבון?' })
  const yes = box.getByRole('button', { name: 'מחיקה בעוד 14 ימים' })
  await expect(yes).toBeDisabled()
  await box.getByRole('textbox').fill('other@x.co')
  await expect(yes).toBeDisabled()
  await box.getByRole('textbox').fill(email)
  await yes.click()
  await expect(page.getByText(/החשבון יימחק ב/)).toBeVisible()
  await page.reload()
  await expect(page.getByText(/החשבון יימחק ב/)).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
  await page.getByRole('button', { name: 'להשאיר את החשבון' }).click()
  await expect(page.getByRole('button', { name: 'מחיקת החשבון' })).toBeVisible()
})
