import { test, expect } from '../fixtures'
import { createCampaign, skipTour } from '../flows'

/** משחק ניסיון בקמפיין שעוד לא הופעל, "מסך אחד" (מנחים מתוך המסך הגדול), ומסך הקוד של המשתתפים. */
test('ניסיון בטיוטה, מסך אחד וחזרה לקמפיין שממנו באנו', async ({ page, health }, info) => {
  test.setTimeout(120_000)
  test.skip((info.project.use.viewport?.width ?? 0) < 760, 'הבחירה "מסך אחד" מיועדת למחשב')
  const { dashboard } = await createCampaign(page, health)
  await page.goto(`${dashboard}/quiz`)
  await skipTour(page)
  await page.getByRole('button', { name: /הפעלת חידון חנוכה/ }).click()
  await expect(page.getByText('משחק ניסיון עם משתתפים מדומים')).toBeVisible()
  // ברירת המחדל היא חידון מרחוק; המסך הגדול שייך לאירוע
  await expect(page.getByRole('radio', { name: /מרחוק/ })).toBeChecked()
  await page.getByRole('radio', { name: /באירוע/ }).check({ force: true })
  await page.getByRole('button', { name: /מסך אחד/ }).click()
  const strip = page.getByRole('group', { name: 'ניהול החידון' })
  await strip.getByRole('button', { name: /מתחילים/ }).click()
  await strip.getByRole('button', { name: 'להציג את התשובות' }).click({ timeout: 15_000 })
  await expect(strip.getByRole('button', { name: 'לסגור את השאלה' })).toBeVisible({ timeout: 15_000 })
  // לפני החשיפה אין על המסך שום סימן לתשובה הנכונה
  await expect(page.locator('.qs-tiles .is-hit')).toHaveCount(0)
  // F-5-2-01: ב-WebKit (ספארי) המסך נשאר על "התשובה הנכונה היא…" והתשובה הנכונה לא נחשפת (3 מתוך 3 ניסיונות בשתי ריצות).
  // רק החשיפה מסומנת כנכשלת שם עד התיקון (כל מה שלפניה חייב לעבוד גם בספארי); כשזה יתוקן הבדיקה תתהפך ותתריע.
  test.fail(process.env.E2E_BROWSER === 'webkit', 'F-5-2-01: ספארי, מסך אחד, החשיפה לא מגיעה (src/features/quiz)')
  await strip.getByRole('button', { name: 'לסגור את השאלה' }).click()
  await expect(page.locator('.qs-tiles .is-hit')).toBeVisible({ timeout: 15_000 })
  await strip.getByRole('button', { name: 'לחדר הבקרה' }).click()
  await page.getByRole('link', { name: 'חזרה לחידונים' }).click()
  await expect(page).toHaveURL(new RegExp(dashboard.replace(/^.*#/, '#').replace(/[/]/g, '\\/')))
  await expect(page.getByText('משחקים קודמים')).toHaveCount(0)
})

test('קוד משחק: טעות נענית במקום, וקוד נכון נכנס', async ({ page }) => {
  await page.goto('/#/')
  await page.getByRole('button', { name: 'לנסות להנחות חידון' }).click()
  const code = (await page.locator('.qh__code').first().innerText()).replace(/\D/g, '')
  await page.goto('/#/q')
  const field = page.getByRole('textbox', { name: 'קוד המשחק' })
  await field.fill('12')
  await page.getByRole('button', { name: 'כניסה' }).click()
  await expect(page.getByRole('alert')).toContainText('6 ספרות')
  await field.fill('911111')
  await field.press('Enter')
  await expect(page.getByRole('alert')).toContainText('לא מצאנו')
  await field.fill(`${code.slice(0, 3)} ${code.slice(3)}`)
  await field.press('Enter')
  await expect(page.getByRole('textbox', { name: /שם שיוצג|השם שלך/ })).toBeVisible({ timeout: 15_000 })
})
