import { randomUUID } from 'node:crypto'
import type { Page } from '@playwright/test'
import { checkPage, expect } from './fixtures'

type Health = { errors: string[]; external: string[] }

/** שם המשתתף ושם הקמפיין של הבדיקות. הם נוצרים בדפדפן של הבדיקה בלבד (מצב הדגמה) ונמחקים איתו. */
export const PARTICIPANT = 'בודק אוטומטי'
export const CAMPAIGN = 'קמפיין בדיקה אוטומטית'

/** פותחים קמפיין חדש דרך האשף, צעד אחרי צעד, ובודקים כל מסך בדרך. */
export async function createCampaign(page: Page, health: Health, opts: { check?: boolean } = {}) {
  const check = (w: string) => (opts.check ? checkPage(page, health, w) : Promise.resolve())
  await page.goto('/#/start')
  await expect(page.getByRole('heading', { name: 'למי הקמפיין?' })).toBeVisible()
  await check('אשף: למי הקמפיין')
  await page.getByRole('button', { name: 'תנועת נוער' }).click()

  await expect(page.getByRole('heading', { name: 'מה רוצים לעודד?' })).toBeVisible()
  await check('אשף: מה רוצים לעודד')
  await page.getByRole('button', { name: /חסד ומעשים טובים/ }).click()

  await expect(page.getByRole('heading', { name: 'איך זה יתנהל?' })).toBeVisible()
  await check('אשף: איך זה יתנהל')
  await page.getByRole('button', { name: /כולם יחד ליעד אחד/ }).click()

  await expect(page.getByRole('heading', { name: 'כמה זמן?' })).toBeVisible()
  await check('אשף: כמה זמן')
  await page.getByRole('button', { name: /יומיים/ }).click()

  await expect(page.getByRole('heading', { name: 'איך קוראים לו?' })).toBeVisible()
  await check('אשף: איך קוראים לו')
  await page.getByRole('textbox', { name: 'שם הקמפיין' }).fill(CAMPAIGN)
  await page.getByRole('button', { name: 'פתיחת הקמפיין' }).click()

  // ההרשמה באה בסוף, והקמפיין נפתח מיד אחריה. מי שכבר מחובר (קמפיין שני באותה בדיקה) מדלג עליה
  const register = page.getByRole('heading', { name: 'נשאר רק להירשם' })
  await register.or(page.getByRole('heading', { name: 'הקמפיין שלכם מוכן!' })).first().waitFor()
  if (await register.isVisible()) {
    await expect(page.getByRole('heading', { name: 'נשאר רק להירשם' })).toBeVisible()
    await check('הרשמה לאשף')
    await page.getByRole('textbox', { name: 'אימייל' }).fill('e2e@example.com')
    // מצב הדגמה: ההרשמה נשמרת רק בדפדפן של הבדיקה. ערך אקראי בכל ריצה, בלי סיסמה קבועה בקוד.
    await page.getByRole('textbox', { name: 'סיסמה' }).fill(`e2e-${randomUUID()}`)
    await page.getByRole('button', { name: 'המשך', exact: true }).click()
  }

  await expect(page.getByRole('heading', { name: 'הקמפיין שלכם מוכן!' })).toBeVisible()
  await expect(page.getByText('מצב הדגמה · הנתונים נשמרים רק בדפדפן הזה')).toBeVisible()
  await check('אשף: הקמפיין מוכן')
  const dashboard = await page.getByRole('link', { name: 'לניהול ולהפעלה' }).getAttribute('href')
  const campaign = await page.getByRole('link', { name: 'צפייה בדף הקמפיין' }).getAttribute('href')
  expect(dashboard).toMatch(/^#\/dashboard\/[\w-]+$/)
  expect(campaign).toMatch(/^#\/c\/[a-z0-9-]+$/)
  return { dashboard: '/' + dashboard!, campaign: '/' + campaign! }
}

/** סיור ההיכרות בדשבורד נפתח בכניסה הראשונה. */
export async function skipTour(page: Page) {
  const skip = page.getByRole('button', { name: 'דילוג על הסיור' })
  await skip.or(page.getByRole('heading', { level: 1 })).first().waitFor()
  if (await skip.isVisible()) await skip.click()
}

/** הפעלת הקמפיין מהדשבורד (עם חלון האישור). */
export async function activate(page: Page, dashboard: string) {
  await page.goto(dashboard)
  await skipTour(page)
  await page.getByRole('button', { name: 'הפעלת הקמפיין' }).first().click()
  const dlg = page.getByRole('dialog', { name: 'להפעיל את הקמפיין?' })
  await dlg.getByRole('button', { name: 'כן, להפעיל' }).click({ timeout: 20_000 })
  await expect(dlg).toBeHidden()
  await expect(page.getByText('פעיל', { exact: true }).filter({ visible: true }).first()).toBeVisible()
  await expect(page.getByRole('button', { name: 'הפעלת הקמפיין' })).toHaveCount(0)
}

/** משתתף חדש בדף הקמפיין: לוחץ "עשיתי!" על משימה, יוצר פרופיל, ושומר את קוד השחזור. */
export async function joinAndReport(page: Page, campaign: string, task: string, group?: string) {
  await page.goto(campaign)
  await page.getByRole('button', { name: `עשיתי! דיווח על ${task}` }).click()
  const who = page.getByRole('dialog', { name: 'מי משתתף?' })
  const name = who.getByRole('textbox', { name: /שם שיוצג בקמפיין|השם שלך/ })
  await name.fill(PARTICIPANT)
  if (group) await who.getByRole('button', { name: group, exact: true }).click()
  const create = who.getByRole('button', { name: 'יצירת פרופיל' })
  // בדפדפנים איטיים יותר (WebKit, Firefox) הכפתור נשאר כבוי לפעמים: אומרים מה יש בשדה, במקום לחכות עד סוף הזמן
  await expect(create).toBeEnabled({ timeout: 20_000 }).catch(async (e) => {
    throw new Error(`"יצירת פרופיל" נשאר כבוי. השם בשדה: "${await name.inputValue().catch(() => '?')}". קבוצה נבחרה: ${await who.locator('[aria-pressed="true"], [aria-checked="true"]').count()}\n${e}`)
  })
  await create.click()
  const ready = page.getByRole('dialog', { name: 'הפרופיל מוכן' })
  await expect(ready.getByText(/^[A-Z0-9]{6}$/)).toBeVisible()
  await ready.getByRole('button', { name: 'המשך' }).click()
  await expect(ready).toBeHidden()
}

/** האשף עד מסך ההרשמה: השאלות קודם, החשבון בסוף. */
export async function toSignup(page: Page) {
  await page.goto('/#/start')
  for (const pick of ['תנועת נוער', /חסד ומעשים טובים/, /כולם יחד ליעד אחד/, /יומיים/]) await page.getByRole('button', { name: pick }).first().click()
  await page.getByRole('textbox', { name: 'שם הקמפיין' }).fill(CAMPAIGN)
  await page.getByRole('button', { name: 'פתיחת הקמפיין' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'נשאר רק להירשם' })).toBeVisible()
}
