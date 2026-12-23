#!/usr/bin/env node
/**
 * בדיקת עשן ל-staging, בקריאה בלבד. אין כאן שום סוד, ושום בקשה שכותבת משהו לא יוצאת.
 *
 * שימוש:
 *   SMOKE_URL=https://givemitz-staging.pages.dev node scripts/smoke-staging.mjs
 *   SMOKE_CAMPAIGN=<slug של קמפיין קיים>   (רשות: בודק גם את דף הקמפיין, דף הקבוצות והמסך הגדול שלו)
 *   SMOKE_NO_BROWSER=1                       (רשות: רק בדיקות HTTP, בלי דפדפן)
 *
 * מה נבדק:
 *  1. HTTP: הדף הראשי עונה 200 כ-HTML, כותרות האבטחה קיימות, ו-connect-src של ה-CSP כולל wss:// (Realtime של החידון החי).
 *     כל קובץ JS ו-CSS שה-HTML מפנה אליו נטען (200).
 *  2. דפדפן (Chromium של e2e, `npm run e2e:install`): כל נתיב hash עולה, האפליקציה מציירת תוכן, ואין שגיאות בקונסול
 *     ולא חריגות שלא נתפסו.
 * קריאה בלבד: הדפדפן מעביר רק GET/HEAD/OPTIONS, ו-POST אחד בלבד: קריאה לפונקציית campaign-api עם action שמתחיל ב-public-
 * (קריאות ציבוריות). כל בקשה אחרת נחסמת ונספרת ככישלון, כך שהבדיקה לא יכולה להתחבר, לדווח, להירשם או לשלם.
 * יציאה 0 כשהכול עבר, 1 כשמשהו נכשל, 2 כשחסר משהו להרצה (כתובת, דפדפן).
 */
import { createRequire } from 'node:module'
import { fileURLToPath, pathToFileURL } from 'node:url'
import path from 'node:path'

/** Hash routes that load without data of a specific campaign. Routes behind a sign-in show their sign-in screen. */
export const ROUTES = ['', 'start', 'branches', 'login', 'campaigns', 'dashboard', 'help', 'control', 'pricing', 'terms', 'privacy',
  'accessibility', 'schools', 'new', 'purchases', 'account', 'for/communities', 'city', 'city-join', 'q', 'not-a-page']
/** Routes of one campaign (SMOKE_CAMPAIGN). */
export const campaignRoutes = (slug) => [`c/${slug}`, `c/${slug}/tv`]

/** The security headers of an HTML answer. Returns the problems in Hebrew (empty = fine). */
export function checkHeaders(get) {
  const problems = []
  const csp = get('content-security-policy') ?? ''
  if (!csp) problems.push('אין כותרת Content-Security-Policy')
  else {
    const connect = /(?:^|;)\s*connect-src\s+([^;]*)/i.exec(csp)?.[1] ?? ''
    if (!connect) problems.push('ב-CSP אין connect-src')
    else if (!/\bwss:\/\/\S+/.test(connect)) problems.push('connect-src ב-CSP לא כולל wss:// (החידון החי ייפול לשאילתות חוזרות)')
    if (!/frame-ancestors\s+'none'|frame-ancestors\s+'self'/i.test(csp) && !get('x-frame-options')) problems.push('אין הגנה מהטמעה (frame-ancestors או X-Frame-Options)')
  }
  if ((get('x-content-type-options') ?? '').toLowerCase() !== 'nosniff') problems.push('אין X-Content-Type-Options: nosniff')
  if (!get('referrer-policy')) problems.push('אין Referrer-Policy')
  if (!get('strict-transport-security')) problems.push('אין Strict-Transport-Security')
  return problems
}

/** May the smoke browser send this request? Reads only: GET/HEAD/OPTIONS, or a public read of campaign-api. */
export function readOnly({ method, url, body }) {
  const m = String(method).toUpperCase()
  if (m === 'GET' || m === 'HEAD' || m === 'OPTIONS') return true
  if (m !== 'POST') return false
  let u
  try { u = new URL(url) } catch { return false }
  if (u.pathname !== '/functions/v1/campaign-api') return false
  try { const b = JSON.parse(body ?? ''); return typeof b?.action === 'string' && /^public-[a-z-]+$/.test(b.action) } catch { return false }
}

/** The JS and CSS files the HTML loads (same origin), as absolute URLs. */
export function htmlAssets(html, base) {
  const out = new Set()
  for (const m of html.matchAll(/<(?:script|link)\b[^>]*?(?:src|href)="([^"]+\.(?:js|css))"/g)) {
    const u = new URL(m[1], base)
    if (u.origin === new URL(base).origin) out.add(u.href)
  }
  return [...out]
}

function baseUrl(env) {
  const raw = env.SMOKE_URL ?? ''
  let u
  try { u = new URL(raw) } catch { return null }
  if (u.protocol !== 'https:' || u.username || u.password) return null
  u.hash = ''; u.search = ''
  if (!u.pathname.endsWith('/')) u.pathname += '/'
  return u.href
}

async function httpChecks(base, log) {
  const fail = []
  const res = await fetch(base, { redirect: 'follow', headers: { accept: 'text/html' } })
  log(`GET ${base} → ${res.status}`)
  if (res.status !== 200) fail.push(`הדף הראשי ענה ${res.status}`)
  if (!(res.headers.get('content-type') ?? '').includes('text/html')) fail.push('הדף הראשי לא חזר כ-HTML')
  for (const p of checkHeaders((k) => res.headers.get(k))) fail.push(p)
  const html = await res.text()
  const assets = htmlAssets(html, base)
  if (!assets.length) fail.push('ב-HTML אין קובצי JS או CSS')
  for (const a of assets) {
    const r = await fetch(a, { method: 'GET' })
    await r.arrayBuffer()
    if (r.status !== 200) fail.push(`${new URL(a).pathname} ענה ${r.status}`)
  }
  log(`נבדקו ${assets.length} קבצים מה-HTML`)
  return fail
}

async function loadChromium() {
  const require = createRequire(import.meta.url)
  const here = path.dirname(fileURLToPath(import.meta.url))
  for (const from of [path.join(here, '../e2e/package.json'), path.join(here, '../package.json')]) {
    try { return require(createRequire(from).resolve('playwright-core')).chromium } catch { /* try the next place */ }
  }
  return null
}

async function browserChecks(base, routes, log) {
  const chromium = await loadChromium()
  if (!chromium) return { missing: true, fail: [] }
  const fail = []
  const browser = await chromium.launch(process.env.E2E_CHROMIUM_PATH ? { executablePath: process.env.E2E_CHROMIUM_PATH } : {})
  try {
    const context = await browser.newContext({ locale: 'he-IL', serviceWorkers: 'block' })
    const blocked = []
    await context.route('**/*', (route) => {
      const r = route.request()
      if (readOnly({ method: r.method(), url: r.url(), body: r.postData() })) return route.continue()
      blocked.push(`${r.method()} ${new URL(r.url()).pathname}`)
      return route.abort('blockedbyclient')
    })
    for (const r of routes) {
      const page = await context.newPage()
      const errors = []
      page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 200)) })
      page.on('pageerror', (e) => errors.push(`חריגה: ${String(e.message).slice(0, 200)}`))
      const url = `${base}#/${r}`
      try {
        await page.goto(url, { waitUntil: 'load', timeout: 30_000 })
        await page.waitForFunction(() => (document.getElementById('root')?.innerText ?? '').trim().length > 20, null, { timeout: 15_000 })
        await page.waitForTimeout(1500)
      } catch (e) { errors.push(`לא עלה: ${String(e.message).split('\n')[0]}`) }
      log(`${errors.length ? '✗' : '✓'} #/${r}${errors.length ? `: ${errors.join(' | ')}` : ''}`)
      for (const e of errors) fail.push(`#/${r}: ${e}`)
      await page.close()
    }
    for (const b of blocked) fail.push(`בקשה שאינה קריאה נחסמה: ${b}`)
  } finally { await browser.close() }
  return { missing: false, fail }
}

export async function main(env = process.env, log = (s) => console.log(s)) {
  const base = baseUrl(env)
  if (!base) { log('חסרה כתובת: SMOKE_URL=https://<staging> (רק https, בלי שם משתמש או סיסמה)'); return 2 }
  log(`בדיקת עשן בקריאה בלבד: ${base}`)
  const fail = await httpChecks(base, log)
  if (env.SMOKE_NO_BROWSER === '1') log('דילגתי על הדפדפן (SMOKE_NO_BROWSER=1)')
  else {
    const slug = env.SMOKE_CAMPAIGN && /^[a-z0-9-]{6,100}$/.test(env.SMOKE_CAMPAIGN) ? env.SMOKE_CAMPAIGN : null
    const b = await browserChecks(base, [...ROUTES, ...(slug ? campaignRoutes(slug) : [])], log)
    if (b.missing) { log('לא נמצא Chromium של הבדיקות. להריץ קודם: npm run e2e:install'); return 2 }
    fail.push(...b.fail)
  }
  if (fail.length) { log(`\nנכשל (${fail.length}):`); for (const f of fail) log(`- ${f}`); return 1 }
  log('\nהכול עבר.')
  return 0
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then((code) => process.exit(code), (e) => { console.error(e); process.exit(1) })
}
