import { test, expect, sql } from '../fixtures'
import { activate, joinAndReport, signUp, skipTour, taskCard, uniq, wizard } from '../flows'

/**
 * מסעות 1 ו-2: מנהל חדש נרשם, עובר את האשף, משיק ומשתף. משתתף בטלפון אחר מצטרף, מדווח על משימה שמחכה לאישור,
 * רואה "ממתין", המנהל מאשר, והנקודות מופיעות אצל המשתתף, אצל המנהל, ואצל אורח שלישי שרק צופה בדף.
 */
test('מנהל חדש ומשתתף בטלפון אחר: הרשמה, אשף, השקה, שיתוף, דיווח, אישור ונקודות אצל כולם', async ({ page, device }) => {
  test.setTimeout(600_000)
  // 1. מנהל
  await signUp(page)
  const made = await wizard(page)
  // שיתוף: הכתובת מוצגת ושמורה, וכפתור WhatsApp נושא אותה
  const wa = await page.getByRole('link', { name: 'שליחה ב-WhatsApp' }).getAttribute('href')
  expect(decodeURIComponent(wa ?? '')).toContain(made.slug)
  await activate(page, made.dashboard)

  // 2. משתתף בטלפון אחר, דרך הקישור ששותף
  const phone = await device('phone')
  const who = `משתתף ${uniq()}`
  const code = await joinAndReport(phone.page, made.campaign, 'שעת התנדבות', who)
  expect(code.length, 'קוד השחזור').toBeGreaterThanOrEqual(6)
  test.info().annotations.push({ type: 'recovery-code-length', description: String(code.length) })
  await expect(taskCard(phone.page, 'שעת התנדבות')).toContainText('ממתין לאישור')

  // הדיווח נשמר בשרת, פעם אחת, כממתין
  const rows = await sql<{ status: string }>(
    `select s.status from submissions s join participant_profiles p on p.id = s.profile_id join campaigns c on c.id = p.campaign_id where c.slug = $1 and p.alias = $2`,
    [made.slug, who],
  )
  expect(rows.map((r) => r.status.toLowerCase())).toEqual(['pending']) // במסד: PENDING

  // 3. המנהל מאשר
  await page.goto(made.dashboard)
  await page.reload() // goto לאותה כתובת (רק hash) לא טוען מחדש
  await skipTour(page)
  await expect(page.getByRole('button', { name: '1 ממתינים לאישור' })).toBeVisible()
  await page.getByRole('button', { name: `אישור הדיווח של ${who}` }).click()
  await expect(page.getByRole('button', { name: '0 ממתינים לאישור' })).toBeVisible()
  // המספרים מגיעים מתמונת המצב הציבורית, שהשרת מפרסם מחדש עד 90 שניות אחרי שינוי
  await expect(page.getByText(/40\s*נקודות מאושרות/)).toBeVisible({ timeout: 150_000 })

  // 4. הנקודות אצל כולם: המשתתף (בלי רענון ידני, בתוך זמן סביר), ואורח שלישי
  await expect(taskCard(phone.page, 'שעת התנדבות')).not.toContainText('ממתין לאישור', { timeout: 60_000 })
  const guest = await device('desktop')
  await guest.page.goto(made.campaign)
  const feed = guest.page.getByRole('region', { name: 'מה קורה עכשיו' })
  // בדף הציבורי השמות מוסתרים כברירת מחדל (name_privacy), ולכן "משתתף/ת". הדיווח עצמו מופיע עם הנקודות, אבל לא מיד:
  // השרת מכניס לפיד רק אישורים בני 2 דקות ומעלה, מפרסם מחדש עד 90 שניות אחר כך, והדף בודק כל 90-120 שניות
  await expect(feed).toContainText('שעת התנדבות', { timeout: 360_000 })
  await expect(feed).toContainText('+40')
})
