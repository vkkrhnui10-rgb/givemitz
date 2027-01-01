import type { Locator, Page } from '@playwright/test'
import { test, expect } from '../fixtures'
import { activate, createCampaign, joinAndReport, PARTICIPANT, skipTour } from '../flows'
import { LIVE, mockLive, newState, signedIn, STAFF, STUDENTS } from '../mock/live'
import { dialogKeys } from '../ux'
import { audit, countFrames, emit, type Row } from '../a11y-deep'

/**
 * משימה 5, חלק 3: נגישות עמוקה בכל מסך (e2e/a11y-deep.ts): מבנה לקורא מסך, מקלדת, זום 200% ו-400%, ריווח טקסט,
 * תנועה מופחתת ו-axe. בטלפון (390) ובמחשב (1440). הדוח: docs/A11Y_REPORT_HE.md.
 */
test.beforeEach(async ({ page }, info) => {
  test.skip(!['phone', 'desktop'].includes(info.project.name), 'טלפון ומחשב בלבד')
  await countFrames(page)
  page.on('dialog', (d) => void d.accept())
})

const dlg = async (rows: Row[], page: Page, where: string, opener: Locator, dialog: Locator, opts: { escape?: boolean } = {}) => {
  if (!(await opener.isVisible().catch(() => false))) { rows.push({ where, check: 'not-reached', sev: 'info', detail: 'הכפתור שפותח את החלון לא מוצג' }); return }
  const f = await dialogKeys(page, where, opener, dialog, opts).catch((e) => [{ severity: 'serious' as const, rule: 'dialog-flow', where, detail: String(e).split('\n')[0].slice(0, 160) }])
  for (const x of f) rows.push({ where, check: x.rule, sev: x.severity === 'serious' ? 'high' : 'low', detail: x.detail })
  if (await dialog.isVisible().catch(() => false)) await page.keyboard.press('Escape')
}

test('ציבורי: דף הבית, שיווק, משפטי, התחברות', async ({ page }) => {
  test.setTimeout(600_000)
  const rows: Row[] = []
  const pages: [string, string][] = [
    ['דף הבית', '/'], ['מחירים', '/#/pricing'], ['בתי ספר', '/#/schools'], ['קהל: סניפים', '/#/for/youth-branches'],
    ['קהל: בתי ספר', '/#/for/school-principals'], ['סניפים', '/#/branches'], ['עיריות', '/#/for/municipalities'], ['יום המעשים הטובים', '/#/for/good-deeds-day'], ['מרכז הדרכה', '/#/help'], ['התחברות', '/#/login'],
    ['תנאי שימוש', '/#/terms'], ['פרטיות', '/#/privacy'], ['הצהרת נגישות', '/#/accessibility'], ['דף שלא קיים', '/#/nothing-here'],
    ['חידון: הצטרפות בקוד', '/#/q'], ['תחילת האשף', '/#/start'],
  ]
  for (const [w, u] of pages) {
    await page.goto(u)
    rows.push(...await audit(page, `ציבורי: ${w}`, { aria: w === 'דף הבית' || w === 'התחברות' }))
  }
  emit(rows, 'public')
})

test('משתתף: דף הקמפיין, חלונות, אחרי הצטרפות, קבוצה ומסך גדול', async ({ page }) => {
  test.setTimeout(600_000)
  const rows: Row[] = []
  await page.goto('/#/c/demo')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  rows.push(...await audit(page, 'משתתף: דף הקמפיין', { aria: true }))
  await dlg(rows, page, 'משתתף: חלון ההצטרפות', page.getByRole('button', { name: 'אני נכנס/ת לתחרות' }), page.getByRole('dialog', { name: 'מי משתתף?' }))
  await dlg(rows, page, 'משתתף: חלון הכניסה', page.getByRole('banner').getByRole('button', { name: 'כניסה למשתתפים' }), page.getByRole('dialog').last())
  // הצטרפות ודיווח
  const doIt = page.getByRole('button', { name: /^עשיתי! דיווח על / }).first()
  await doIt.click()
  const who = page.getByRole('dialog', { name: 'מי משתתף?' })
  if (!(await who.isVisible({ timeout: 8000 }).catch(() => false))) {
    const seen = await page.evaluate(() => [...document.querySelectorAll('[role=dialog]')].map((d) => d.getAttribute('aria-label') ?? d.getAttribute('aria-labelledby') ?? '?').join(', '))
    console.log(`DIAG participant: אחרי "עשיתי!" אין "מי משתתף?". חלונות: ${seen || 'אין'}; כפתור: ${await doIt.getAttribute('aria-label')}`)
    await page.keyboard.press('Escape')
    await page.goto('/#/'); await page.goto('/#/c/demo')
    await page.getByRole('button', { name: /^עשיתי! דיווח על / }).first().click()
  }
  await expect(who).toBeVisible()
  rows.push(...await audit(page, 'משתתף: חלון יצירת פרופיל', { keys: false, motion: false }))
  if (!(await who.isVisible())) await doIt.click() // החלון נסגר בהגדלה (נרשם כממצא): פותחים שוב כדי להמשיך
  await who.getByRole('textbox', { name: 'שם שיוצג בקמפיין' }).fill(PARTICIPANT)
  const grp = who.getByRole('group').getByRole('button').first()
  if (await grp.isVisible().catch(() => false)) await grp.click()
  await who.getByRole('button', { name: 'יצירת פרופיל' }).click()
  const ready = page.getByRole('dialog', { name: 'הפרופיל מוכן' })
  await expect(ready).toBeVisible()
  rows.push(...await audit(page, 'משתתף: חלון קוד שחזור', { keys: false, motion: false }))
  if (!(await ready.isVisible())) rows.push({ where: 'משתתף: חלון קוד שחזור', check: 'flow', sev: 'info', detail: 'החלון נסגר בהגדלה, ההמשך מדולג' })
  else await ready.getByRole('button', { name: 'המשך' }).click()
  await expect(ready).toBeHidden()
  await page.waitForTimeout(800)
  // הודעה על דיווח: חלון או הודעה קופצת, ושתיהן מוקראות
  const live = await page.evaluate(() => [...document.querySelectorAll('[aria-live]:not([aria-live="off"]),[role=status],[role=alert],[role=log],[role=timer]')].map((e) => `${e.getAttribute('role') ?? 'live=' + e.getAttribute('aria-live')}:${(e.textContent ?? '').trim().slice(0, 40)}`))
  rows.push({ where: 'משתתף: אחרי דיווח', check: 'live-regions', sev: 'info', detail: live.join(' ; ').slice(0, 280) || 'אין אזורים חיים' })
  for (const d of await page.getByRole('dialog').all()) if (await d.isVisible()) { rows.push(...await audit(page, `משתתף: חלון אחרי דיווח (${(await d.getAttribute('aria-label')) ?? ''})`, { keys: false, motion: false })); await page.keyboard.press('Escape') }
  rows.push(...await audit(page, 'משתתף: האזור האישי בדף הקמפיין'))
  // דף קבוצה
  const g = await page.locator('a[href*="/g/"]').first().getAttribute('href').catch(() => null)
  if (g) { await page.goto('/' + g.replace(/^\//, '')); rows.push(...await audit(page, 'משתתף: דף קבוצה')) }
  else rows.push({ where: 'משתתף: דף קבוצה', check: 'not-reached', sev: 'info', detail: 'אין קישור לדף קבוצה בדף הקמפיין' })
  await page.goto('/#/c/demo/tv')
  rows.push(...await audit(page, 'מסך גדול של הקמפיין', { keys: false, aria: true }))
  emit(rows, 'participant')
})

test('מנהל: האשף, כל לשוניות הדשבורד, חלונות וחשבון', async ({ page, health }) => {
  test.setTimeout(900_000)
  const rows: Row[] = []
  await createCampaign(page, health)
  await page.goto('/#/dashboard/demo')
  // סיור ההיכרות: חלון, Escape סוגר
  const tour = page.getByRole('dialog', { name: 'סיור היכרות' })
  if (await tour.isVisible({ timeout: 5000 }).catch(() => false)) {
    const inside = await tour.evaluate((d) => d.contains(document.activeElement))
    if (!inside) rows.push({ where: 'מנהל: סיור היכרות', check: 'dialog-focus-start', sev: 'high', detail: 'הפוקוס לא בתוך הסיור' })
    await page.keyboard.press('Escape')
    if (await tour.isVisible().catch(() => false)) { rows.push({ where: 'מנהל: סיור היכרות', check: 'dialog-escape', sev: 'high', detail: 'Escape לא סוגר את הסיור' }); await skipTour(page) }
  }
  for (const tab of ['', '/tasks', '/people', '/insights', '/features', '/studio', '/settings', '/quiz']) {
    await page.goto(`/#/dashboard/demo${tab}`)
    await skipTour(page)
    rows.push(...await audit(page, `מנהל: דשבורד${tab || '/סקירה'}`, { aria: tab === '' }))
  }
  // תפריט הפרופיל: נפתח ב-Enter, Tab נכנס לקישורים, Escape סוגר ומחזיר את הפוקוס לדמות
  const pm = page.locator('summary[aria-label^="הפרופיל שלי"]').filter({ visible: true }).first()
  if (await pm.isVisible().catch(() => false)) {
    await pm.focus(); await page.keyboard.press('Enter')
    const menu = page.locator('.pm__menu').filter({ visible: true })
    const open = await menu.isVisible().catch(() => false)
    await page.keyboard.press('Tab')
    const inside = await menu.evaluate((m) => m.contains(document.activeElement)).catch(() => false)
    await page.keyboard.press('Escape')
    const closed = !(await menu.isVisible().catch(() => false))
    const back = await pm.evaluate((e) => e === document.activeElement)
    rows.push({ where: 'מנהל: תפריט הפרופיל', check: 'menu-keys', sev: open && inside && closed && back ? 'info' : 'high', detail: `נפתח ב-Enter: ${open}; Tab נכנס לקישורים: ${inside}; Escape סוגר: ${closed}; הפוקוס חוזר לדמות: ${back}` })
  }
  for (const [w, u] of [['הקמפיינים שלי', '/#/campaigns'], ['כתיבת קמפיין במילים', '/#/new'], ['החשבון שלי', '/#/account'], ['רכישות', '/#/purchases'], ['קמפיין עירוני', '/#/city']] as const) {
    await page.goto(u)
    rows.push(...await audit(page, `מנהל: ${w}`))
  }
  emit(rows, 'manager')
})

test('מנהל: צעדי האשף', async ({ page, health }) => {
  test.setTimeout(600_000)
  const rows: Row[] = []
  await page.goto('/#/start')
  const steps: [string, () => Promise<void>][] = [
    ['למי הקמפיין?', () => page.getByRole('button', { name: 'תנועת נוער' }).click()],
    ['מה רוצים לעודד?', () => page.getByRole('button', { name: /חסד ומעשים טובים/ }).click()],
    ['איך זה יתנהל?', () => page.getByRole('button', { name: /כולם יחד ליעד אחד/ }).click()],
    ['כמה זמן?', () => page.getByRole('button', { name: /יומיים/ }).click()],
    ['איך קוראים לו?', async () => { await page.getByRole('textbox', { name: 'שם הקמפיין' }).fill('קמפיין נגישות'); await page.getByRole('button', { name: 'פתיחת הקמפיין' }).click() }],
    ['נשאר רק להירשם', async () => { await page.getByRole('textbox', { name: 'אימייל' }).fill('e2e@example.com'); await page.getByRole('textbox', { name: 'סיסמה' }).fill(`e2e-${Date.now()}-x9`); await page.getByRole('button', { name: 'המשך', exact: true }).click() }],
  ]
  for (const [h, next] of steps) {
    await expect(page.getByRole('heading', { name: h })).toBeVisible()
    // אחרי מעבר צעד: הפוקוס צריך להיות על הכותרת או בתוך הצעד, לא על body
    const focus = await page.evaluate(() => { const a = document.activeElement; return !a || a === document.body ? '(body)' : `${a.tagName.toLowerCase()} "${(a.textContent ?? '').trim().slice(0, 30)}"` })
    rows.push({ where: `אשף: ${h}`, check: 'focus-after-step', sev: focus === '(body)' ? 'low' : 'info', detail: `אחרי מעבר לצעד הפוקוס על ${focus}` })
    rows.push(...await audit(page, `אשף: ${h}`, { motion: false }))
    await next()
  }
  await expect(page.getByRole('heading', { name: 'הקמפיין שלכם מוכן!' })).toBeVisible()
  rows.push(...await audit(page, 'אשף: הקמפיין מוכן', { motion: false }))
  void health
  emit(rows, 'wizard')
})

test('סוף קמפיין: דף התוצאות ותעודה', async ({ page, health }) => {
  test.setTimeout(600_000)
  const rows: Row[] = []
  const { dashboard, campaign } = await createCampaign(page, health)
  await activate(page, dashboard)
  await page.goto(campaign)
  const task = (await page.getByRole('button', { name: /^עשיתי! דיווח על / }).first().getAttribute('aria-label') ?? '').replace(/^עשיתי! דיווח על /, '')
  await joinAndReport(page, campaign, task)
  await page.goto(dashboard)
  await skipTour(page)
  const ok = page.getByRole('button', { name: new RegExp(`^אישור הדיווח של ${PARTICIPANT}`) }).first()
  if (await ok.isVisible({ timeout: 5000 }).catch(() => false)) await ok.click()
  await page.goto(dashboard.replace(/\/?$/, '/settings/publish'))
  await page.getByRole('button', { name: 'סיום', exact: true }).click()
  const box = page.getByRole('dialog')
  await box.getByRole('textbox').fill((await page.getByRole('heading', { level: 1 }).first().innerText()).trim())
  await box.getByRole('button', { name: 'כן, לסיים' }).click()
  await expect(box).toBeHidden()
  await page.goto('/#/')
  await page.goto(campaign)
  await expect(page.getByText(/הקמפיין הסתיים/).first()).toBeVisible()
  rows.push(...await audit(page, 'תוצאות: דף התוצאות', { aria: true }))
  const cert = page.getByRole('button', { name: 'התעודה שלי' }).first()
  await dlg(rows, page, 'תוצאות: חלון התעודה', cert, page.getByRole('dialog', { name: 'התעודה שלי' }))
  if (await cert.isVisible().catch(() => false)) {
    await cert.click()
    rows.push(...await audit(page, 'תוצאות: התעודה', { keys: false, motion: false, aria: true }))
    await page.keyboard.press('Escape')
  }
  await page.goto(dashboard)
  await skipTour(page)
  rows.push(...await audit(page, 'תוצאות: הדשבורד אחרי הסיום', { motion: false }))
  emit(rows, 'results')
})

test('חידון חי בהתנסות: מנחה, מסך ושחקן', async ({ page, health }) => {
  test.setTimeout(600_000)
  const rows: Row[] = []
  await createCampaign(page, health)
  await page.goto('/#/dashboard/demo/quiz')
  await skipTour(page)
  await page.getByRole('button', { name: 'חידון חדש' }).click()
  rows.push(...await audit(page, 'חידון: העורך', { motion: false }))
  await page.getByRole('button', { name: 'שמירה וחזרה לחידונים' }).click()
  const more = page.getByRole('button', { name: /עוד פעולות:/ }).first()
  await more.click()
  await page.getByRole('menuitem', { name: 'משחק ניסיון' }).click()
  await page.waitForURL(/#\/host\//, { timeout: 15_000 })
  rows.push(...await audit(page, 'חידון: חדר הבקרה (לובי)', { aria: true, reload: false }))
  const code = (await page.locator('body').innerText()).match(/\b[1-9]\d{5}\b/)?.[0]
  const hostUrl = page.url()
  const go = page.locator('.qh__go').first()
  let asked = false
  for (let i = 0; i < 14; i++) {
    await page.waitForTimeout(1200)
    if (!(await go.isVisible().catch(() => false)) || await go.isDisabled().catch(() => true)) continue
    const label = (await go.innerText().catch(() => '')).trim()
    await go.click()
    if (!asked && i >= 1) {
      asked = true
      await page.waitForTimeout(600)
      rows.push(...await audit(page, `חידון: חדר הבקרה בזמן שאלה (${label.replace(/\s+/g, " ").slice(0, 16)})`, { keys: true, zoom: true, motion: false, aria: true }))
      if (code) {
        const tv = await page.context().newPage()
        await tv.goto(`/#/qtv/${code}`)
        rows.push(...await audit(tv, 'חידון: מסך ההקרנה בזמן שאלה', { keys: false, aria: true, motion: false }))
        const ph = await page.context().newPage()
        await ph.goto(`/#/q/${code}`)
        rows.push(...await audit(ph, 'חידון: מסך השחקן', { aria: true, motion: false }))
        await tv.close(); await ph.close()
      }
    }
    if (/סיום|לסיים/.test(label)) break
  }
  await page.goto(hostUrl)
  rows.push(...await audit(page, 'חידון: חדר הבקרה (סוף)', { motion: false }))
  if (!code) rows.push({ where: 'חידון', check: 'not-reached', sev: 'info', detail: 'לא נמצא קוד חדר' })
  emit(rows, 'quiz')
})

test('מורה, מפעיל ומדריך', async ({ page, context }) => {
  test.setTimeout(600_000)
  const rows: Row[] = []
  await page.goto('/#/teach/demo')
  rows.push(...await audit(page, 'מורה: מסך המורה', { aria: true }))
  await page.goto('/#/control')
  rows.push(...await audit(page, 'מפעיל: בית'))
  await signedIn(context)
  await mockLive(page, newState())
  await page.goto(`${LIVE}/#/staff/${STAFF.campaignId}`)
  await expect(page.getByRole('heading', { level: 1, name: STAFF.campaign })).toBeVisible()
  rows.push(...await audit(page, 'מדריך: מסך הצוות', { aria: true, motion: false }))
  const tickets = page.getByRole('region', { name: 'כרטיסי הגרלה לקבוצה שלי' })
  await dlg(rows, page, 'מדריך: חלון מתן כרטיסים', tickets.getByRole('button', { name: `לתת כרטיסים ל${STUDENTS[1]}` }), page.getByRole('dialog', { name: `כרטיסים ל${STUDENTS[1]}` }))
  emit(rows, 'staff-teacher-control')
})

/** "דילוג לתוכן": Tab ראשון מגיע לקישור, Enter מעביר את הפוקוס לתוכן הראשי ולא משנה את הכתובת (קישור רגיל ל-#main פותח בנתב את דף הבית). */
test('דילוג לתוכן בכל מסגרת של האתר', async ({ page, health }) => {
  test.setTimeout(240_000)
  await createCampaign(page, health)
  const screens: [string, string][] = [
    ['מחירים', '/#/pricing'], ['הצהרת נגישות', '/#/accessibility'], ['קהל: סניפים', '/#/for/youth-branches'], ['סניפים', '/#/branches'],
    ['דף הבית', '/'], ['דשבורד', '/#/dashboard/demo/tasks'], ['הקמפיינים שלי', '/#/campaigns'], ['החשבון שלי', '/#/account'], ['מסך המורה', '/#/teach/demo'],
  ]
  const bad: string[] = []
  for (const [w, u] of screens) {
    await page.goto(u)
    await skipTour(page).catch(() => {})
    await page.waitForTimeout(400)
    await page.evaluate(() => { (document.activeElement as HTMLElement | null)?.blur(); window.scrollTo(0, 0) })
    // מתחילים מראש המסמך: פוקוס על body ואז Tab
    await page.evaluate(() => { document.body.setAttribute('tabindex', '-1'); document.body.focus(); document.body.removeAttribute('tabindex') })
    await page.keyboard.press('Tab')
    const first = await page.evaluate(() => (document.activeElement?.textContent ?? '').trim())
    if (first !== 'דילוג לתוכן') { bad.push(`${w}: העצירה הראשונה היא "${first.slice(0, 30)}"`); continue }
    const before = page.url()
    await page.keyboard.press('Enter')
    await page.waitForTimeout(300)
    const st = await page.evaluate(() => ({ inMain: !!document.activeElement?.closest('main'), tag: document.activeElement?.tagName }))
    if (page.url() !== before) bad.push(`${w}: הקישור שינה את הכתובת ל-${page.url().replace(/^https?:\/\/[^/]+/, '')}`)
    else if (!st.inMain) bad.push(`${w}: אחרי Enter הפוקוס על ${st.tag}, לא בתוכן הראשי`)
  }
  expect(bad).toEqual([])
})

/** מעבר בין צעדי האשף: הפוקוס עובר לכותרת הצעד החדש, וקורא מסך מקריא את השאלה. */
test('אשף: הפוקוס עובר לכותרת של כל צעד', async ({ page }) => {
  await page.goto('/#/start')
  for (const [h, pick] of [['למי הקמפיין?', 'תנועת נוער'], ['מה רוצים לעודד?', /חסד ומעשים טובים/], ['איך זה יתנהל?', /כולם יחד ליעד אחד/], ['כמה זמן?', /יומיים/]] as const) {
    if (h === 'למי הקמפיין?') await expect(page.getByRole('heading', { level: 1, name: h })).toBeVisible()
    else await expect(page.getByRole('heading', { level: 1, name: h })).toBeFocused()
    await page.getByRole('button', { name: pick }).first().press('Enter')
  }
  await expect(page.getByRole('heading', { level: 1, name: 'איך קוראים לו?' })).toBeFocused()
  await page.getByRole('textbox', { name: 'שם הקמפיין' }).fill('קמפיין נגישות')
  await page.getByRole('button', { name: 'פתיחת הקמפיין' }).press('Enter')
  await expect(page.getByRole('heading', { level: 1, name: 'נשאר רק להירשם' })).toBeFocused()
})

/** "עשיתי!" אחרי שחלון הכניסה נפתח ונסגר ב-Escape: חלון ההצטרפות נפתח (בסריקה במחשב הלחיצה הראשונה לא פתחה כלום). */
test('דף הקמפיין: "עשיתי!" עובד אחרי שחלון הכניסה נסגר ב-Escape', async ({ page }) => {
  await page.goto('/#/c/demo')
  const enter = page.getByRole('banner').getByRole('button', { name: 'כניסה למשתתפים' })
  await enter.focus(); await page.keyboard.press('Enter')
  await expect(page.getByRole('dialog').last()).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  const doIt = page.getByRole('button', { name: /^עשיתי! דיווח על / }).first()
  await doIt.click()
  const who = page.getByRole('dialog', { name: 'מי משתתף?' })
  const ok = await who.isVisible({ timeout: 8000 }).catch(() => false)
  console.log(`DIAG do-it-after-escape ${test.info().project.name}: ${ok ? 'נפתח' : 'לא נפתח'} (${await doIt.getAttribute('aria-label')})`)
  expect(ok).toBe(true)
})
