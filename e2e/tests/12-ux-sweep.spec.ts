import type { Page } from '@playwright/test'
import { test, expect } from '../fixtures'
import { CAMPAIGN, createCampaign, PARTICIPANT, skipTour, toSignup } from '../flows'
import { LIVE, mockLive, newState, signedIn, STAFF, STUDENTS, type Fault } from '../mock/live'
import { dialogKeys, errorAnnounced, loadingAnnounced, report, sweep, type UxFinding } from '../ux'

/**
 * סיום 3, חלק ג: כל מסך ראשי, בכל תפקיד, ב-390, 768 ו-1440, עם קורא מסך מדומה (תמונת ARIA) ומקלדת בלבד (e2e/ux.ts):
 * שמות נגישים, סדר טאבים, פוקוס נראה, מלכודות פוקוס בחלונות, הודעות שגיאה שמוקראות, ומצבי טעינה וריקים.
 * ממצא חמור (serious) מכשיל. כל הממצאים נשמרים ב-test-results/ux/.
 */
test.beforeEach(({}, info) => { test.skip(info.project.name === 'w320', 'ב-320 נבדקת רק גלישה לצדדים (במסלולים 07 עד 09)') })

test('משתתף: דף הקמפיין, חלונות ההצטרפות והכניסה, ושגיאת קוד שחזור', async ({ page }) => {
  test.setTimeout(120_000)
  await page.goto('/#/c/demo')
  await expect(page.getByRole('heading', { level: 1, name: 'סיירת עם כלביא' })).toBeVisible()
  await sweep(page, 'משתתף: דף הקמפיין')

  const join = page.getByRole('button', { name: 'אני נכנס/ת לתחרות' })
  report('משתתף: חלון ההצטרפות', await dialogKeys(page, 'משתתף: חלון ההצטרפות', join, page.getByRole('dialog', { name: 'מי משתתף?' })))

  const enter = page.getByRole('banner').getByRole('button', { name: 'כניסה למשתתפים' })
  const dlg = page.getByRole('dialog').last()
  report('משתתף: חלון הכניסה', await dialogKeys(page, 'משתתף: חלון הכניסה', enter, dlg))

  // קוד שחזור שגוי: ההודעה צריכה להיות מוקראת
  await enter.click()
  await expect(dlg).toBeVisible()
  await dlg.getByRole('button', { name: 'יש לי קוד שחזור' }).click()
  const code = dlg.getByRole('textbox', { name: 'קוד שחזור' })
  await code.fill('ZZZZZZ')
  await code.press('Enter')
  report('משתתף: שגיאת קוד שחזור', await errorAnnounced(page, 'משתתף: שגיאת קוד שחזור', 'לא מצאנו פרופיל עם הקוד הזה בקמפיין.'))
})

test('משתתף: אחרי הצטרפות, חלון הדיווח והקוד', async ({ page }) => {
  test.setTimeout(240_000)
  await page.goto('/#/c/demo')
  await page.getByRole('button', { name: 'אני נכנס/ת לתחרות' }).click()
  const who = page.getByRole('dialog', { name: 'מי משתתף?' })
  report('משתתף: יצירת פרופיל', (await sweepIn(page, who, 'משתתף: יצירת פרופיל')))
  await who.getByRole('textbox', { name: /שם שיוצג בקמפיין|השם שלך/ }).fill(PARTICIPANT)
  await who.getByRole('button', { name: 'אלונים' }).click()
  await who.getByRole('button', { name: 'יצירת פרופיל' }).click()
  const ready = page.getByRole('dialog', { name: 'הפרופיל מוכן' })
  await expect(ready).toBeVisible()
  report('משתתף: קוד שחזור', await sweepIn(page, ready, 'משתתף: קוד שחזור'))
  await ready.getByRole('button', { name: 'המשך' }).click()
  await expect(ready).toBeHidden()
  await page.getByRole('dialog', { name: 'על מה מדווחים?' }).getByRole('button', { name: /ביקור אצל קשיש/ }).click()
  // הדיווח נשלח מעצמו ונפתח חלון. מי שלחץ על טקסט בחלון (הפוקוס נופל לדף) ואז Tab חייב להישאר בחלון
  const sent = page.getByRole('dialog', { name: 'הדיווח נשלח' })
  await expect(sent).toBeVisible()
  for (const key of ['Tab', 'Shift+Tab']) {
    await page.waitForTimeout(100)
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
    await page.keyboard.press(key)
    expect(await sent.evaluate((d) => d.contains(document.activeElement)), key).toBe(true)
  }
  await page.keyboard.press('Escape')
  await expect(sent).toBeHidden()
  await sweep(page, 'משתתף: דף הקמפיין אחרי הצטרפות')
})

/** בתוך חלון פתוח: הפוקוס בפנים ונשאר בפנים, ושמות נגישים (בלי לסגור אותו). */
async function sweepIn(page: Page, dialog: ReturnType<Page['getByRole']>, where: string): Promise<UxFinding[]> {
  const f: UxFinding[] = []
  await page.waitForTimeout(350)
  const inside = () => dialog.evaluate((d) => d.contains(document.activeElement))
  if (!(await inside())) f.push({ severity: 'serious', rule: 'dialog-focus-start', where, detail: 'הפוקוס לא בתוך החלון' })
  for (let i = 0; i < 10; i++) { await page.keyboard.press(i < 6 ? 'Tab' : 'Shift+Tab'); if (!(await inside())) { f.push({ severity: 'serious', rule: 'dialog-focus-escape', where, detail: 'הפוקוס יצא מהחלון' }); break } }
  const { ariaAudit } = await import('../ux')
  f.push(...(await ariaAudit(page, where, dialog)).findings)
  return f
}

const DASH_TABS: [string, string][] = [
  ['overview', 'סקירה'], ['tasks', 'משימות ודיווחים'], ['people', 'משתתפים וקבוצות'], ['insights', 'נתונים ואוטומציות'],
  ['features', 'תוספות'], ['studio', 'סטודיו'], ['settings', 'עיצוב והגדרות'],
]

test('מנהל: האשף וכל לשוניות הדשבורד', async ({ page, health }) => {
  test.setTimeout(240_000)
  await toSignup(page)
  await sweep(page, 'מנהל: הרשמה לאשף')
  // שגיאה באשף: אימייל לא תקין
  await page.getByRole('textbox', { name: 'אימייל' }).fill('לא-אימייל')
  await page.getByRole('textbox', { name: 'סיסמה' }).fill('x')
  await page.getByRole('button', { name: 'המשך', exact: true }).click()
  const err = page.locator('[role="alert"], .ui-field__err, .ui-field__error, [aria-invalid="true"]').first()
  const errText = await page.getByText(/אימייל|סיסמה/).filter({ hasNot: page.getByRole('textbox') }).allInnerTexts()
  report('מנהל: שגיאה בהרשמה', await err.count() ? [] : [{ severity: 'moderate', rule: 'error-unclear', where: 'מנהל: שגיאה בהרשמה', detail: `לא נמצאה הודעת שגיאה מסומנת (${errText.join(' | ').slice(0, 120)})` }])

  // הטיוטה שמולאה נשמרת ונפתחת בשלב האחרון; כאן מתחילים מהתחלה
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear() })
  await page.goto('about:blank')
  const created = await createCampaign(page, health)
  let base = '/#/dashboard/demo', name1 = 'סיירת עם כלביא'
  await page.goto(base)
  await skipTour(page)
  if (await page.getByText('הקמפיין לא נמצא').isVisible()) { base = '/' + created.dashboard.replace(/^\//, ''); name1 = CAMPAIGN }
  for (const [tab, name] of DASH_TABS) {
    await page.goto(tab === 'overview' ? base : `${base}/${tab}`)
    await skipTour(page)
    await expect(page.getByRole('heading', { level: 1, name: name1 })).toBeVisible()
    await sweep(page, `מנהל: דשבורד, ${name}`)
  }
  // חלון בדשבורד: "סיום הקמפיין עכשיו" בהגדרות דורש להקליד את השם
  await page.goto(`${base}/settings`)
  await skipTour(page)
  const end = page.getByRole('button', { name: /סיום הקמפיין עכשיו/ })
  if (await end.isVisible()) report('מנהל: חלון סיום קמפיין', await dialogKeys(page, 'מנהל: חלון סיום קמפיין', end, page.getByRole('dialog').last()))
})

test('מדריך: מסך הצוות וחלון מתן כרטיסים', async ({ page, context }) => {
  test.setTimeout(120_000)
  await signedIn(context)
  await mockLive(page, newState())
  await page.goto(`${LIVE}/#/staff/${STAFF.campaignId}`)
  await expect(page.getByRole('heading', { level: 1, name: STAFF.campaign })).toBeVisible()
  await sweep(page, 'מדריך: מסך הצוות')
  const tickets = page.getByRole('region', { name: 'כרטיסי הגרלה לקבוצה שלי' })
  const opener = tickets.getByRole('button', { name: `לתת כרטיסים ל${STUDENTS[1]}` })
  report('מדריך: חלון מתן כרטיסים', await dialogKeys(page, 'מדריך: חלון מתן כרטיסים', opener, page.getByRole('dialog', { name: `כרטיסים ל${STUDENTS[1]}` })))
  // מצב ריק: אחרי אישור כל הדיווחים
  await page.getByRole('button', { name: `אישור הדיווח של ${STUDENTS[0]}` }).click()
  await expect(page.getByText('אין דיווחים שממתינים')).toBeVisible()
  await sweep(page, 'מדריך: מסך הצוות בלי דיווחים ממתינים')
})

test('מורה: מסך המורה', async ({ page }) => {
  await page.goto('/#/teach/demo')
  await expect(page.getByRole('heading', { level: 1, name: /מסך המורה/ })).toBeVisible()
  await sweep(page, 'מורה: מסך המורה')
})

test('מפעיל: כל אזורי הניהול', async ({ page }) => {
  test.setTimeout(240_000)
  await page.goto('/#/control')
  await expect(page.getByRole('heading', { level: 1, name: 'ניהול GiveMitz' })).toBeVisible()
  await sweep(page, 'מפעיל: בית')
  const areas = page.getByRole('tablist', { name: 'אזורי הניהול' })
  const names = (await areas.getByRole('tab').allInnerTexts()).map((n) => n.trim())
  for (const area of names.slice(1)) {
    const tab = areas.getByRole('tab', { name: area, exact: true })
    await tab.click()
    await expect(tab).toHaveAttribute('aria-selected', 'true')
    const subs = (await page.getByRole('tablist', { name: area }).getByRole('tab').allInnerTexts()).map((s) => s.trim())
    if (!subs.length) await sweep(page, `מפעיל: ${area}`)
    for (const sub of subs) {
      const st = page.getByRole('tablist', { name: area }).getByRole('tab', { name: sub, exact: true })
      await st.click()
      await expect(st).toHaveAttribute('aria-selected', 'true')
      await sweep(page, `מפעיל: ${area}, ${sub}`)
    }
  }
})

// מצבי טעינה ושגיאה מול השרת המדומה: הטעינה מסומנת לקורא מסך, והודעת התקלה מוקראת
const LIVE_SCREENS: { name: string; hash: string; owner: boolean }[] = [
  { name: 'דף הקמפיין', hash: `#/c/${STAFF.slug}`, owner: false },
  { name: 'דשבורד', hash: `#/dashboard/${STAFF.campaignId}`, owner: true },
  { name: 'מסך הצוות', hash: `#/staff/${STAFF.campaignId}`, owner: false },
  { name: 'מסך המורה', hash: `#/teach/${STAFF.campaignId}`, owner: false },
]
for (const sc of LIVE_SCREENS) {
  for (const fault of ['slow', 'server500'] as Fault[]) {
    test(`${sc.name}: ${fault === 'slow' ? 'טעינה' : 'תקלה'} מוקראת`, async ({ page, context }) => {
      test.setTimeout(90_000)
      await signedIn(context)
      const s = newState(); s.owner = sc.owner
      await mockLive(page, s)
      s.fault = fault
      await page.goto(`${LIVE}/${sc.hash}`)
      const where = `${sc.name}: ${fault === 'slow' ? 'טעינה' : 'תקלה'}`
      if (fault === 'slow') {
        await page.waitForTimeout(1500)
        const skel = page.locator('#root .ui-skel, #root [aria-busy="true"], .route-wait')
        await expect(skel.first()).toBeAttached()
        report(where, await loadingAnnounced(page, where, skel))
      } else {
        const retry = page.getByRole('button', { name: /לנסות שוב|נסו שוב/ }).first()
        await expect(retry).toBeVisible({ timeout: 40_000 })
        // מסך התקלה (StateScreen): הכותרת שלו היא ההודעה שצריכה להיות מוקראת
        const msg = (await page.locator('#root h1').first().innerText()).trim()
        report(where, await errorAnnounced(page, where, msg))
      }
    })
  }
}

// פוקוס שנחת מאחורי סרגל קבוע (כי התוכן זז אחרי הפוקוס, או שהדפדפן לא גלל) מוזז מעליו. focus({ preventScroll }) מדמה את המקרה בלי לחכות למזל.
test('פוקוס לא נשאר מאחורי הסרגל התחתון בדשבורד', async ({ page, health }, info) => {
  test.skip(info.project.name !== 'phone', 'הסרגל התחתון קיים רק בטלפון')
  await createCampaign(page, health)
  await page.goto('/#/dashboard/demo/features')
  await skipTour(page)
  const bar = page.locator('.dsh__bnav')
  await expect(bar).toBeVisible()
  await expect.poll(() => page.locator('main button').count()).toBeGreaterThan(8) // המסך עצמו כבר כאן, לא רק הסרגל
  const hidden = await page.evaluate(async () => {
    window.scrollTo(0, 0)
    await new Promise((r) => setTimeout(r, 300))
    const bar = document.querySelector('.dsh__bnav')!.getBoundingClientRect()
    const max = document.documentElement.scrollHeight - innerHeight
    // כפתור נראה שאפשר לגלול אותו עד לסרגל (לא מוסתר ולא קרוב מדי לסוף הדף)
    const el = [...document.querySelectorAll<HTMLElement>('main button')].find((b) => {
      const r = b.getBoundingClientRect()
      return r.width > 0 && r.top > bar.bottom && scrollY + r.top - bar.top - 6 <= max
    })!
    // הזזה כך שהכפתור יושב בדיוק מתחת לסרגל, ואז פוקוס בלי גלילה
    window.scrollBy(0, el.getBoundingClientRect().top - bar.top - 6)
    el.focus({ preventScroll: true })
    await new Promise((r) => setTimeout(r, 1300))
    const r = el.getBoundingClientRect(), b = document.querySelector('.dsh__bnav')!.getBoundingClientRect()
    return { label: el.getAttribute('aria-label'), under: r.bottom > b.top }
  })
  expect(hidden.under, `${hidden.label} נשאר מאחורי הסרגל התחתון`).toBe(false)
})
