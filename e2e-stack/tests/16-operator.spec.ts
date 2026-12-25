import { test, expect, sql } from '../fixtures'
import { activate, signUp, skipTour, uniq, wizard } from '../flows'
import { track } from '../flows-1b'

/**
 * מסע 16: המפעיל. לקוח בנה קמפיין לשבועיים, שילם מחוץ למערכת, והמפעיל פותח לו חבילה מלוח ההפעלה. בודק גם את השער: בלי אימות
 * דו-שלבי אין כניסה, קוד שגוי נדחה, ומשתמש רגיל לא מקבל כלום. הלקוח רואה "שולמה" ומפעיל בעצמו, עם המקומות של החבילה.
 */
test('מפעיל: כניסה באימות דו-שלבי, חיפוש לקוח, רישום תשלום שהתקבל, והלקוח מפעיל מתי שהוא רוצה', async ({ page, device }, info) => {
  test.skip((info.project.use.viewport?.width ?? 0) < 1000, 'רץ פעם אחת, בפרויקט של המחשב')
  test.setTimeout(240_000)
  const cust = track('לקוח', await device('phone'))
  await signUp(cust.page)
  const made = await wizard(cust.page, { name: `קמפיין של לקוח ${uniq()}` })
  const cid = /dashboard\/([\w-]+)/.exec(made.dashboard)![1]

  const op = await signUp(page)
  const mfa = async () => {
    await page.goto('/#/control'); await page.reload()
    const setup = page.getByRole('button', { name: 'הגדרת אפליקציית אימות' })
    await setup.or(page.getByRole('textbox', { name: 'הקוד מהאפליקציה' })).first().waitFor({ timeout: 30_000 })
    if (await setup.isVisible()) await setup.click()
    await page.getByRole('textbox', { name: 'הקוד מהאפליקציה' }).fill('111111')
    await page.getByRole('button', { name: 'אימות', exact: true }).click()
    await expect(page.getByRole('alert').or(page.locator('.ui-banner')).first()).toBeVisible()
    await page.getByRole('textbox', { name: 'הקוד מהאפליקציה' }).fill('246810')
    await page.getByRole('button', { name: 'אימות', exact: true }).click()
  }
  // עוד לא מפעיל: גם אחרי אימות דו-שלבי אין נתונים
  await mfa()
  await expect(page.getByText('החשבון הזה אינו חשבון מפעיל')).toBeVisible({ timeout: 30_000 })

  await sql('insert into gm_platform_operators(user_id) select id from auth.users where email = $1', [op.email])
  await page.reload()
  await expect(page.getByRole('heading', { name: 'מה מחכה לי' })).toBeVisible({ timeout: 30_000 })
  await page.getByRole('searchbox').fill(made.name)
  await page.getByRole('listitem').filter({ hasText: made.name }).getByRole('button').click()
  const dlg = page.getByRole('dialog', { name: made.name })
  // הלקוח העביר 200 ש"ח בביט: נרשם תשלום, והקמפיין לא מתחיל
  await dlg.getByRole('button', { name: 'רישום תשלום שהתקבל' }).click()
  await dlg.getByRole('spinbutton', { name: /כמה התקבל/ }).fill('200')
  await dlg.getByRole('combobox', { name: 'איך שולם' }).selectOption({ label: 'ביט' })
  await dlg.getByRole('textbox', { name: 'מספר קבלה או חשבונית' }).fill('קבלה 1024')
  await dlg.getByRole('button', { name: 'רישום התשלום' }).click()
  await expect(page.getByText(/^התשלום נרשם/)).toBeVisible({ timeout: 30_000 })
  await expect(dlg).toContainText('₪200')
  const state = async () => (await sql<{ status: string; places: number | null }>(`select c.status, (select participant_limit from campaign_runs r where r.campaign_id = c.id) as places from campaigns c where id = $1`, [cid]))[0]
  expect(await state()).toEqual({ status: 'DRAFT', places: null })

  // הלקוח רואה "שולמה", ומפעיל בעצמו
  await cust.page.goto(made.dashboard); await cust.page.reload(); await skipTour(cust.page)
  await expect(cust.page.getByText(/שולמה, אפשר להפעיל מתי שרוצים/)).toBeVisible({ timeout: 30_000 })
  await activate(cust.page, made.dashboard)
  await expect.poll(state, { timeout: 30_000 }).toEqual({ status: 'LIVE', places: 80 })
  await cust.page.goto(made.campaign)
  await expect(cust.page.getByRole('heading', { level: 1, name: made.name })).toBeVisible({ timeout: 60_000 })
  // ובעמוד הרכישות של הלקוח
  await cust.page.goto('/#/purchases'); await cust.page.reload()
  await expect(cust.page.getByText(/200/).first()).toBeVisible({ timeout: 30_000 })

  // כל האזורים נטענים על שרת אמיתי, בלי הודעת שגיאה
  const bad: string[] = []
  await page.goto('/#/control'); await page.reload()
  for (const area of ['לקוחות', 'כסף', 'שירות', 'מערכת']) {
    await page.getByRole('tablist', { name: 'אזורי הניהול' }).getByRole('tab', { name: area, exact: true }).click()
    const names = (await page.getByRole('tablist', { name: area }).getByRole('tab').allInnerTexts()).map((n) => n.trim())
    for (const n of names) {
      await page.getByRole('tablist', { name: area }).getByRole('tab', { name: n, exact: true }).click(); await page.waitForTimeout(1500)
      const t = await page.locator('main').innerText()
      if (/לנסות שוב|משהו השתבש|undefined|NaN/.test(t)) bad.push(`${area} › ${n}: ${t.replace(/\s+/g, ' ').slice(0, 200)}`)
    }
  }
  expect(bad).toEqual([])
})
