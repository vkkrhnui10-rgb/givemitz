import { test as base, devices, expect, type Browser, type BrowserContext, type Page } from '@playwright/test'
import pg from 'pg'

/**
 * בכל בדיקה מול המערכת המקומית:
 * - כל שגיאת קונסול וכל חריגה בכל דף (גם בדפים של "מכשירים" נוספים) נאספות, והבדיקה נכשלת אם יש כאלה.
 * - בקשה לכתובת שאינה המערכת המקומית נחסמת ונרשמת. כך אין שום מגע בשרת אמיתי.
 * - בסוף: יומן השער (/__log). כל תשובת 5xx של השרת בזמן הבדיקה מכשילה אותה, וכל ה-4xx נשמרים כצרופה.
 */
export const HOST = 'gmlocal0000000000000.supabase.co'
const LOCAL = new Set(['localhost', '127.0.0.1', HOST, 'challenges.cloudflare.com'])

type Health = { errors: string[]; external: string[] }
type Kind = 'phone' | 'desktop'
/** serviceWorkers: 'allow' only where a test needs the installed-app shell (for example a reload while offline). */
export type DeviceOpts = { serviceWorkers?: 'allow' | 'block' }
export type Device = { context: BrowserContext; page: Page; health: Health }
type LogRow = { t?: number; ms?: number; p: string; action?: string; s: number; err?: string; req?: string }

const healthOf = new WeakMap<Page, Health>()

/**
 * הבדיקה עצמה ניתקה את הרשת (context.setOffline): עד 5 שניות אחרי שהיא חוזרת, בקשות שנכשלו עוד נרשמות.
 * כרום רושם אותן כ-"Failed to load resource" (מסונן למטה). פיירפוקס וספארי רושמים את אותו כישלון רשת בניסוח של CORS:
 * "CORS request did not succeed" (פיירפוקס) ו-"due to access control checks" (ספארי, לפעמים כחריגה). רק בזמן ניתוק שהבדיקה
 * יצרה, ורק לשער המקומי, הן לא נחשבות שגיאה; אותן הודעות כשהרשת מחוברת (CORS אמיתי שבור) עדיין מכשילות.
 */
const cutUntil = new WeakMap<BrowserContext, number>()
function trackOffline(context: BrowserContext) {
  if (cutUntil.has(context)) return
  cutUntil.set(context, 0)
  const set = context.setOffline.bind(context)
  context.setOffline = async (offline: boolean) => { cutUntil.set(context, offline ? Infinity : Date.now() + 5000); return set(offline) }
}
const networkCut = (context: BrowserContext, text: string) => Date.now() < (cutUntil.get(context) ?? 0) && text.includes(HOST)
  && (text.includes('(Reason: CORS request did not succeed)') || text.includes('due to access control checks'))

function watch(context: BrowserContext, page: Page, h: Health) {
  healthOf.set(page, h)
  trackOffline(context)
  page.on('console', (m) => {
    if (m.type() !== 'error') return
    const text = m.text(), loc = m.location()
    // הדפדפן רושם "Failed to load resource" על כל תשובה שאינה 2xx (למשל 401 כשאין התחברות). השער רושם אותן, וה-5xx מכשילות בנפרד.
    if (text.startsWith('Failed to load resource')) return
    if (networkCut(context, text)) return
    h.errors.push(`${text}${loc.url ? ` (${loc.url}:${loc.lineNumber})` : ''}`)
  })
  page.on('pageerror', (e) => { if (!networkCut(context, e.message)) h.errors.push(`uncaught: ${e.message}`) })
}

async function guard(context: BrowserContext, h: Health) {
  await context.route((url) => !LOCAL.has(url.hostname) && !['data:', 'blob:'].includes(url.protocol), (route) => {
    h.external.push(route.request().url())
    return route.abort('blockedbyclient')
  })
}

const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }
const DESKTOP = { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, isMobile: false, hasTouch: false }

export const test = base.extend<{ health: Health; device: (kind?: Kind, opts?: DeviceOpts) => Promise<Device>; serverLog: () => Promise<LogRow[]> }>({
  health: [async ({ page, context }, use, info) => {
    const h: Health = { errors: [], external: [] }
    await guard(context, h); watch(context, page, h)
    const t0 = Date.now()
    await use(h)
    const log = await fetchLog(context)
    const mine = log.filter((r) => (r.t ?? 0) >= t0 - 500)
    const bad = mine.filter((r) => r.s >= 400)
    if (bad.length) await info.attach('server-4xx-5xx.json', { body: JSON.stringify(bad, null, 1), contentType: 'application/json' })
    await info.attach('server-calls.json', { body: JSON.stringify(mine.map(({ p, action, s, ms }) => ({ p, action, s, ms })), null, 0), contentType: 'application/json' })
    expect(h.external, 'בקשות לכתובות מחוץ למערכת המקומית (נחסמו)').toEqual([])
    // ממצא ידוע שמסומן בבדיקה עצמה (annotation 'known-uncaught' עם ביטוי רגולרי): נרשם כצרופה ולא מכשיל, כדי שבדיקה לא תהיה הפכפכה
    const known = info.annotations.filter((a) => a.type === 'known-uncaught' && a.description).map((a) => new RegExp(a.description!))
    const errors = h.errors.filter((e) => !known.some((k) => k.test(e)))
    if (errors.length < h.errors.length) await info.attach('known-uncaught.txt', { body: h.errors.filter((e) => !errors.includes(e)).join('\n'), contentType: 'text/plain' })
    expect(errors, 'שגיאות בקונסול').toEqual([])
    expect(mine.filter((r) => r.s >= 500).map((r) => `${r.s} ${r.p} ${r.action ?? ''}: ${r.err ?? ''}`), 'תשובות 5xx מהשרת').toEqual([])
  }, { auto: true }],
  device: async ({ browser, health }, use) => {
    const made: Device[] = []
    await use(async (kind = 'phone', opts = {}) => {
      const d = await newDevice(browser, kind, health, opts)
      made.push(d); return d
    })
    for (const d of made) await d.context.close()
  },
  serverLog: async ({ context }, use) => { await use(() => fetchLog(context)) },
})

/** "מכשיר" נוסף: הקשר דפדפן נפרד לגמרי (עוגיות, אחסון), עם אותה שמירה על שגיאות. השגיאות שלו נכנסות לאותה רשימה. */
export async function newDevice(browser: Browser, kind: Kind, h: Health, opts: DeviceOpts = {}): Promise<Device> {
  const engine = browser.browserType().name()
  // מכשיר נוסף באותו מנוע: ב-webkit טלפון הוא אייפון (זהות הדפדפן), בפיירפוקס אין מצב "נייד"
  const shape = kind === 'phone' ? { ...(engine === 'webkit' ? { userAgent: devices['iPhone 13'].userAgent } : {}), ...PHONE } : DESKTOP
  const context = await browser.newContext({ ...shape, ...(engine === 'firefox' ? { isMobile: false } : {}), ignoreHTTPSErrors: true, locale: 'he-IL', timezoneId: 'Asia/Jerusalem', serviceWorkers: opts.serviceWorkers ?? 'block', baseURL: 'https://localhost' })
  await guard(context, h)
  const page = await context.newPage()
  watch(context, page, h)
  return { context, page, health: h }
}

async function fetchLog(context: BrowserContext): Promise<LogRow[]> {
  const r = await context.request.get('https://localhost/__log').catch(() => null)
  return r?.ok() ? ((await r.json()) as LogRow[]) : []
}

export { expect }

/* ---------- המסד המקומי: לבדיקה בלבד (למשל שהשם באמת נמחק). לא כותבים בו מכאן. ---------- */
let pool: pg.Pool | null = null
export async function sql<T = Record<string, unknown>>(q: string, params: unknown[] = []): Promise<T[]> {
  pool ??= new pg.Pool({ host: '127.0.0.1', port: Number(process.env.GM_LOAD_PORT ?? 54397), user: 'postgres', database: 'gm_chain', max: 2 })
  return (await pool.query(q, params)).rows as T[]
}
