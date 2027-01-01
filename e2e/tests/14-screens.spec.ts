import type { Page } from '@playwright/test'
import { test, expect } from '../fixtures'
import { activate, createCampaign, PARTICIPANT, skipTour, toSignup } from '../flows'
import { ariaAudit } from '../ux'

/**
 * סיום 4, חלק ג: שלושת הממצאים שנשארו מבקשה 30, כל אחד עם בדיקה שנכשלת בלי התיקון.
 * 1. אשף ההרשמה (#/start): main אחד ו-h1 אחד כבר מהרגע הראשון, גם בזמן שבודקים התחברות, והודעת שגיאה מסומנת ומוקראת.
 * 2. הדשבורד, משתתפים: "דיווחים" ו"פעילות אחרונה" לא נוגעים זה בזה, גם ב-320.
 * 3. דף הקמפיין: הודעה חיה ("X דיווח/ה עכשיו") לא מסתירה אלמנט עם פוקוס מקלדת, וקורא המסך עדיין שומע אותה.
 * רץ בטלפון (390), במחשב (1440) וב-320. לא ב-768 (שם רצה רק בדיקת גלישה במסלולים המלאים).
 */
test.beforeEach(({}, info) => { test.skip(info.project.name === 'w768', '768 נבדק בסריקת המקלדת (12)') })

/** צילום לדוח (רק כש-E2E_SHOTS_DIR מוגדר, בזרימת הצילומים של המשימה; לא ב-CI הרגיל). */
async function shot(page: Page, name: string, full = false) {
  const dir = process.env.E2E_SHOTS_DIR
  if (!dir) return
  await page.screenshot({ path: `${dir}/${test.info().project.name}-${name}.jpg`, type: 'jpeg', quality: 55, fullPage: full })
}

/** קורא מסך מדומה על כל הדף: אין ממצא של main או h1. */
async function landmarks(page: Page, where: string) {
  const { findings } = await ariaAudit(page, where)
  return findings.filter((f) => f.rule === 'no-main' || f.rule === 'h1-count').map((f) => f.detail)
}

test('אשף ההרשמה: main ו-h1 מהרגע הראשון', async ({ page }) => {
  // מיד עם הטעינה, עוד לפני שבדיקת ההתחברות נגמרה: בלי התיקון זה היה div ריק בלי main ובלי כותרת
  await page.goto('/#/start', { waitUntil: 'commit' })
  await page.locator('main').first().waitFor({ state: 'attached' })
  expect(await landmarks(page, 'אשף: מיד אחרי הטעינה')).toEqual([])
  await expect(page.getByRole('heading', { level: 1, name: 'למי הקמפיין?' })).toBeVisible()
  await shot(page, 'wizard')
  expect(await landmarks(page, 'אשף: השאלה הראשונה')).toEqual([])
  await expect(page.getByRole('main')).toHaveCount(1)
})

test('אשף ההרשמה: אימייל לא תקין וסיסמה קצרה מקבלים הודעה מוקראת ליד השדה', async ({ page }) => {
  await toSignup(page)
  const email = page.getByRole('textbox', { name: 'אימייל' })
  await email.fill('לא-אימייל')
  await page.getByRole('textbox', { name: 'סיסמה' }).fill('x')
  await page.getByRole('button', { name: 'המשך', exact: true }).click()
  await page.waitForTimeout(300)
  await shot(page, 'wizard-error')
  const alerts = page.getByRole('alert')
  await expect(alerts.filter({ hasText: 'כתובת האימייל לא תקינה' })).toBeVisible()
  await expect(alerts.filter({ hasText: 'הסיסמה צריכה להיות באורך 6 תווים לפחות' })).toBeVisible()
  await expect(email).toHaveAttribute('aria-invalid', 'true')
  await expect(email).toBeFocused()
  // השדה מתאר את השגיאה שלו, כך שקורא מסך מקריא אותה כשחוזרים אליו
  await expect(email).toHaveAccessibleDescription(/כתובת האימייל לא תקינה/)
  // תיקון: ההודעה נעלמת, וההרשמה פותחת את הקמפיין
  await email.fill('e2e@example.com')
  await expect(alerts.filter({ hasText: 'כתובת האימייל לא תקינה' })).toHaveCount(0)
  await page.getByRole('textbox', { name: 'סיסמה' }).fill('e2e-password-ok')
  await page.getByRole('button', { name: 'המשך', exact: true }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'הקמפיין שלכם מוכן!' })).toBeVisible()
  expect(await landmarks(page, 'אשף: מוכן')).toEqual([])
})

test('דשבורד, משתתפים: מספר הדיווחים והפעילות האחרונה לא נוגעים זה בזה', async ({ page, health }) => {
  test.setTimeout(180_000)
  const { dashboard, campaign } = await createCampaign(page, health)
  await activate(page, dashboard)
  // משתתף אחד מדווח, כדי שתהיה שורה עם דיווחים ופעילות אחרונה
  await page.goto(campaign)
  await page.getByRole('button', { name: /^עשיתי! דיווח על / }).first().click()
  const who = page.getByRole('dialog', { name: 'מי משתתף?' })
  await who.getByRole('textbox', { name: /שם שיוצג בקמפיין|השם שלך/ }).fill(PARTICIPANT)
  await who.getByRole('button', { name: 'יצירת פרופיל' }).click()
  const ready = page.getByRole('dialog', { name: 'הפרופיל מוכן' })
  await ready.getByRole('button', { name: 'המשך' }).click()
  await expect(ready).toBeHidden()

  await page.goto(dashboard.replace(/\/?$/, '/people'))
  await skipTour(page)
  const row = page.locator('.pp__table tbody tr').filter({ hasText: PARTICIPANT })
  await expect(row).toBeVisible()
  await row.scrollIntoViewIfNeeded()
  await shot(page, 'dashboard-people')
  const reps = await row.locator('.pp__reps').boundingBox()
  const last = await row.locator('.pp__last').boundingBox()
  expect(reps && last, 'שתי התיבות מוצגות').toBeTruthy()
  // אין חפיפה: או שהן באותה שורה וזו לצד זו, או שאחת מתחת לשנייה
  const apart = reps!.x + reps!.width <= last!.x + 0.5 || last!.x + last!.width <= reps!.x + 0.5 || reps!.y + reps!.height <= last!.y + 0.5 || last!.y + last!.height <= reps!.y + 0.5
  expect(apart, `דיווחים [${Math.round(reps!.x)}..${Math.round(reps!.x + reps!.width)}] ופעילות [${Math.round(last!.x)}..${Math.round(last!.x + last!.width)}]`).toBe(true)
  // והטקסט לא נחתך: התוכן נכנס בתיבה שלו
  for (const cell of [row.locator('.pp__reps'), row.locator('.pp__last')]) {
    expect(await cell.evaluate((e) => e.scrollWidth <= e.clientWidth + 1)).toBe(true)
  }
})

test('דף הקמפיין: הודעה חיה לא מסתירה פוקוס מקלדת, ולא קוטעת קורא מסך', async ({ page }) => {
  test.setTimeout(90_000)
  await page.goto('/#/c/demo')
  await expect(page.getByRole('heading', { level: 1, name: 'סיירת עם כלביא' })).toBeVisible()
  // ההודעה הראשונה מגיעה אחרי 2.5 עד 5 שניות
  const pops = page.locator('.pops')
  await expect(pops).toBeVisible({ timeout: 20_000 })
  await page.waitForTimeout(700)
  await shot(page, 'campaign-pop-visible')
  // קבוצה עם שם שאפשר להגיע אליה, אבל לא אזור חי: אחרת קורא המסך נקטע בכל מעשה של מישהו אחר
  const live = page.locator('.pops[role="group"][aria-label]:not([aria-live])')
  await expect(live).toHaveCount(1)
  // בלי פוקוס מקלדת ההודעה נראית
  expect(await pops.evaluate((e) => getComputedStyle(e).opacity)).toBe('1')
  // פוקוס מקלדת על כל אלמנט בדף: ההודעה יוצאת מהעין ולא תופסת שטח במסך
  // קישור הדילוג, כפתור הסגירה של ההודעה עצמה (שם היא נשארת גלויה), ואז הדף
  await page.keyboard.press('Tab')
  await page.keyboard.press('Tab')
  await expect(page.locator('.pop__x').first()).toBeFocused()
  await page.keyboard.press('Tab')
  await shot(page, 'campaign-pop-keyboard')
  const hidden = await pops.evaluate((e) => {
    const cs = getComputedStyle(e)
    const r = e.getBoundingClientRect()
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
    return { opacity: cs.opacity, clip: cs.clipPath, hit: !!hit && e.contains(hit), visibility: cs.visibility, display: cs.display }
  })
  expect(hidden.opacity).toBe('0')
  expect(hidden.hit, 'לחיצה במקום ההודעה לא פוגעת בה').toBe(false)
  // עדיין בעץ הנגישות: לא display:none ולא visibility:hidden, והקבוצה במקומה
  expect(hidden.visibility).toBe('visible')
  expect(hidden.display).not.toBe('none')
  await expect(live).toHaveCount(1)
  // בלחיצת עכבר מחוץ לשדה, הפוקוס לא נראה והחזרה לתצוגה מיידית
  await page.mouse.click(5, 5)
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  if (await pops.count()) expect(await pops.evaluate((e) => getComputedStyle(e).opacity)).toBe('1')
})

test('דף הקמפיין: בטלפון ההודעה החיה קופצת מהצד, באמצע הגובה, כמו במחשב', async ({ page }) => {
  test.setTimeout(60_000)
  await page.goto('/#/c/demo')
  // כל עוד הכפתור הראשי על המסך, אין כפתור שני מתחתיו. הוא מגיע כשהראשון יוצא מהמסך.
  const bar = page.locator('.cp__dock')
  await expect(page.locator('.cp__ctas .cp__go')).toBeInViewport()
  await expect(bar).toBeHidden()
  await page.evaluate(() => window.scrollTo(0, 1200))
  await expect(bar).toBeVisible()
  const pop = page.locator('.pop__in')
  await expect(pop).toBeVisible({ timeout: 20_000 })
  await page.waitForTimeout(800)
  const p = (await pop.boundingBox())!, dock = (await bar.boundingBox())!, view = page.viewportSize()!
  await expect(page.locator('.pops[role="group"]:not([aria-live])')).toHaveCount(1)
  if (view.width > 640) return // במחשב היא נשארת בצד
  expect(p.y + p.height, 'לא מכסה את כפתור הדיווח').toBeLessThanOrEqual(dock.y)
  expect(p.y, 'באמצע הגובה').toBeGreaterThan(view.height * 0.3)
  expect(p.y).toBeLessThan(view.height * 0.65)
  expect(p.width, 'לא תופסת את כל הרוחב').toBeLessThanOrEqual(view.width * 0.7)
  expect(p.height, 'כרטיס קטן').toBeLessThanOrEqual(90)
  const x = (await page.locator('.pop__x').boundingBox())!
  expect(Math.min(x.width, x.height), 'כפתור הסגירה נוח למגע').toBeGreaterThanOrEqual(24)
})
