import { test, expect, sql } from '../fixtures'
import { activate, joinAndReport, signUp, skipTour, uniq, wizard } from '../flows'
import { closeDone, dbMentions, guestText, note, profilesNamed, publicFiles, showFullNames, submissionsOf, toasts } from '../flows-1a'

/**
 * מסע 10: מחיקה. מנהל מוחק משתתף, ובודקים שהשם באמת נעלם מכל מקום: דף הקמפיין (פעילות ודירוג), הדשבורד,
 * הקבצים הציבוריים שהדף קורא, וכל טבלה במסד. משתתף שני נשאר כמו שהוא, והסכומים נשארים נכונים.
 * ומחיקת חשבון של מנהל: הבקשה נקלטת עם 14 ימי חרטה, ואפשר לבטל אותה.
 */
test('מחיקת משתתף: השם נעלם מדף הקמפיין, מהדשבורד, מהקבצים הציבוריים ומהמסד', async ({ page, device }) => {
  // הפעילות הציבורית מציגה דיווח רק כשעברו שתי דקות (פרטיות), ולכן הבדיקה ארוכה
  test.setTimeout(480_000)
  await signUp(page)
  const made = await wizard(page, { mode: /כל אחד מתחרה על מקומו/ })
  await activate(page, made.dashboard)
  // ברירת המחדל: בלי שמות בדף הציבורי. המקרה הקשה הוא מנהל שבחר להציג שמות מלאים, ולכן בודקים אותו
  await showFullNames(page, made.dashboard)
  // "כל אחד מתחרה על מקומו" באשף לא מדליק לבד את הדירוג האישי בדף (ממצא). המנהל מדליק "היכל תהילה" בתוספות
  await page.goto(`${made.dashboard}/features`)
  await page.reload()
  await skipTour(page)
  const all = page.getByRole('button', { name: 'לכל התוספות' })
  if (await all.isVisible().catch(() => false)) await all.click()
  const hall = page.getByRole('switch', { name: 'היכל תהילה' }).first()
  await hall.click()
  await expect(hall).toHaveAttribute('aria-checked', 'true')

  const token = uniq()
  const who = `נמחק ${token}`, keep = `נשאר ${uniq()}`
  const a = await device('phone'), k = await device('phone')
  await joinAndReport(a.page, made.campaign, 'מעשה חסד', who)
  await closeDone(a.page)
  await joinAndReport(k.page, made.campaign, 'מעשה חסד', keep)
  await closeDone(k.page)
  const [prof] = await profilesNamed(made.slug, who)
  await expect.poll(async () => (await submissionsOf(prof.id)).map((s) => s.status)).toEqual(['approved'])

  // לפני המחיקה: השם מופיע אצל אורח, בקבצים הציבוריים ובמסד (כדי שהבדיקה אחרי תהיה בעלת משמעות)
  const guest = await device('desktop')
  await guest.page.goto(made.campaign)
  await expect.poll(async () => (await guestText(guest.page)).includes(who), { timeout: 200_000, intervals: [5_000] }).toBe(true)
  note('public-page-before', (await guest.page.locator('body').innerText()).replace(/\s+/g, ' ').match(/.{0,60}נמחק \w+.{0,40}/g)?.join(' | ') ?? '')
  await expect.poll(async () => Object.values(await publicFiles(guest.context.request, made.slug)).some((f) => f.includes(token)), { timeout: 30_000 }).toBe(true)
  const before = await dbMentions(token)
  note('db-before', before.join(', '))
  expect(before.length).toBeGreaterThan(0)

  // המנהל: משתתפים וקבוצות ← ניהול ← הסרת המשתתף ומחיקת פרטיו ← הסרה לצמיתות
  await page.goto(`${made.dashboard}/people`)
  await page.reload()
  await skipTour(page)
  await page.getByRole('button', { name: `ניהול ${who}: קבוצה, בונוס או תיקון נקודות` }).click()
  const dlg = page.getByRole('dialog', { name: who })
  await dlg.getByRole('button', { name: 'הסרת המשתתף ומחיקת פרטיו' }).click()
  await dlg.getByRole('group', { name: 'אישור הסרה' }).getByRole('button', { name: 'הסרה לצמיתות' }).click()
  await expect(toasts(page).filter({ hasText: 'המשתתף הוסר' })).toBeVisible()
  await expect(dlg).toBeHidden()

  // הדשבורד: לא ברשימה, לא בסקירה. המשתתף השני נשאר
  await page.reload()
  await skipTour(page)
  await expect(page.locator('body')).toContainText(keep)
  await expect(page.locator('body')).not.toContainText(token)
  await page.goto(made.dashboard)
  await skipTour(page)
  await expect(page.locator('body')).not.toContainText(token)

  // דף הקמפיין אצל אורח: נעלם מהפעילות ומהדירוג (הדף הציבורי מתעדכן מתמונת מצב, ולכן מחכים לה)
  await expect.poll(async () => (await guestText(guest.page)).includes(token), { timeout: 90_000, intervals: [3_000] }).toBe(false)
  await expect(guest.page.locator('body')).toContainText(keep)

  // הקבצים הציבוריים
  await expect.poll(async () => Object.entries(await publicFiles(guest.context.request, made.slug)).filter(([, f]) => f.includes(token)).map(([n]) => n), { timeout: 30_000 }).toEqual([])

  // המסד: אין שום טבלה שבה השם עדיין מופיע
  const after = await dbMentions(token)
  note('db-after', after.join(', ') || '(אין)')
  expect(after, 'טבלאות שבהן השם עדיין מופיע').toEqual([])
  // הנקודות נשארות בלי שם, כדי שהסכומים יישארו נכונים
  expect((await submissionsOf(prof.id)).map((s) => s.status)).toEqual(['approved'])

  // מה רואה הטלפון של המשתתף שנמחק
  await a.page.reload()
  await a.page.waitForTimeout(3_000)
  note('removed-participant-phone', (await a.page.locator('body').innerText()).includes(token) ? 'השם עדיין מוצג בטלפון שלו (שמור במכשיר)' : 'השם לא מוצג')
  // ואם הוא מנסה לדווח: הדיווח לא נספר, ומה הוא רואה
  const reportBtn = a.page.getByRole('button', { name: 'עשיתי! דיווח על מעשה חסד' })
  if (await reportBtn.isVisible().catch(() => false)) {
    await reportBtn.click()
    await a.page.waitForTimeout(4_000)
    note('removed-participant-report', [...await toasts(a.page).allInnerTexts(), ...await a.page.getByRole('dialog').allInnerTexts()].join(' | ').replace(/\s+/g, ' ').slice(0, 240) || '(שום הודעה)')
    await closeDone(a.page)
  }
  expect((await submissionsOf(prof.id)).length, 'דיווח של משתתף שהוסר לא נרשם').toBe(1)
})

test('מחיקת חשבון: בקשה עם 14 ימי חרטה, וביטול', async ({ page }) => {
  const m = await signUp(page)
  await wizard(page)
  await page.goto('/#/account')
  await expect(page.getByRole('heading', { name: 'החשבון שלי' })).toBeVisible()
  await page.getByRole('button', { name: 'מחיקת החשבון' }).click()
  const dlg = page.getByRole('dialog', { name: 'למחוק את החשבון?' })
  await expect(dlg).toContainText(/1\s*קמפיינים/)
  const go = dlg.getByRole('button', { name: 'מחיקה בעוד 14 ימים' })
  await expect(go).toBeDisabled()
  await dlg.getByRole('textbox', { name: 'לאישור, כתבו את האימייל של החשבון' }).fill(m.email)
  await go.click()
  await expect(toasts(page).filter({ hasText: 'הבקשה נקלטה' })).toBeVisible()
  await expect(page.getByText(/החשבון יימחק ב/)).toBeVisible()
  const rows = await sql<{ state: string; days: string }>(
    `select d.state, round(extract(epoch from d.due_at - d.requested_at) / 86400)::text as days from gm_r102_account_deletions d join auth.users u on u.id = d.user_id where u.email = $1`, [m.email])
  expect(rows).toEqual([{ state: 'PENDING', days: '14' }])

  // אחרי רענון הבקשה עדיין מוצגת; ביטול מחזיר את המצב
  await page.reload()
  await page.getByRole('button', { name: 'להשאיר את החשבון' }).click()
  await expect(toasts(page).filter({ hasText: 'המחיקה בוטלה' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'מחיקת החשבון' })).toBeVisible()
  const left = await sql<{ state: string }>(`select d.state from gm_r102_account_deletions d join auth.users u on u.id = d.user_id where u.email = $1`, [m.email])
  note('deletion-row-after-cancel', JSON.stringify(left))
})
