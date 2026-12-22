import type { Page } from '@playwright/test'
import { test, expect } from '../fixtures'
import { createCampaign, PARTICIPANT, skipTour } from '../flows'
import { LIVE, mockLive, newState, signedIn, STAFF } from '../mock/live'
import { ariaAudit } from '../ux'
import { scanA11y } from '../a11y'

/**
 * סיום 4, חלק ד: סריקה מלאה של כל המסכים והזרימות, בטלפון (390) ובמחשב (1440), על גרסת ההדגמה (ומסך הצוות מול השרת המדומה).
 * בכל עצירה: אין קריסה ("משהו השתבש"), אין גלילה לצדדים, ו-axe, main/h1 ושמות נגישים לדוח.
 * כשל: שגיאה בקונסול (fixtures), קריסה, או גלילה לצדדים. כל השאר נרשם לדוח (שורות SWEEP בלוג ו-test-results/sweep/),
 * וממנו נכתב docs/reports/finish-4-sweep.md.
 * הזרימות: משתתף (הצטרפות, דיווח, גלגל, תיבת הפתעה, "תפוס" כשהוא מוצג), מנהל (אשף, כל לשוניות הדשבורד, חידון התנסות
 * מהלובי ועד הפודיום, הגרלה), צוות, מורה, מפעיל, ומסכי ההקרנה.
 */
test.beforeEach(({}, info) => { test.skip(!['phone', 'desktop'].includes(info.project.name), 'טלפון ומחשב בלבד') })

type Row = { where: string; rule: string; detail: string }

async function look(page: Page, rows: Row[], where: string, opts: { a11y?: boolean } = {}) {
  await page.waitForFunction(() => !document.querySelector('.ui-skel, .route-wait, [aria-busy="true"]'), null, { timeout: 8000, polling: 100 }).catch(() => {})
  await page.waitForTimeout(250)
  const crash = await page.getByText(/משהו השתבש|לא הצלחנו לטעון את המסך/).first().isVisible().catch(() => false)
  expect.soft(crash, `קריסה במסך: ${where}`).toBe(false)
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect.soft(wide, `גלילה לצדדים ב${where}`).toBeLessThanOrEqual(1)
  const { findings } = await ariaAudit(page, where)
  for (const f of findings) rows.push({ where, rule: f.rule, detail: f.detail })
  if (opts.a11y !== false) {
    const r = await scanA11y(page, where, { enforce: false }).catch(() => null) as unknown as { violations?: { rule: string; impact: string; nodes?: { target: string; html: string }[] }[] } | null
    for (const v of r?.violations ?? []) if (v.impact === 'serious' || v.impact === 'critical') for (const n of v.nodes ?? []) rows.push({ where, rule: `axe:${v.rule}`, detail: `${v.impact}: ${n.target} ${n.html.replace(/\s+/g, ' ').slice(0, 120)}` })
  }
}

function dump(rows: Row[], name: string) {
  const p = test.info().project.name
  const uniq = [...new Map(rows.map((r) => [r.where + r.rule + r.detail, r])).values()]
  console.log(`SWEEP-BEGIN ${p} ${name} (${uniq.length})\n` + uniq.map((r) => `SWEEP|${p}|${r.where}|${r.rule}|${r.detail}`).join('\n') + `\nSWEEP-END`)
}

test('משתתף: דף הקמפיין, הצטרפות, דיווח, גלגל, תיבת הפתעה ו"תפוס"', async ({ page }) => {
  test.setTimeout(240_000)
  page.on('dialog', (d) => void d.accept())
  const rows: Row[] = []
  await page.goto('/#/c/demo')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await look(page, rows, 'משתתף: דף הקמפיין')
  // הצטרפות ודיווח
  await page.getByRole('button', { name: /^עשיתי! דיווח על / }).first().click()
  const who = page.getByRole('dialog', { name: 'מי משתתף?' })
  await who.getByRole('textbox', { name: 'שם שיוצג בקמפיין' }).fill(PARTICIPANT)
  const grp = who.getByRole('group').getByRole('button').first()
  if (await grp.isVisible().catch(() => false)) await grp.click()
  await who.getByRole('button', { name: 'יצירת פרופיל' }).click()
  const ready = page.getByRole('dialog', { name: 'הפרופיל מוכן' })
  await ready.getByRole('button', { name: 'המשך' }).click()
  await expect(ready).toBeHidden()
  await page.waitForTimeout(800)
  for (const d of await page.getByRole('dialog').all()) if (await d.isVisible()) await look(page, rows, `משתתף: חלון אחרי הצטרפות (${(await d.getAttribute('aria-label')) ?? ''})`)
  await page.keyboard.press('Escape')
  await look(page, rows, 'משתתף: דף הקמפיין אחרי הצטרפות')
  // גלגל יומי: בהדגמה הכרטיס מוצג כשהמנהל מדליק אותו, או בתצוגה מקדימה (?peek=wheel)
  await page.goto('/#/c/demo?peek=wheel')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const wheel = page.getByRole('button', { name: 'סיבוב אחד להיום' })
  if (await wheel.isVisible({ timeout: 8000 }).catch(() => false)) {
    await wheel.scrollIntoViewIfNeeded(); await wheel.click()
    const res = page.locator('.wh__res')
    await res.first().waitFor({ timeout: 10_000 }).catch(() => {})
    if (process.env.E2E_SHOTS_DIR) await page.screenshot({ path: `${process.env.E2E_SHOTS_DIR}/${test.info().project.name}-wheel.jpg`, type: 'jpeg', quality: 55 })
    if (await res.first().isVisible().catch(() => false)) await look(page, rows, 'משתתף: הגלגל היומי אחרי סיבוב')
    else rows.push({ where: 'משתתף: הגלגל היומי', rule: 'flow', detail: 'אחרי לחיצה על "סיבוב אחד להיום" לא הופיעה תוצאה' })
  } else rows.push({ where: 'משתתף: הגלגל היומי', rule: 'not-shown', detail: 'אין כפתור "סיבוב אחד להיום" גם בתצוגה המקדימה' })
  await page.emulateMedia({ reducedMotion: null })
  // "תפוס" (R71): מוצג רק כשהשרת אומר שיש חלון פתוח
  const cat = page.locator('.ct, .catch, [class*="catch"]').first()
  rows.push({ where: 'משתתף: תפוס', rule: (await cat.isVisible().catch(() => false)) ? 'shown' : 'not-shown', detail: 'מוצג רק בחלון שהמנהל קבע' })
  // תיבת הפתעה לדוגמה (מסך הבית)
  await page.goto('/')
  const box = page.getByRole('button', { name: /פתחו תיבת הפתעה לדוגמה/ }).first()
  await box.waitFor({ timeout: 15_000 }).catch(() => {})
  if (await box.isVisible().catch(() => false)) {
    await box.click()
    await page.waitForTimeout(1200)
    await look(page, rows, 'משתתף: תיבת הפתעה (פתיחה)', { a11y: false })
    const open = page.getByRole('button', { name: /לפתוח את הקופסה|לחצו לפתיחת ההפתעה/ }).first()
    if (await open.isVisible().catch(() => false)) await open.click()
    await page.waitForTimeout(2500)
    const skip = page.getByRole('button', { name: 'דלג' })
    for (let i = 0; i < 8 && await skip.isVisible().catch(() => false); i++) { await skip.click(); await page.waitForTimeout(500) }
    if (process.env.E2E_SHOTS_DIR) await page.screenshot({ path: `${process.env.E2E_SHOTS_DIR}/${test.info().project.name}-box.jpg`, type: 'jpeg', quality: 55 })
    const done = page.getByRole('button', { name: 'יופי, תודה!' })
    if (await done.isVisible({ timeout: 8000 }).catch(() => false)) { await look(page, rows, 'משתתף: תיבת הפתעה (סיכום)'); await done.click() }
    else rows.push({ where: 'משתתף: תיבת הפתעה', rule: 'flow', detail: 'לא הגענו לסיכום ("יופי, תודה!")' })
  } else rows.push({ where: 'משתתף: תיבת הפתעה', rule: 'not-shown', detail: 'אין כפתור תיבה לדוגמה במסך הבית' })
  // מסך גדול ודף קבוצה
  await page.goto('/#/c/demo/tv')
  await look(page, rows, 'מסך גדול של הקמפיין', { a11y: false })
  dump(rows, 'participant')
})

test('מנהל: אשף, כל לשוניות הדשבורד, חידון התנסות עד הפודיום', async ({ page, health }) => {
  test.setTimeout(300_000)
  page.on('dialog', (d) => void d.accept())
  const rows: Row[] = []
  await createCampaign(page, health)
  for (const tab of ['', '/tasks', '/people', '/insights', '/features', '/studio', '/settings', '/quiz']) {
    await page.goto(`/#/dashboard/demo${tab}`)
    await skipTour(page)
    await look(page, rows, `מנהל: דשבורד${tab || '/סקירה'}`)
  }
  // חידון חי בהתנסות: משתתפים מדומים, בלי נקודות לקמפיין
  await page.goto('/#/dashboard/demo/quiz')
  await skipTour(page)
  await page.getByRole('button', { name: 'חידון חדש' }).click()
  await look(page, rows, 'חידון: העורך')
  await page.getByRole('button', { name: 'שמירה וחזרה לחידונים' }).click()
  const more = page.getByRole('button', { name: /עוד פעולות:/ }).first()
  if (await more.isVisible().catch(() => false)) {
    await more.click()
    await page.getByRole('menuitem', { name: 'משחק ניסיון' }).click()
    await page.waitForURL(/#\/host\//, { timeout: 15_000 }).catch(() => {})
    await look(page, rows, 'חידון: חדר הבקרה (לובי)')
    const code = (await page.locator('body').innerText()).match(/\b[1-9]\d{5}\b/)?.[0]
    const go = page.locator('.qh__go').first()
    for (let i = 0; i < 14; i++) {
      await page.waitForTimeout(1200)
      if (!(await go.isVisible().catch(() => false)) || await go.isDisabled().catch(() => true)) { await page.waitForTimeout(1500); if (await go.isDisabled().catch(() => true)) continue }
      const label = (await go.innerText().catch(() => '')).trim()
      await go.click()
      if (i === 2 || i === 6) await look(page, rows, `חידון: חדר הבקרה (${label.slice(0, 20)})`, { a11y: false })
      if (/סיום|לסיים/.test(label)) break
    }
    await look(page, rows, 'חידון: חדר הבקרה (סוף)')
    if (code) {
      await page.goto(`/#/qtv/${code}`)
      await look(page, rows, 'חידון: מסך ההקרנה', { a11y: false })
      await page.goto(`/#/q/${code}`)
      await look(page, rows, 'חידון: מסך השחקן')
    } else rows.push({ where: 'חידון', rule: 'flow', detail: 'לא נמצא קוד חדר בחדר הבקרה' })
  } else rows.push({ where: 'חידון', rule: 'flow', detail: 'אין חידון עם תפריט פעולות בלשונית החידונים' })
  await page.goto('/#/q')
  await look(page, rows, 'חידון: הצטרפות עם קוד')
  const codeBox = page.getByRole('textbox').first()
  if (await codeBox.isVisible().catch(() => false)) { await codeBox.fill('000001'); await codeBox.press('Enter'); await page.waitForTimeout(800); await look(page, rows, 'חידון: קוד שלא קיים') }
  // עוד מסכי ניהול
  for (const [w, u] of [['הקמפיינים שלי', '/#/campaigns'], ['כתיבת קמפיין במילים', '/#/new'], ['רכישות', '/#/purchases'], ['מבצע עירוני', '/#/city']] as const) {
    await page.goto(u)
    await look(page, rows, `מנהל: ${w}`)
  }
  dump(rows, 'manager')
})

test('צוות, מורה, מפעיל ודפי שיווק', async ({ page, context }) => {
  test.setTimeout(300_000)
  page.on('dialog', (d) => void d.accept())
  const rows: Row[] = []
  await page.goto('/#/teach/demo')
  await look(page, rows, 'מורה: מסך המורה')
  await page.goto('/#/control')
  await look(page, rows, 'מפעיל: בית')
  const areas = page.getByRole('tablist', { name: 'אזורי הניהול' })
  for (const a of (await areas.getByRole('tab').allInnerTexts()).map((x) => x.trim()).slice(1)) {
    await areas.getByRole('tab', { name: a, exact: true }).click()
    await look(page, rows, `מפעיל: ${a}`, { a11y: false })
  }
  for (const [w, u] of [['מסך הבית', '/'], ['מחירים', '/#/pricing'], ['בתי ספר', '/#/schools'], ['סניפים', '/#/branches'], ['עזרה', '/#/help'],
    ['התחברות', '/#/login'], ['תנאי שימוש', '/#/terms'], ['פרטיות', '/#/privacy'], ['נגישות', '/#/accessibility'], ['קישור שלא קיים', '/#/nothing-here']] as const) {
    await page.goto(u)
    await look(page, rows, `ציבורי: ${w}`)
  }
  // מדריך (צוות) מול השרת המדומה
  await signedIn(context)
  await mockLive(page, newState())
  await page.goto(`${LIVE}/#/staff/${STAFF.campaignId}`)
  await expect(page.getByRole('heading', { level: 1, name: STAFF.campaign })).toBeVisible()
  await look(page, rows, 'צוות: מסך המדריך')
  dump(rows, 'staff-operator-public')
})
