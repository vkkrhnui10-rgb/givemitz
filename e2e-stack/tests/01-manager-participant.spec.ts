import { test, expect, sql } from '../fixtures'
import { activate, joinAndReport, signUp, skipTour, taskCard, uniq, wizard } from '../flows'

/**
 * מסעות 1 ו-2: מנהל חדש נרשם, עובר את האשף, משיק ומשתף. משתתף בטלפון אחר מצטרף, מדווח על משימה שמחכה לאישור,
 * רואה "ממתין", המנהל מאשר, והנקודות מופיעות אצל המשתתף, אצל המנהל, ואצל אורח שלישי שרק צופה בדף.
 */
test('מנהל חדש ומשתתף בטלפון אחר: הרשמה, אשף, השקה, שיתוף, דיווח, אישור ונקודות אצל כולם', async ({ page, device }) => {
  test.setTimeout(480_000) // תמונת המצב הציבורית מתעדכנת עד כשלוש דקות אחרי האישור, והפעילות מוצגת רק אחרי שתי דקות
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
    `select lower(s.status) as status from submissions s join participant_profiles p on p.id = s.profile_id join campaigns c on c.id = p.campaign_id where c.slug = $1 and p.alias = $2`,
    [made.slug, who],
  )
  expect(rows.map((r) => r.status)).toEqual(['pending'])

  // 3. המנהל מאשר
  // הדשבורד כבר פתוח מההפעלה ולא מתעדכן לבד (ממצא בדוח), ולכן מרעננים כמו מנהל אמיתי
  await page.goto(made.dashboard)
  await page.reload()
  await skipTour(page)
  await expect(page.getByRole('button', { name: '1 ממתינים לאישור' })).toBeVisible()
  await page.getByRole('button', { name: `אישור הדיווח של ${who}` }).click()
  await expect(page.getByRole('button', { name: '0 ממתינים לאישור' })).toBeVisible()
  // "נקודות מאושרות" בדשבורד נקראות מתמונת המצב הציבורית: היא מתפרסמת מחדש כל 90 שניות ונשמרת בדפדפן עד 90 שניות,
  // ולכן אחרי אישור המספר יכול לחכות כשלוש דקות (ממצא בדוח).
  // לכן מרעננים עד שהן מגיעות, כמו מנהל אמיתי
  const t0 = Date.now()
  const shown = await expect.poll(async () => { await page.reload(); await skipTour(page); return page.getByText(/40\s*נקודות מאושרות/).waitFor({ timeout: 5_000 }).then(() => true, () => false) }, { timeout: 240_000, intervals: [5_000] }).toBe(true).then(() => true, () => false)
  console.log(`[note] ${test.info().project.name} approved-points-on-dashboard: ${shown ? `אחרי ${Math.round((Date.now() - t0) / 1000)} שניות` : 'לא הופיעו'}; ${(await page.getByRole('region', { name: 'נתונים מרכזיים' }).innerText().catch(() => '')).replace(/\s+/g, ' ')}`)
  expect(shown, '40 נקודות מאושרות בדשבורד').toBe(true)

  // 4. הנקודות אצל כולם: המשתתף (בלי רענון ידני, בתוך זמן סביר), ואורח שלישי
  await expect(taskCard(phone.page, 'שעת התנדבות')).not.toContainText('ממתין לאישור', { timeout: 60_000 })
  const guest = await device('desktop')
  await guest.page.goto(made.campaign)
  const feed = guest.page.getByRole('region', { name: 'מה קורה עכשיו' })
  await expect(feed).toContainText('+40', { timeout: 150_000 })
  // ברירת המחדל של קמפיין חדש: בלי שמות בדף הציבורי (מתאים לילדים). לכן השם לא מופיע אצל אורח
  await expect(feed).not.toContainText(who)
})
