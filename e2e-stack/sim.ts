import { mkdirSync } from 'node:fs'
import type { Locator, Page } from '@playwright/test'
import { test } from './fixtures'

/**
 * עזרי הסימולציות "יום בחיי" (בדיקות 51-53, באותו סגנון כמו 50): רגע בציר הזמן, מה האדם רואה, וצעד שאולי לא אפשרי.
 * כל רגע נרשם ביומן ה-CI ([day …]), ומה שהאדם ראה נרשם כעץ נגישות ([look day …]) ולפי הצורך כצילום (shots-out/,
 * מודפס ליומן עם GM_PRINT_SHOTS=1). את השיפוט כותבים ב-docs/DAY_IN_THE_LIFE_HE.md, מתוך היומן.
 */
const SHOTS = new URL('./shots-out/', import.meta.url).pathname
let shotN = 0
/** היום בשעון המואץ של הסימולציה הנוכחית (כל worker מריץ סימולציה אחת בכל פעם) */
export const clock = { day: 0, tag: 'sim' }

/** רגע בציר הזמן: מי, מה קרה. נכנס ליומן ולהערות הבדיקה. */
export function moment(who: string, what: string) {
  const line = `[day ${clock.day}] ${who}: ${what}`
  test.info().annotations.push({ type: 'moment', description: line })
  console.log(`[${clock.tag}] ${line}`)
}

/** מה האדם רואה עכשיו: עץ הנגישות (קצר) ליומן, ולפי הצורך גם צילום. */
export async function look(who: string, what: string, where: Page | Locator, shot = false) {
  const isPage = typeof (where as Page).goto === 'function'
  const page = isPage ? (where as Page) : (where as Locator).page()
  const loc = isPage ? page.locator('body') : (where as Locator)
  await page.waitForTimeout(400)
  const snap = await loc.ariaSnapshot({ timeout: 8_000 }).catch((e: Error) => `(${e.message.split('\n')[0]})`)
  console.log(`\n----- [${clock.tag}] [look day ${clock.day}] ${who}: ${what} (${page.url().replace('https://localhost', '')})\n${snap.slice(0, 5000)}\n-----`)
  if (shot) {
    mkdirSync(SHOTS, { recursive: true })
    const name = `${clock.tag}-${String(++shotN).padStart(2, '0')}-d${clock.day}-${who.replace(/\s+/g, '_')}.png`
    await page.screenshot({ path: SHOTS + name, scale: 'css', fullPage: false }).catch(() => {})
    console.log(`[shot] ${name}: ${what}`)
  }
}

/** צעד שעוד לא בטוח שאפשר לעשות במסך: אם לא הצליח, זה עצמו ממצא (נרשם עם מה שהיה במסך) והסימולציה ממשיכה. */
export async function attempt(who: string, what: string, page: Page, f: () => Promise<void>): Promise<boolean> {
  try { await f(); moment(who, `הצליח: ${what}`); return true } catch (e) {
    moment(who, `לא הצליח: ${what}: ${(e as Error).message.split('\n')[0].slice(0, 200)}`)
    await look(who, `אחרי שלא הצליח: ${what}`, page, true)
    return false
  }
}

/** בדיקה שמסומנת test.fail: היכן בדיוק נכשלה, כדי לוודא שזו התקלה המתועדת ולא צעד שבור בדרך */
export function logExpected(info: ReturnType<typeof test.info>) {
  if (info.expectedStatus === 'failed') console.log(`[צפוי להיכשל: ${info.title}] ${info.status === 'failed' ? (info.error?.message ?? '').split('\n').slice(0, 4).join(' | ') : 'עבר!'}`)
}

/** כל הסירובים מהשרת (4xx בפונקציות) מאז t0: מה, כמה פעמים, ובאיזו הודעה */
export function refusals(rows: { t?: number; p: string; action?: string; s: number; err?: string }[], t0: number) {
  const m = new Map<string, number>()
  for (const r of rows) if ((r.t ?? 0) >= t0 && r.s >= 400 && r.s < 500 && r.p.startsWith('/functions')) { const k = `${r.s} ${r.action ?? r.p} ${(r.err ?? '').slice(0, 80)}`; m.set(k, (m.get(k) ?? 0) + 1) }
  return [...m].map(([k, n]) => `${k} ×${n}`).join(' | ') || '(אין)'
}
