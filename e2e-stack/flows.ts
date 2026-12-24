import { randomUUID } from 'node:crypto'
import type { Locator, Page } from '@playwright/test'
import { expect } from './fixtures'

/**
 * שדה השם בחלון "מי משתתף?" ובכרטיס החידון. בקמפיין שבו השמות לא מוצגים בדף (ברירת המחדל בקמפיין אמיתי מאז
 * claude/integration 4e3c1af) התווית היא "השם שלך", ובשאר "שם שיוצג בקמפיין".
 */
export const NAME_FIELD = /^(שם שיוצג בקמפיין|השם שלך)$/

/** שמות ייחודיים לכל ריצה, כדי שבדיקות שרצות במקביל לא יראו זו את זו. */
export const uniq = () => randomUUID().slice(0, 8)

export type Manager = { email: string; password: string }

/** מנהל חדש נרשם באימייל ובסיסמה. הסיסמה אקראית בכל ריצה ולא נשמרת בשום קובץ. */
export async function signUp(page: Page): Promise<Manager> {
  const m = { email: `m-${uniq()}@example.com`, password: `pw-${randomUUID()}` }
  await page.goto('/#/start')
  await expect(page.getByRole('heading', { name: 'פותחים קמפיין בכמה דקות' })).toBeVisible()
  await page.getByRole('textbox', { name: 'אימייל' }).fill(m.email)
  await page.getByLabel('סיסמה').fill(m.password)
  await page.getByRole('button', { name: 'המשך', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'למי הקמפיין?' })).toBeVisible()
  return m
}

export type Made = { dashboard: string; campaign: string; slug: string; name: string }

/** האשף, מהשאלה הראשונה ועד "הקמפיין שלכם מוכן!". */
export async function wizard(page: Page, opts: { org?: string; goal?: RegExp; mode?: RegExp; length?: RegExp; name?: string } = {}): Promise<Made> {
  const name = opts.name ?? `קמפיין בדיקה ${uniq()}`
  await page.getByRole('button', { name: opts.org ?? 'תנועת נוער' }).click()
  await expect(page.getByRole('heading', { name: 'מה רוצים לעודד?' })).toBeVisible()
  await page.getByRole('button', { name: opts.goal ?? /חסד ומעשים טובים/ }).click()
  await expect(page.getByRole('heading', { name: 'איך זה יתנהל?' })).toBeVisible()
  await page.getByRole('button', { name: opts.mode ?? /כולם יחד ליעד אחד/ }).click()
  await expect(page.getByRole('heading', { name: 'כמה זמן?' })).toBeVisible()
  await page.getByRole('button', { name: opts.length ?? /יומיים/ }).click()
  await expect(page.getByRole('heading', { name: 'איך קוראים לו?' })).toBeVisible()
  await page.getByRole('textbox', { name: 'שם הקמפיין' }).fill(name)
  await page.getByRole('button', { name: 'פתיחת הקמפיין' }).click()
  await expect(page.getByRole('heading', { name: 'הקמפיין שלכם מוכן!' })).toBeVisible({ timeout: 40_000 })
  const dashboard = await page.getByRole('link', { name: 'כניסה לניהול הקמפיין' }).getAttribute('href')
  const campaign = await page.getByRole('link', { name: 'צפייה בדף הקמפיין' }).getAttribute('href')
  expect(dashboard).toMatch(/^#\/dashboard\/[\w-]+$/)
  expect(campaign).toMatch(/^#\/c\/[a-z0-9-]+$/)
  return { dashboard: '/' + dashboard!, campaign: '/' + campaign!, slug: campaign!.replace('#/c/', ''), name }
}

export async function skipTour(page: Page) {
  const skip = page.getByRole('button', { name: 'דילוג על הסיור' })
  await skip.or(page.getByRole('heading', { level: 1 })).first().waitFor()
  if (await skip.isVisible()) await skip.click()
}

/** הפעלת הקמפיין מהדשבורד, עם חלון האישור. */
export async function activate(page: Page, dashboard: string) {
  await page.goto(dashboard)
  await skipTour(page)
  await page.getByRole('button', { name: 'הפעלת הקמפיין' }).first().click()
  const dlg = page.getByRole('dialog', { name: 'להפעיל את הקמפיין?' })
  await dlg.getByRole('button', { name: 'כן, להפעיל' }).click({ timeout: 20_000 })
  await expect(dlg).toBeHidden()
  await expect(page.getByRole('button', { name: 'הפעלת הקמפיין' })).toHaveCount(0)
}

/**
 * קוד השחזור מתוך "הפרופיל מוכן". בהדגמה הקוד הוא 6 תווים ומוצג. בשרת האמיתי הוא ארוך, ומאז claude/integration 031cc92
 * הוא נשמר בלחיצה ("העתקת הקוד", "לשלוח לעצמי") ומוצג רק אחרי "להציג את הקוד", כמו שמשתמש היה עושה.
 */
export async function readCode(ready: Locator, timeout = 30_000): Promise<string> {
  const show = ready.getByRole('button', { name: 'להציג את הקוד' })
  const text = ready.getByText(/^[A-Za-z0-9.-]{6,}$/)
  await expect(show.or(text).first()).toBeVisible({ timeout })
  if (await show.isVisible()) await show.click()
  await expect(text).toBeVisible()
  return (await text.innerText()).trim()
}

/** משתתף חדש: "עשיתי!" על משימה, פרופיל, קוד שחזור. מחזיר את הקוד. */
export async function joinAndReport(page: Page, campaign: string, task: string, who: string, group?: string): Promise<string> {
  await page.goto(campaign)
  await page.getByRole('button', { name: `עשיתי! דיווח על ${task}` }).click()
  const dlg = page.getByRole('dialog', { name: 'מי משתתף?' })
  await dlg.getByRole('textbox', { name: NAME_FIELD }).fill(who)
  if (group) await dlg.getByRole('button', { name: group, exact: true }).click()
  await dlg.getByRole('button', { name: 'יצירת פרופיל' }).click()
  const ready = page.getByRole('dialog', { name: 'הפרופיל מוכן' })
  const code = await readCode(ready)
  await ready.getByRole('button', { name: 'המשך' }).click()
  await expect(ready).toBeHidden()
  return code
}

export const taskCard = (page: Page, task: string) => page.getByRole('article').filter({ has: page.getByRole('heading', { name: task }) })

/** The join name field: its label depends on the privacy of the campaign. */
export const NAME_BOX = /^(שם שיוצג בקמפיין|השם שלך)$/
