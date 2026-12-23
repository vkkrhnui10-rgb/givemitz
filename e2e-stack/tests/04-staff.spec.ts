import { randomUUID } from 'node:crypto'
import { test, expect, sql } from '../fixtures'
import { activate, joinAndReport, signUp, skipTour, uniq, wizard } from '../flows'
import { campaignId, closeDone, profilesNamed, report, submissionsOf, toasts } from '../flows-1a'

/**
 * מסע 4: צוות. המנהל מזמין מדריך לקבוצה אחת. המדריך, שאין לו חשבון, פותח את הקישור בטלפון שלו, נרשם, מקבל את ההזמנה,
 * ורואה רק את הקבוצה שלו (משתתף מקבוצה אחרת לא מופיע אצלו). הוא מאשר דיווח של הקבוצה שלו. המנהל מסיר אותו מהצוות,
 * ומאותו רגע אין לו גישה: גם לא מהמסך שנשאר פתוח אצלו.
 */
test('צוות: הזמנת מדריך לקבוצה, הרשמה וקבלה בטלפון שלו, רואה רק את הקבוצה שלו, הסרה וסגירת הגישה', async ({ page, device }) => {
  await signUp(page)
  const made = await wizard(page, { mode: /קבוצות מתחרות/ })
  await activate(page, made.dashboard)
  const cid = (await campaignId(made.slug))!

  // שני משתתפים בשתי קבוצות, כל אחד עם דיווח שמחכה לאישור
  const p1 = await device('phone'), p2 = await device('phone')
  const mine = `של המדריך ${uniq()}`, other = `קבוצה אחרת ${uniq()}`
  await joinAndReport(p1.page, made.campaign, 'שעת התנדבות', mine, 'שבט א')
  await closeDone(p1.page)
  await joinAndReport(p2.page, made.campaign, 'שעת התנדבות', other, 'שבט ב')
  await closeDone(p2.page)

  // המנהל: עיצוב והגדרות ← צוות ← מדריך/ה של קבוצה ← שבט א
  const guideEmail = `guide-${uniq()}@example.com`
  await page.goto(`${made.dashboard}/settings/team`)
  await skipTour(page)
  await page.getByRole('textbox', { name: 'כתובת מייל' }).fill(guideEmail)
  await page.getByRole('group', { name: 'תפקיד' }).getByRole('button', { name: 'מדריך/ה של קבוצה' }).click()
  await page.getByRole('combobox', { name: 'הקבוצה של המדריך' }).selectOption({ label: 'שבט א' })
  await page.getByRole('button', { name: 'יצירת קישור הזמנה' }).click()
  const inv = page.getByRole('dialog', { name: 'קישור ההזמנה מוכן' })
  const url = (await inv.locator('code').innerText()).trim()
  expect(url).toMatch(/^https:\/\/localhost\/#\/team\/[\w-]{20,}$/)
  await inv.getByRole('button', { name: 'סגירה' }).click()
  await expect(page.getByText(guideEmail)).toBeVisible()

  // המדריך, בטלפון שלו, בלי חשבון: פותח את הקישור, "התחברות", "פותחים קמפיין בחינם", נרשם
  const g = await device('phone')
  await g.page.goto(url.replace('https://localhost', ''))
  await expect(g.page.getByRole('heading', { name: 'הזמנה לצוות של קמפיין' })).toBeVisible()
  await g.page.getByRole('button', { name: 'התחברות' }).click()
  await g.page.getByRole('link', { name: 'פותחים קמפיין בחינם' }).click()
  await expect(g.page.getByRole('heading', { name: 'פותחים קמפיין בכמה דקות' })).toBeVisible()
  await g.page.getByRole('textbox', { name: 'אימייל' }).fill(guideEmail)
  await g.page.getByLabel('סיסמה').fill(`pw-${randomUUID()}`)
  await g.page.getByRole('button', { name: 'המשך', exact: true }).click()
  // אחרי ההרשמה הוא חוזר להזמנה (ולא לאשף של קמפיין חדש)
  await expect(g.page.getByRole('button', { name: 'הצטרפות לצוות' })).toBeVisible()
  await expect(g.page.getByText(guideEmail)).toBeVisible()
  await g.page.getByRole('button', { name: 'הצטרפות לצוות' }).click()
  await expect(g.page.getByRole('heading', { name: 'הצטרפתם לצוות!' })).toBeVisible()
  await expect(g.page.getByText('מדריך/ה של קבוצה')).toBeVisible()
  await g.page.getByRole('link', { name: 'לקמפיין' }).click()

  // המסך של המדריך: רק הקבוצה שלו
  await expect(g.page.getByRole('heading', { name: made.name, level: 1 })).toBeVisible()
  await expect(g.page.getByText('אתם רואים את הקבוצה שלכם בלבד.')).toBeVisible()
  await expect(g.page.getByRole('button', { name: `אישור הדיווח של ${mine}` })).toBeVisible()
  await expect(g.page.getByRole('button', { name: `אישור הדיווח של ${other}` })).toHaveCount(0)
  await expect(g.page.getByText(other)).toHaveCount(0)
  const stat = (label: string) => g.page.locator('.sf__stat').filter({ hasText: label }).locator('b')
  await expect(stat('משתתפים')).toHaveText('1')
  await expect(stat('ממתינים לאישור')).toHaveText('1')

  // המדריך מאשר את הדיווח של הקבוצה שלו
  await g.page.getByRole('button', { name: `אישור הדיווח של ${mine}` }).click()
  await expect(g.page.getByRole('button', { name: `אישור הדיווח של ${mine}` })).toHaveCount(0)
  const [pm] = await profilesNamed(made.slug, mine), [po] = await profilesNamed(made.slug, other)
  expect((await submissionsOf(pm.id)).map((s) => s.status)).toEqual(['approved'])
  expect((await submissionsOf(po.id)).map((s) => s.status)).toEqual(['pending'])

  // דיווח נוסף מהקבוצה שלו מגיע אליו (רענון המסך)
  await report(p1.page, 'שעת התנדבות')
  await g.page.reload()
  await expect(g.page.getByRole('button', { name: `אישור הדיווח של ${mine}` })).toBeVisible()

  // המנהל מסיר אותו מהצוות
  await page.reload()
  await skipTour(page)
  await page.getByRole('button', { name: 'הסרת מדריך/ה של קבוצה מהצוות' }).click()
  const rm = page.getByRole('dialog', { name: 'להסיר מהצוות?' })
  await rm.getByRole('button', { name: 'הסרה', exact: true }).click()
  await expect(rm).toBeHidden()
  await expect(page.getByRole('button', { name: 'הסרת מדריך/ה של קבוצה מהצוות' })).toHaveCount(0)
  const staffRows = await sql<{ active: boolean }>(
    `select s.active from gm_campaign_staff s join auth.users u on u.id = s.user_id where s.campaign_id = $1 and u.email = $2`, [cid, guideEmail])
  expect(staffRows.map((r) => r.active)).toEqual([false])

  // המסך שנשאר פתוח אצל המדריך: ניסיון לאשר נכשל, והדיווח נשאר ממתין
  await g.page.getByRole('button', { name: `אישור הדיווח של ${mine}` }).click()
  await expect(toasts(g.page).first()).toBeVisible()
  test.info().annotations.push({ type: 'removed-guide-approve', description: (await toasts(g.page).allInnerTexts()).join(' | ') })
  expect((await submissionsOf(pm.id)).map((s) => s.status)).toEqual(['approved', 'pending'])

  // ברענון: אין גישה
  await g.page.reload()
  await expect(g.page.getByRole('heading', { name: 'אין גישה לקמפיין הזה' })).toBeVisible()
  await expect(g.page.getByText(mine)).toHaveCount(0)
})
