import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { test as base, expect, type Page } from '@playwright/test'
import { scanA11y } from '../a11y'
import { probeDeadControls, probeEnglish, probeOverflow } from '../probe'
import { CAMPAIGN, createCampaign, skipTour } from '../flows'

/**
 * צילום כל מסך ראשי בגרסת ההדגמה, בטלפון 390 ובמחשב 1440 (npm run e2e:shots).
 * לכל מסך נשמרים: צילום מלא של הדף (e2e/shots/<project>/<id>.jpg) ונתוני אבחון (e2e/shots/data/), שמהם נבנה e2e/shots/index.html.
 * הריצה לא נכשלת בגלל בעיה במסך: הבעיות נרשמות ומופיעות בדף ובדוח. היא נכשלת רק אם אי אפשר להגיע למסך בכלל.
 * כמו בבדיקות, כל בקשה לכתובת שאינה localhost נחסמת, כך שאין שום פנייה לשרת אמיתי.
 */
export const SHOTS_DIR = join(import.meta.dirname, '..', 'shots')

type Log = { errors: string[]; external: string[] }
const test = base.extend<{ log: Log }>({
  log: [async ({ page, context }, use) => {
    const l: Log = { errors: [], external: [] }
    await context.route((url) => !['localhost', '127.0.0.1'].includes(url.hostname) && url.protocol !== 'data:' && url.protocol !== 'blob:', (route) => {
      l.external.push(route.request().url())
      return route.abort('blockedbyclient')
    })
    page.on('console', (m) => { if (m.type() === 'error') l.errors.push(m.text().slice(0, 300)) })
    page.on('pageerror', (e) => l.errors.push(`uncaught: ${e.message.slice(0, 300)}`))
    await use(l)
  }, { auto: true }],
})

let order = 0
/** מצלם את המסך הנוכחי ושומר את נתוני האבחון שלו. */
async function shot(page: Page, log: Log, id: string, title: string, group: string) {
  const project = test.info().project.name
  await expect(page.locator('.route-wait')).toHaveCount(0)
  await page.evaluate(() => document.fonts.ready)
  // גוללים את כל הדף לאט, כמו משתמש, כדי שאלמנטים שמופיעים רק בגלילה (אנימציות כניסה) יוצגו גם בצילום המלא
  await page.evaluate(async () => {
    const se = document.scrollingElement ?? document.documentElement
    const pause = (ms: number) => new Promise((r) => setTimeout(r, ms))
    for (let y = 0, i = 0; y < se.scrollHeight && i < 120; y += Math.round(innerHeight * 0.6), i++) { window.scrollTo(0, y); await pause(120) }
    window.scrollTo(0, se.scrollHeight); await pause(400)
    window.scrollTo(0, 0)
  })
  await page.waitForTimeout(900)
  const [overflow, english, dead] = [await probeOverflow(page), await probeEnglish(page), await probeDeadControls(page)]
  const { violations } = await scanA11y(page, title, { enforce: false })
  mkdirSync(join(SHOTS_DIR, project), { recursive: true })
  mkdirSync(join(SHOTS_DIR, 'data'), { recursive: true })
  const file = `${project}/${id}.jpg`
  await page.screenshot({ path: join(SHOTS_DIR, file), fullPage: true, type: 'jpeg', quality: 82, animations: 'disabled', caret: 'hide' })
  const data = {
    id, title, group, project, file, url: page.url().replace(/^https?:\/\/[^/]+/, ''), order: order++,
    overflow, english, dead, errors: log.errors.splice(0), external: log.external.splice(0),
    a11y: violations.map((v) => ({ rule: v.rule, impact: v.impact, help: v.help, count: v.nodes.length, targets: v.nodes.slice(0, 6).map((n) => n.target), known: v.nodes.every((n) => n.known) })),
  }
  writeFileSync(join(SHOTS_DIR, 'data', `${project}__${id}.json`), JSON.stringify(data, null, 1))
}

/** הרשמה במצב הדגמה (נשמרת רק בדפדפן של הריצה), כדי שאפשר יהיה לפתוח דשבורד. */
async function demoSignup(page: Page) {
  await page.goto('/#/start')
  await page.getByRole('textbox', { name: 'אימייל' }).fill('shots@example.com')
  await page.getByRole('textbox', { name: 'סיסמה' }).fill(`shots-${randomUUID()}`)
  await page.getByRole('button', { name: 'המשך', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'למי הקמפיין?' })).toBeVisible()
}

test('דף הבית', async ({ page, log }) => {
  await page.goto('/#/')
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible()
  await shot(page, log, '01-home', 'דף הבית', 'דף הבית')
})

test('פתיחת קמפיין (תחילת האשף)', async ({ page, log }) => {
  await page.goto('/#/start')
  await expect(page.getByRole('heading', { name: 'פותחים קמפיין בכמה דקות' })).toBeVisible()
  await shot(page, log, '02-start', 'פתיחת קמפיין: הרשמה לאשף', 'אשף')
})

test('דף קמפיין לדוגמה', async ({ page, log }) => {
  await page.goto('/#/c/demo')
  await expect(page.getByRole('heading', { level: 1, name: 'סיירת עם כלביא' })).toBeVisible()
  await shot(page, log, '03-campaign', 'דף הקמפיין (#/c/demo)', 'דף קמפיין')
})

const DASH_TABS: [string, string][] = [
  ['overview', 'סקירה'], ['tasks', 'משימות ודיווחים'], ['people', 'משתתפים וקבוצות'], ['insights', 'נתונים ואוטומציות'],
  ['features', 'תוספות'], ['quiz', 'חידונים חיים'], ['studio', 'סטודיו'], ['settings', 'עיצוב והגדרות'],
]

test('דשבורד: כל הלשוניות', async ({ page, log }) => {
  // הרשמה ופתיחת קמפיין דרך האשף (בדפדפן של הריצה בלבד). מצלמים את הדשבורד של הקמפיין לדוגמה, שיש בו משתתפים ודיווחים.
  // אם החשבון החדש לא רואה את הקמפיין לדוגמה, מצלמים את הקמפיין שנפתח עכשיו.
  const created = await createCampaign(page, { errors: [], external: [] })
  log.errors.splice(0)
  let base = '/#/dashboard/demo'
  let name1 = 'סיירת עם כלביא'
  await page.goto(base)
  await skipTour(page)
  if (await page.getByText('הקמפיין לא נמצא').isVisible()) { base = created.dashboard; name1 = CAMPAIGN }
  for (const [i, [tab, name]] of DASH_TABS.entries()) {
    await page.goto(tab === 'overview' ? base : `${base}/${tab}`)
    await skipTour(page)
    await expect(page.getByRole('heading', { level: 1, name: name1 })).toBeVisible()
    await shot(page, log, `04-dashboard-${String(i + 1).padStart(2, '0')}-${tab}`, `דשבורד: ${name}`, 'דשבורד')
    // גם כל תת-לשונית (קבוצות, דיווחים, אוטומציות, צוות...), כדי שמסך שלא מצולם לא יישבר בלי שנראה
    const subs = page.locator('.ui-subtabs').first().getByRole('tab')
    for (let k = 1; k < await subs.count(); k++) {
      const label = (await subs.nth(k).innerText()).trim()
      await subs.nth(k).click()
      await page.waitForFunction(() => !document.querySelector('.ui-skel, [aria-busy="true"]'), null, { timeout: 8000 }).catch(() => {})
      await shot(page, log, `04-dashboard-${String(i + 1).padStart(2, '0')}-${tab}-sub${k}`, `דשבורד: ${name}, ${label}`, 'דשבורד')
    }
  }
})

test('מסך המורה', async ({ page, log }) => {
  await page.goto('/#/teach/demo')
  await expect(page.getByRole('heading', { level: 1, name: /מסך המורה/ })).toBeVisible()
  await shot(page, log, '05-teacher', 'מסך המורה (#/teach/demo)', 'מסך המורה')
})

test('מסך הצוות', async ({ page, log }) => {
  await demoSignup(page)
  await page.goto('/#/staff/demo')
  await expect(page.getByRole('heading', { level: 1 }).or(page.getByRole('heading', { level: 2 })).first()).toBeVisible()
  await shot(page, log, '06-staff', 'מסך הצוות (#/staff/demo)', 'מסך הצוות')
})

test('ממשק המפעיל: כל האזורים', async ({ page, log }) => {
  await page.goto('/#/control')
  await expect(page.getByRole('heading', { level: 1, name: 'ניהול GiveMitz' })).toBeVisible()
  await shot(page, log, '07-control-01', 'ממשק המפעיל: בית', 'ממשק המפעיל')
  const areas = page.getByRole('tablist', { name: 'אזורי הניהול' })
  const names = (await areas.getByRole('tab').allInnerTexts()).map((n) => n.trim())
  let n = 1
  for (const area of names.slice(1)) {
    const tab = areas.getByRole('tab', { name: area, exact: true })
    await tab.click()
    await expect(tab).toHaveAttribute('aria-selected', 'true')
    const subs = (await page.getByRole('tablist', { name: area }).getByRole('tab').allInnerTexts()).map((s) => s.trim())
    if (!subs.length) { n++; await shot(page, log, `07-control-${String(n).padStart(2, '0')}`, `ממשק המפעיל: ${area}`, 'ממשק המפעיל') }
    for (const sub of subs) {
      const st = page.getByRole('tablist', { name: area }).getByRole('tab', { name: sub, exact: true })
      await st.click()
      await expect(st).toHaveAttribute('aria-selected', 'true')
      n++
      await shot(page, log, `07-control-${String(n).padStart(2, '0')}`, `ממשק המפעיל: ${area} › ${sub}`, 'ממשק המפעיל')
    }
  }
})
