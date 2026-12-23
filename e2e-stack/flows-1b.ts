import type { Page } from '@playwright/test'
import { expect } from './fixtures'
import { skipTour } from './flows'

/* ---------- חידון חי (מסע 6) ---------- */

/** שאלות קבועות עם תשובה מסומנת, כדי שהבדיקה תדע מה נכון. בפורמט ההדבקה של הסטודיו (מ-Word או מוואטסאפ). */
export const QUIZ = [
  { text: 'מהי בירת ישראל?', options: ['חיפה', 'ירושלים'], right: 'ירושלים', wrong: 'חיפה' },
  { text: 'כמה ימים בשבוע?', options: ['שישה', 'שבעה'], right: 'שבעה', wrong: 'שישה' },
  { text: 'כמה נרות בחנוכייה בלי השמש?', options: ['שמונה', 'עשרה'], right: 'שמונה', wrong: 'עשרה' },
] as const
const PASTE = QUIZ.map((q, i) => `${i + 1}. ${q.text}\nא. ${q.options[0]}\nב. ${q.options[1]}\nתשובה: ${q.options.indexOf(q.right as never) === 0 ? 'א' : 'ב'}`).join('\n\n')

/** המנהל: לשונית החידונים, הדבקת השאלות, שם, "הפעלה". מחזיר את קוד המשחק ואת כתובת חדר הבקרה. */
export async function openQuizRoom(page: Page, dashboard: string, title: string): Promise<{ code: string; hostUrl: string }> {
  await page.goto(`${dashboard}/quiz`)
  await skipTour(page)
  await page.getByRole('button', { name: /להדביק שאלות/ }).click()
  const add = page.getByRole('dialog', { name: 'הוספת שאלות' })
  await add.getByRole('textbox', { name: /הדביקו שאלות/ }).fill(PASTE)
  await expect(add.getByText(`נמצאו ${QUIZ.length} שאלות`)).toBeVisible()
  await add.getByRole('button', { name: `הוספת ${QUIZ.length} שאלות` }).click()
  const ed = page.getByRole('dialog', { name: 'עורך החידון' })
  await ed.getByRole('textbox', { name: 'שם החידון' }).fill(title)
  await expect(ed.getByText('החידון מוכן')).toBeVisible()
  await ed.getByRole('button', { name: 'הפעלה', exact: true }).click()
  await page.waitForURL(/#\/host\/[\w-]+\/[\w-]+/, { timeout: 30_000 })
  const codeBtn = page.getByRole('button', { name: /^הצטרפות: קוד \d{6}/ })
  await expect(codeBtn).toBeVisible({ timeout: 30_000 })
  const code = /קוד (\d{6})/.exec((await codeBtn.getAttribute('aria-label')) ?? '')![1]
  return { code, hostUrl: page.url().replace(/^https:\/\/localhost/, '') }
}

/** הכפתור הגדול של המנחה, לפי מה שהוא אומר עכשיו (התווית מתחלפת לפי השלב). */
export const hostGo = (page: Page, label: string | RegExp) => page.getByRole('button', { name: label }).and(page.locator('.qh__go')).first()

/** טלפון חדש לגמרי שנכנס בקישור של החידון: הצטרפות קצרה לקמפיין, קוד שחזור, דמות, "כניסה לחידון". */
export async function joinQuiz(page: Page, code: string, who: string) {
  await page.goto(`/#/q/${code}`)
  const card = page.getByRole('region', { name: 'נכנסים לחידון! 🎮' })
  await card.getByRole('textbox', { name: 'שם שיוצג בקמפיין' }).fill(who)
  await card.getByRole('button', { name: 'נכנסים לחידון 🎮' }).click()
  // אמור להופיע כרטיס "הפרופיל מוכן" עם קוד השחזור ו"המשך". היום הדף קופץ ישר למסך הדמות (ממצא, בדיקה 06b),
  // ולכן כאן ממשיכים בכל אחת מהשתיים, כדי שהמסע עצמו ייבדק
  const next = page.getByRole('region', { name: 'הפרופיל מוכן' }).getByRole('button', { name: 'המשך' })
  await next.or(page.getByRole('button', { name: 'כניסה לחידון' })).first().waitFor({ timeout: 30_000 })
  if (await next.isVisible()) await next.click()
  await enterRoom(page)
}

/** מסך הדמות (גם בחזרה אחרי ניתוק): "כניסה לחידון" ומחכים שהשרת יכניס. */
export async function enterRoom(page: Page) {
  await page.getByRole('button', { name: 'כניסה לחידון' }).click({ timeout: 30_000 })
  await expect(page.getByRole('button', { name: 'כניסה לחידון' })).toBeHidden({ timeout: 30_000 })
}

/** שחקן לוחץ על אחת התשובות כשהשעון פתוח. */
export async function answer(page: Page, text: string) {
  const tile = page.getByRole('button', { name: new RegExp(`: ${text}$`) })
  await expect(tile).toBeEnabled({ timeout: 30_000 })
  await tile.click()
  await expect(page.getByRole('status').filter({ hasText: /התשובה נקלטה|הזמן נגמר/ })).toBeVisible({ timeout: 20_000 })
}

/* ---------- אבחון: עץ הנגישות של כל המכשירים במסע שנכשל, ישר ליומן של הג'וב ---------- */
const tracked = new Map<string, Page>()
/** רושם מכשיר בשם, כדי שאם המסע נכשל יודפס מה הוא הראה (diag.mjs מדפיס רק דף אחד) */
export function track<T extends { page: Page } | Page>(name: string, d: T): T {
  const p: Page = 'page' in d ? (d as { page: Page }).page : (d as Page)
  tracked.set(name, p)
  // חריגה שלא נתפסה: איזה מכשיר, באיזו כתובת ומאיזה קוד (הבדיקה עצמה נכשלת עליה דרך fixtures.ts)
  p.on('pageerror', (e) => console.log(`[${name}] uncaught at ${p.url()}: ${e.message}\n${(e.stack ?? '').split('\n').slice(0, 6).join('\n')}`))
  return d
}
type Row = { t?: number; p: string; action?: string; s: number; err?: string }
let t0 = 0
export const markStart = () => { t0 = Date.now() }
export async function dumpTracked(failed: boolean, log?: () => Promise<Row[]>) {
  if (failed && log) {
    const rows = (await log().catch(() => [] as Row[])).filter((r) => (r.t ?? 0) >= t0 && (r.p.startsWith('/functions') || r.s >= 400))
    console.log(`\n----- קריאות לשרת בזמן המסע (${rows.length}):\n` + rows.map((r) => `${r.s} ${r.p.replace('/functions/v1/', '')} ${r.action ?? ''}${r.s >= 400 ? ` ${r.err ?? ''}`.slice(0, 160) : ''}`).join('\n').slice(-12000))
  }
  if (failed) for (const [k, p] of tracked) {
    if (p.isClosed()) continue
    const snap = await p.locator('body').ariaSnapshot({ timeout: 4000 }).catch((e: Error) => `(${e.message.split('\n')[0]})`)
    console.log(`\n----- ${k}: ${p.url()}\n${snap.slice(0, 20000)}`)
  }
  tracked.clear()
}

/** פתיחת הדשבורד מהשרת. goto לאותה כתובת לא טוען מחדש (רק hash), והדשבורד לא מתעדכן לבד (ממצא F-1b-03), ולכן reload */
export async function freshDashboard(page: Page, dashboard: string) {
  if (page.url().endsWith(dashboard.replace(/^\//, ''))) await page.reload(); else await page.goto(dashboard)
  await skipTour(page)
}

/** מרעננים עד שמשהו מופיע: המספרים בדשבורד מגיעים מתמונת מצב שהשרת מפרסם אחרי כמה שניות, והדף לא מושך אותה שוב לבד (F-1b-04) */
export async function reloadUntil(page: Page, what: ReturnType<Page['getByText']>, timeout = 60_000) {
  const end = Date.now() + timeout
  for (;;) {
    if (await what.first().isVisible()) return
    if (Date.now() > end) return expect(what.first()).toBeVisible({ timeout: 1 })
    await page.waitForTimeout(3000)
    await page.reload()
    await skipTour(page)
  }
}
