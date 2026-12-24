import { mkdirSync } from 'node:fs'
import type { Locator, Page } from '@playwright/test'
import { test, expect, HOST, type Device } from '../fixtures'
import { activate, joinAndReport, skipTour, taskCard, wizard, NAME_FIELD } from '../flows'
import { closeDone } from '../flows-1a'
import { dumpTracked, freshDashboard, hostGo, joinQuiz, markStart, openQuizRoom, track } from '../flows-1b'

/**
 * צילומי מסך אמיתיים למדריכים שבמרכז ההדרכה (src/pages/misc/guides.ts): מנהל, מדריך, מורה, מנחה חידון ומשתתף.
 * כל צילום נלקח מהמערכת המקומית המלאה, באותו מסע שמשתמש אמיתי עובר. השמות כאן ניטרליים וברורים כדוגמה (נועה, שבט א),
 * ואין בהם שום לקוח אמיתי. רץ רק כשמבקשים GM_GUIDE_SHOTS=1 (לא בכל ריצה יומית), ורק בכרום במחשב: את הטלפונים כל
 * מסע פותח בעצמו. הצילומים נשמרים ב-shots-out/, ו-diag.mjs מדפיס אותם ליומן עם GM_PRINT_SHOTS=1.
 * אחרי הורדה: scripts/guide-shots.py ממיר ל-webp קטן אל src/assets/guides/ וכותב את src/pages/misc/guideShots.ts.
 */
const OUT = new URL('../shots-out/', import.meta.url).pathname
mkdirSync(OUT, { recursive: true })

test.beforeEach(async ({ browserName }, info) => {
  test.skip(process.env.GM_GUIDE_SHOTS !== '1', 'רק כשמבקשים צילומים למדריכים (GM_GUIDE_SHOTS=1)')
  test.skip(browserName !== 'chromium' || (info.project.use.viewport?.width ?? 0) < 1000, 'פעם אחת, בכרום במחשב')
  markStart()
})
test.afterEach(async ({ serverLog }, info) => { await dumpTracked(info.status !== info.expectedStatus, serverLog) })

/** צילום אחרי שהדף נרגע: בלי הודעות קופצות ובלי אנימציה באמצע. מחשב מצולם ב-1280 רוחב, כמו מסך נפוץ. */
async function shot(page: Page, name: string, opts: { full?: boolean; el?: Locator } = {}) {
  await page.locator('.ui-toasts .ui-toast').first().waitFor({ state: 'detached', timeout: 8_000 }).catch(() => {})
  await page.waitForTimeout(700)
  const path = `${OUT}${name}.png`
  if (opts.el) await opts.el.screenshot({ path, animations: 'disabled' })
  else await page.screenshot({ path, fullPage: opts.full ?? false, animations: 'disabled' })
  console.log(`[shot] ${name}`)
}
const narrow = (page: Page) => page.setViewportSize({ width: 1280, height: 800 })

/** הרשמה עם אימייל קבוע וקריא (הדשבורד מברך לפי החלק שלפני @), כדי שבצילום יופיע "שלום, dana" ולא מחרוזת אקראית. */
async function signUpAs(page: Page, user: string) {
  await page.goto('/#/start')
  await page.getByRole('textbox', { name: 'אימייל' }).fill(`${user}@example.com`)
  await page.getByLabel('סיסמה').fill(`pw-${crypto.randomUUID()}`)
  await page.getByRole('button', { name: 'המשך', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'למי הקמפיין?' })).toBeVisible()
  return { email: `${user}@example.com` }
}

/** הדף הציבורי נטען מקובץ שמתפרסם כמה שניות אחרי ההפעלה. מחכים לו כדי לצלם את הדף ולא את "הקישור לא תקין" (ראו 91-just-launched). */
async function published(page: Page, slug: string) {
  await expect.poll(async () => (await page.request.get(`https://${HOST}/storage/v1/object/public/givemitz-public-snapshots/snapshots-v2/${slug}.json`)).status(), { timeout: 30_000 }).toBe(200)
}

test('מדריכים: מנהל, משתתף ומדריך של קבוצה', async ({ page, device }) => {
  test.setTimeout(360_000)
  track('מנהל', page)
  await narrow(page)
  await signUpAs(page, 'dana')
  await shot(page, 'manager-1-wizard')
  const made = await wizard(page, { mode: /קבוצות מתחרות/, name: 'מבצע מעשים טובים' })
  await shot(page, 'manager-2-ready')
  await activate(page, made.dashboard)

  // משתתפת בטלפון: דף הקמפיין, יצירת פרופיל, קוד השחזור, הדיווח שמחכה לאישור
  const p1 = track('נועה', await device('phone'))
  await published(p1.page, made.slug)
  await p1.page.goto(made.campaign)
  await expect(taskCard(p1.page, 'שעת התנדבות')).toBeVisible()
  await shot(p1.page, 'participant-1-campaign')
  await p1.page.getByRole('button', { name: 'עשיתי! דיווח על שעת התנדבות' }).click()
  const who = p1.page.getByRole('dialog', { name: 'מי משתתף?' })
  await who.getByRole('textbox', { name: NAME_FIELD }).fill('נועה')
  await who.getByRole('button', { name: 'שבט א', exact: true }).click()
  await shot(p1.page, 'participant-2-profile')
  await who.getByRole('button', { name: 'יצירת פרופיל' }).click()
  const ready = p1.page.getByRole('dialog', { name: 'הפרופיל מוכן' })
  // the card as a participant first sees it: the long code is kept with one tap ("העתקת הקוד" / "לשלוח לעצמי"), shown only on request
  await expect(ready.getByRole('button', { name: 'להציג את הקוד' })).toBeVisible({ timeout: 30_000 })
  await shot(p1.page, 'participant-3-code')
  await ready.getByRole('button', { name: 'המשך' }).click()
  await closeDone(p1.page)
  await p1.page.reload()
  await expect(p1.page.getByRole('region', { name: 'נועה' })).toBeVisible({ timeout: 30_000 })
  await p1.page.getByRole('region', { name: 'נועה' }).scrollIntoViewIfNeeded()
  // תצפית: אחרי דיווח שמחכה לאישור, האם המשבצת "שלי" מראה ממתינה אחת? (נרשם ליומן, לא מכשיל)
  const pend = await expect.poll(async () => (await p1.page.getByRole('region', { name: 'נועה' }).innerText()).replace(/\s+/g, ' '), { timeout: 30_000 })
    .toMatch(/1 ממתינות לאישור/).then(() => 'מציגה 1 ממתינה', () => 'לא מציגה את הממתינה אחרי 30 שניות')
  console.log(`[note] participant-me-pending: ${pend}: ${(await p1.page.getByRole('region', { name: 'נועה' }).innerText()).replace(/\s+/g, ' ').slice(0, 120)}`)
  await shot(p1.page, 'participant-4-pending')

  const p2 = await device('phone')
  await joinAndReport(p2.page, made.campaign, 'שעת התנדבות', 'איתי', 'שבט ב')
  await closeDone(p2.page)

  // המנהל: הסקירה עם הדיווחים שמחכים, וחלון השיתוף
  await freshDashboard(page, made.dashboard)
  await expect(page.getByRole('button', { name: 'אישור הדיווח של נועה' }).first()).toBeVisible({ timeout: 30_000 })
  await shot(page, 'manager-3-dashboard')
  await page.getByRole('button', { name: /^שיתוף/ }).filter({ visible: true }).first().click()
  const share = page.getByRole('dialog', { name: 'שיתוף הקמפיין' })
  await expect(share).toBeVisible()
  await shot(page, 'manager-4-share')
  await page.keyboard.press('Escape')
  await expect(share).toBeHidden()

  // הזמנת מדריך לשבט א
  const guideEmail = 'yoni@example.com'
  await page.goto(`${made.dashboard}/settings/team`)
  await skipTour(page)
  await page.getByRole('textbox', { name: 'כתובת מייל' }).fill(guideEmail)
  await page.getByRole('group', { name: 'תפקיד' }).getByRole('button', { name: 'מדריך/ה של קבוצה' }).click()
  await page.getByRole('combobox', { name: 'הקבוצה של המדריך' }).selectOption({ label: 'שבט א' })
  await page.getByRole('button', { name: 'יצירת קישור הזמנה' }).click()
  const inv = page.getByRole('dialog', { name: 'קישור ההזמנה מוכן' })
  const url = (await inv.locator('code').innerText()).trim()
  await shot(page, 'manager-5-team-invite')
  await inv.getByRole('button', { name: 'סגירה' }).click()

  // המדריך בטלפון שלו: ההזמנה, הרשמה, הצטרפות, המסך שלו עם הקבוצה שלו בלבד
  const g = track('מדריך', await device('phone'))
  await g.page.goto(url.replace('https://localhost', ''))
  await expect(g.page.getByRole('heading', { name: 'הזמנה לצוות של קמפיין' })).toBeVisible()
  await shot(g.page, 'guide-1-invite')
  await g.page.getByRole('button', { name: 'התחברות' }).click()
  await g.page.getByRole('link', { name: 'פותחים קמפיין בחינם' }).click()
  await expect(g.page.getByRole('heading', { name: 'פותחים קמפיין בכמה דקות' })).toBeVisible()
  // המסך נטען פעמיים במעבר מההזמנה, ושדה שמולא מוקדם מדי מתרוקן: ממלאים עד שהערך נשאר
  const mail = g.page.getByRole('textbox', { name: 'אימייל' })
  await expect(async () => { await mail.fill(guideEmail); await g.page.waitForTimeout(500); await expect(mail).toHaveValue(guideEmail, { timeout: 500 }) }).toPass({ timeout: 15_000 })
  await g.page.getByLabel('סיסמה').fill(`pw-${crypto.randomUUID()}`)
  await g.page.getByRole('button', { name: 'המשך', exact: true }).click()
  await expect(g.page.getByRole('button', { name: 'הצטרפות לצוות' })).toBeVisible()
  await shot(g.page, 'guide-2-accept')
  await g.page.getByRole('button', { name: 'הצטרפות לצוות' }).click()
  await expect(g.page.getByRole('heading', { name: 'הצטרפתם לצוות!' })).toBeVisible()
  await g.page.getByRole('link', { name: 'לקמפיין' }).click()
  await expect(g.page.getByRole('button', { name: 'אישור הדיווח של נועה' })).toBeVisible({ timeout: 30_000 })
  await expect(g.page.getByText('איתי')).toHaveCount(0)
  await shot(g.page, 'guide-3-screen')
  await shot(g.page, 'guide-3-screen-full', { full: true })
  await g.page.getByRole('button', { name: 'אישור הדיווח של נועה' }).click()
  await expect(g.page.getByRole('button', { name: 'אישור הדיווח של נועה' })).toHaveCount(0)

  // המשתתפת רואה שהנקודות נכנסו
  await p1.page.reload()
  await expect(p1.page.getByRole('region', { name: 'נועה' })).toBeVisible({ timeout: 30_000 })
  await p1.page.getByRole('region', { name: 'נועה' }).scrollIntoViewIfNeeded()
  await shot(p1.page, 'participant-5-approved')
})

test('מדריכים: מורה מסמנת בכיתה שלה', async ({ page, device }) => {
  test.setTimeout(300_000)
  const kids = [['ד1', 'נועה כהן'], ['ד1', 'איתי לוי'], ['ד1', 'יעל מזרחי'], ['ד2', 'מיכל דוד']] as const
  const teacher = track('מורה', await device('phone'))
  track('מנהלת', page)
  await narrow(page)
  const t = await signUpAs(teacher.page, 'michal')
  await signUpAs(page, 'ruti')
  const made = await wizard(page, { org: 'בית ספר', goal: /משניות, דף יומי/, mode: /קבוצות מתחרות/, length: /יומיים/, name: 'אתגר הכיתות' })
  await activate(page, made.dashboard)
  const cid = made.dashboard.split('/').pop()!

  await page.goto(`${made.dashboard}/people`)
  await skipTour(page)
  await page.getByRole('tablist', { name: 'משתתפים וקבוצות' }).getByRole('tab', { name: 'בית ספר' }).click()
  const school = page.getByRole('tablist', { name: 'בית ספר' })
  await school.getByRole('tab', { name: 'ייבוא תלמידים' }).click()
  await page.locator('input[type=file]').setInputFiles({ name: 'students.csv', mimeType: 'text/csv', buffer: Buffer.from(`כיתה,שם\n${kids.map((k) => k.join(',')).join('\n')}\n`) })
  await page.getByRole('button', { name: 'בדיקה מול הקמפיין' }).click()
  await page.getByRole('button', { name: 'ייבוא 4 תלמידים' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'הייבוא הושלם' }).first()).toBeVisible()

  const task = 'שיעור או למידה מרחוק'
  await school.getByRole('tab', { name: 'משימות ומי מדווח' }).click()
  const row = page.getByRole('listitem').filter({ has: page.getByRole('group', { name: `מי מדווח על ${task}` }) })
  await row.getByRole('button', { name: 'המורה מסמנת' }).click()
  await row.getByRole('button', { name: 'שמירה' }).click()
  await expect(row.getByRole('button', { name: 'שמירה' })).toBeHidden({ timeout: 20_000 })

  await school.getByRole('tab', { name: 'כניסה לתלמידים' }).click()
  await page.getByRole('combobox', { name: 'כיתה' }).selectOption({ label: 'ד1 (0/3 נכנסו)' })
  await page.getByRole('button', { name: 'יצירת קוד כיתה' }).click()
  const codeEl = page.locator('.sch-code b.num')
  await expect(codeEl).toHaveText(/^[A-Z0-9-]{6,14}$/, { timeout: 20_000 })
  const code = (await codeEl.innerText()).trim()
  await shot(page, 'teacher-1-class-code')

  await school.getByRole('tab', { name: 'מורות ומורים' }).click()
  await page.getByRole('textbox', { name: 'אימייל של המורה' }).fill(t.email)
  await page.getByRole('combobox', { name: 'כיתה' }).selectOption({ label: 'ד1' })
  await page.getByRole('button', { name: 'יצירת הזמנה' }).click()
  const invite = await page.getByRole('link', { name: /#\/team\// }).getAttribute('href', { timeout: 20_000 })

  // תלמידה נכנסת עם קוד הכיתה
  const kid = track('תלמידה', await device('phone'))
  await kid.page.goto(`/#/claim/${made.slug}`)
  await kid.page.getByRole('textbox', { name: 'קוד הכיתה מהמורה' }).fill(code)
  await kid.page.getByRole('button', { name: 'המשך' }).click()
  const names = kid.page.getByRole('group', { name: 'כיתה ד1: מי אתם?' })
  await names.getByRole('radio', { name: 'נועה כהן' }).check()
  await shot(kid.page, 'participant-6-class-code')
  await kid.page.getByRole('button', { name: 'זה אני' }).click()
  await expect(kid.page.getByRole('heading', { name: 'ברוכים הבאים, נועה כהן!' })).toBeVisible({ timeout: 30_000 })

  // המורה: מקבלת את ההזמנה ומסמנת
  await teacher.page.goto(invite!)
  await teacher.page.getByRole('button', { name: 'הצטרפות לצוות' }).click()
  await expect(teacher.page.getByRole('heading', { name: 'הצטרפתם לצוות!' })).toBeVisible({ timeout: 20_000 })
  // איך מורה מגיעה למסך המורה בלי לדעת כתובת: מה מוצג אחרי ההצטרפות ואחרי "לקמפיין" (לתוך היומן, בשביל המדריך)
  console.log(`[aria] teacher-joined ${teacher.page.url()}\n${await teacher.page.locator('main').ariaSnapshot().catch(() => '')}`)
  await teacher.page.getByRole('link', { name: 'לקמפיין' }).click().catch(() => {})
  await teacher.page.waitForTimeout(3000)
  console.log(`[aria] teacher-after-link ${teacher.page.url()}\n${(await teacher.page.locator('body').ariaSnapshot().catch(() => '')).slice(0, 6000)}`)
  await shot(teacher.page, 'teacher-0-after-join')
  await teacher.page.goto(`/#/teach/${cid}`)
  await expect(teacher.page.getByRole('heading', { level: 1, name: /מסך המורה/ })).toBeVisible({ timeout: 30_000 })
  await teacher.page.getByRole('radio', { name: new RegExp(task) }).click()
  const list = teacher.page.getByRole('list', { name: new RegExp(`תלמידים, ${task}`) })
  const mark = list.locator('.sch__mark', { hasText: 'נועה כהן' })
  await expect(mark).toBeVisible()
  await shot(teacher.page, 'teacher-2-screen')
  await mark.click()
  await list.locator('.sch__mark', { hasText: 'איתי לוי' }).click()
  await expect(teacher.page.getByText(/ממתינים לשליחה/)).toHaveCount(0, { timeout: 20_000 })
  await shot(teacher.page, 'teacher-3-marked')
})

test('מדריכים: מנחה חידון, מסך ושחקנים', async ({ page, device }) => {
  test.setTimeout(300_000)
  test.info().annotations.push({ type: 'known-uncaught', description: '^uncaught: UNCERTAIN$' })
  track('מנחה', page)
  await narrow(page)
  await signUpAs(page, 'avi')
  const made = await wizard(page, { name: 'ערב חידון בקבוצה' })
  await activate(page, made.dashboard)
  await page.goto(`${made.dashboard}/quiz`)
  await skipTour(page)
  await shot(page, 'host-1-quiz-tab')
  const { code } = await openQuizRoom(page, made.dashboard, 'חידון ידע כללי')
  await shot(page, 'host-2-lobby')

  const tv = track('מסך', await device('desktop'))
  await tv.page.setViewportSize({ width: 1280, height: 720 })
  await tv.page.goto(`/#/qtv/${code}`)
  await expect(tv.page.getByRole('heading', { name: 'חידון ידע כללי' })).toBeVisible({ timeout: 30_000 })

  const players = ['יעל', 'אורי', 'שירה']
  const phones: Device[] = []
  for (const n of players) phones.push(track(n, await device('phone')))
  await Promise.all(phones.map((p, i) => joinQuiz(p.page, code, players[i])))
  await expect(tv.page.getByText(/3\s*משתתפים בחדר/)).toBeVisible({ timeout: 30_000 })
  await shot(tv.page, 'host-3-screen-lobby')
  await shot(phones[0].page, 'quizplayer-1-joined')

  await hostGo(page, /מתחילים \(3\)/).click({ timeout: 30_000 })
  await hostGo(page, 'להציג את התשובות').click({ timeout: 30_000 })
  const tile = phones[0].page.getByRole('button', { name: /: ירושלים$/ })
  await expect(tile).toBeEnabled({ timeout: 30_000 })
  await shot(page, 'host-4-question')
  await shot(tv.page, 'host-5-screen-question')
  await shot(phones[0].page, 'quizplayer-2-answer')
  await Promise.all(phones.map((p, i) => p.page.getByRole('button', { name: new RegExp(`: ${i === 2 ? 'חיפה' : 'ירושלים'}$`) }).click()))
  await expect(phones[0].page.getByText('נכון!')).toBeVisible({ timeout: 30_000 })
  await shot(page, 'host-6-reveal')
  await shot(phones[0].page, 'quizplayer-3-right')
})
