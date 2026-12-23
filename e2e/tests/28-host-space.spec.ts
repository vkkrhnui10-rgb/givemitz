import { expect, test } from '../fixtures'

// במשחק, רווח תמיד עובר לשלב הבא: לא משנה על מה לחצו לפני כן, והכפתור שנלחץ קודם לא נלחץ שוב.
test('חדר הבקרה: רווח ממשיך תמיד, והבמה ממלאת את המסך בלי גלילה', async ({ page }) => {
  test.setTimeout(120_000)
  await page.addInitScript(() => localStorage.setItem('givemitz:quiz:pace:v1', 'manual'))
  await page.goto('/#/')
  await page.getByRole('button', { name: /להנחות חידון/ }).click()
  await page.getByRole('button', { name: /מתחילים \(/ }).click()
  const go = page.locator('.qh__go')
  await expect(go).toContainText('להציג תשובה 1', { timeout: 20_000 })

  // מוזיקה: נשארת דלוקה, והתשובה הראשונה עולה
  const music = page.locator('.qh__tool').first()
  await music.click()
  await expect(music).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('Space')
  await expect(go).toContainText('להציג תשובה 2')
  await expect(music).toHaveAttribute('aria-pressed', 'true')

  // מגירת המשתתפים: נשארת פתוחה
  const people = page.locator('.qh__tool').nth(1)
  await people.click()
  await page.getByRole('tab', { name: 'קול' }).click()
  await page.getByRole('radio', { name: 'בלי שידור' }).check()
  await page.keyboard.press('Space')
  await expect(go).toContainText('להציג תשובה 3')
  await expect(page.getByRole('radio', { name: 'בלי שידור' })).toBeVisible()
  await page.getByRole('button', { name: 'סגירה', exact: true }).click()
  await expect(page.locator('.qh__side')).toBeHidden()

  // אפקט: לא חוזר על עצמו. לחיצה ארוכה היא צעד אחד
  await page.getByRole('button', { name: 'תיפוף' }).click()
  await page.keyboard.down('Space'); await page.keyboard.down('Space'); await page.keyboard.down('Space'); await page.keyboard.up('Space')
  await expect(go).toContainText('להציג תשובה 4')
  // השהיה: רווח ממשיך את המשחק
  await page.getByRole('button', { name: 'השהיה', exact: true }).click()
  await expect(go).toContainText('ממשיכים')
  await page.keyboard.press('Space')
  await expect(go).toContainText('להציג תשובה 4')

  // הבמה: כל הרוחב, כל הגובה הפנוי, ושום דבר לא נגלל
  const m = await page.evaluate(() => {
    const r = document.querySelector('.qh__mirror')!.getBoundingClientRect(), d = document.querySelector('.qh__dock')!.getBoundingClientRect(), s = document.querySelector('.qh__stage')!
    const f = document.querySelector('.qh__mirror iframe')!.getBoundingClientRect()
    return { w: innerWidth - r.width, gap: d.top - r.bottom, fill: Math.max(Math.abs(f.width - r.width), Math.abs(f.height - r.height)), dock: d.bottom - innerHeight, scroll: s.scrollHeight - s.clientHeight, page: document.documentElement.scrollHeight - innerHeight, side: document.documentElement.scrollWidth - innerWidth }
  })
  expect(m.w).toBeLessThanOrEqual(1); expect(Math.abs(m.gap)).toBeLessThanOrEqual(1); expect(m.fill).toBeLessThanOrEqual(2)
  expect(m.dock).toBeLessThanOrEqual(1); expect(m.scroll).toBeLessThanOrEqual(1); expect(m.page).toBeLessThanOrEqual(1); expect(m.side).toBeLessThanOrEqual(0)
})
