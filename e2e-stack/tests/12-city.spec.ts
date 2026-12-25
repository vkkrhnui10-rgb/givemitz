import type { Page } from '@playwright/test'
import { test, expect, sql } from '../fixtures'
import { activate, joinAndReport, signUp, skipTour, uniq, wizard } from '../flows'
import { approve, campaignId, closeDone, report } from '../flows-1a'
import { track } from '../flows-1b'

/**
 * מסע 12: מבצע עירוני. מארגן בלי קמפיין פותח מבצע, שולח קוד אישי לסניף אחד וקוד משותף לשני. כל סניף מצטרף עם הקמפיין שלו
 * ומאשר מה משותף. דיווח שאושר עולה ללוח, דיווח שמחכה לא. הלוח הציבורי מציג מספרים בלבד, אף שם של משתתף.
 * סניף שעוזב יורד מהלוח, והמבצע מסתיים.
 */
test('מבצע עירוני: הקמה, קוד אישי וקוד משותף, הסכמה, לוח אמת בלי שמות, עזיבה וסיום', async ({ page, device }, info) => {
  test.skip((info.project.use.viewport?.width ?? 0) < 1000, 'מסע מרובה מכשירים: רץ פעם אחת, בפרויקט של המחשב')
  test.setTimeout(420_000)
  track('מארגן', page)
  for (const p of [page]) p.on('dialog', (d) => void d.accept())

  // שני סניפים, כל אחד עם מנהל וקמפיין משלו
  const unit = async (who: string) => {
    const d = track(who, await device('phone')); d.page.on('dialog', (x) => void x.accept())
    await signUp(d.page)
    const made = await wizard(d.page, { mode: /קבוצות מתחרות/, name: `${who} ${uniq()}` })
    await activate(d.page, made.dashboard)
    return { page: d.page, ...made }
  }
  const a = await unit('סניף א'), b = await unit('סניף ב')

  // לפני שהצטרפו: דיווח אחד מאושר בסניף א
  const kid = track('משתתף א', await device('phone')), kidName = `נועם פרטי ${uniq()}`
  await joinAndReport(kid.page, a.campaign, 'שעת התנדבות', kidName, 'שבט א')
  await closeDone(kid.page)
  await approve(a.page, a.dashboard, kidName)

  // המארגן: מבצע לתנועות נוער שהתחיל לפני שעתיים, בלי מינימום משתתפים
  await signUp(page)
  await page.goto('/#/city')
  await page.getByRole('button', { name: 'מבצע עירוני חדש' }).click()
  const city = `מבצע עירוני ${uniq()}`
  await page.getByRole('textbox', { name: 'שם המבצע העירוני' }).fill(city)
  await page.getByRole('textbox', { name: 'עיר או מועצה' }).fill('עיר בדיקה')
  await page.getByRole('radio', { name: /תחרות בין תנועות נוער/ }).check()
  await page.getByRole('spinbutton', { name: 'מינימום משתתפים כדי להיכנס לדירוג' }).fill('1')
  const past = await page.evaluate(() => { const d = new Date(Date.now() - 2 * 36e5); return new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 16) })
  await page.getByLabel('התחלה', { exact: true }).fill(past)
  await page.getByRole('button', { name: 'יצירת המבצע (טיוטה)' }).click()
  await expect(page.getByRole('heading', { level: 1, name: city })).toBeVisible({ timeout: 30_000 })
  const manage = page.url().replace('https://localhost', '')

  const invite = async (label: string, shared: boolean) => {
    await page.getByRole('tab', { name: /^יחידות/ }).click()
    await page.getByRole('textbox', { name: /^למי ההזמנה/ }).fill(label)
    await page.getByRole('radio', { name: shared ? /קוד אחד לכמה יחידות/ : /קוד אישי ליחידה אחת/ }).check()
    await page.getByRole('button', { name: 'יצירת קוד הצטרפות' }).click()
    const dlg = page.getByRole('dialog', { name: 'קוד ההצטרפות מוכן' })
    const code = (await dlg.locator('.cty__codebig').innerText()).trim()
    await dlg.getByRole('button', { name: 'סיימתי' }).click()
    return code
  }
  const codeA = await invite('לסניף א', false), codeB = await invite('לכולם', true)
  await page.getByRole('button', { name: 'פרסום הלוח העירוני' }).click()
  const slug = /city-[a-z0-9]{10}/.exec((await page.getByRole('link', { name: 'הלוח הציבורי' }).getAttribute('href', { timeout: 30_000 })) ?? '')![0]

  // הסניפים מצטרפים. בלי סימון ההסכמה הכפתור נעול
  const joinCity = async (p: Page, code: string, name: string, button: string) => {
    await p.goto(`/#/city-join/${code}`)
    await p.getByRole('textbox', { name: 'השם שיופיע בלוח העירוני' }).fill(name)
    await expect(p.getByRole('button', { name: button })).toBeDisabled()
    await p.getByRole('checkbox').check()
    await p.getByRole('button', { name: button }).click()
  }
  await joinCity(a.page, codeA, 'סניף אלף', 'הצטרפות למבצע העירוני')
  await expect(a.page.getByRole('heading', { name: /^הצטרפתם!/ })).toBeVisible({ timeout: 30_000 })
  await joinCity(b.page, codeB, 'סניף בית', 'שליחת בקשת הצטרפות')
  await expect(b.page.getByRole('heading', { name: /^הבקשה נשלחה/ })).toBeVisible({ timeout: 30_000 })
  // קוד אישי שנוצל לא פותח דלת שנייה
  await b.page.goto(`/#/city-join/${codeA}`)
  await expect(b.page.getByText(/הקוד|קוד/).filter({ hasText: /נוצל|לא בתוקף|לא תקין|לא פעיל/ }).first()).toBeVisible({ timeout: 30_000 })

  // המארגן מאשר את סניף ב
  await page.goto(manage); await page.reload()
  await page.getByRole('tab', { name: /^יחידות \(1 מחכות\)/ }).click()
  await page.getByRole('list', { name: 'מחכות לאישור' }).getByRole('button', { name: 'אישור' }).click()
  await expect(page.getByText('היחידה אושרה ונכנסה ללוח')).toBeVisible({ timeout: 30_000 })

  // אחרי ההצטרפות: דיווח שמאושר נספר, דיווח שמחכה לא
  await report(kid.page, 'שעת התנדבות').catch(() => {})
  const kb = track('משתתף ב', await device('phone')), kbName = `תמר פרטית ${uniq()}`
  await joinAndReport(kb.page, b.campaign, 'שעת התנדבות', kbName, 'שבט א')
  await closeDone(kb.page)

  // הלוח הציבורי, מכשיר בלי חשבון
  const pub = track('תושב', await device('phone'))
  await pub.page.goto(`/#/cv/${slug}`)
  const board = pub.page.getByRole('main')
  await expect(async () => {
    await pub.page.reload()
    await expect(board.getByText('סניף אלף')).toBeVisible({ timeout: 5_000 })
    await expect(board.getByText('סניף בית')).toBeVisible({ timeout: 1_000 })
  }).toPass({ timeout: 150_000 })
  const truth = await sql<{ n: string; ok: number }>(`select c.name as n, (select count(*)::int from submissions s where s.campaign_id = c.id and s.status = 'APPROVED') as ok from campaigns c where c.id = any($1::uuid[])`, [[await campaignId(a.slug), await campaignId(b.slug)]])
  console.log('במסד, מאושרים:', JSON.stringify(truth))
  console.log('בלוח:', (await board.innerText()).replace(/\s+/g, ' ').slice(0, 700))
  const okA = truth.find((t) => t.n.startsWith('סניף א'))!.ok, okB = truth.find((t) => t.n.startsWith('סניף ב'))!.ok
  await expect(async () => {
    await pub.page.reload()
    await expect(pub.page.locator('.cty__herostats')).toContainText(new RegExp(`2 משתתפים\\s*${okA + okB} `), { timeout: 5_000 })
  }).toPass({ timeout: 240_000 })
  const file = await (await pub.page.request.get(`https://localhost/storage/v1/object/public/givemitz-public-snapshots/cities/${slug}.json`)).text().catch(() => '')
  for (const secret of [kidName, kbName, await campaignId(a.slug)]) { expect(await pub.page.content()).not.toContain(secret!); expect(file).not.toContain(secret!) }
  expect(await pub.page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)

  // סניף ב עוזב: יורד מהלוח
  await b.page.goto(`${b.dashboard}/insights/city`); await skipTour(b.page)
  await b.page.getByRole('button', { name: 'עזיבת המבצע העירוני' }).click()
  await expect(b.page.getByText('עזבתם את המבצע העירוני')).toBeVisible({ timeout: 30_000 })
  await expect(async () => { await pub.page.reload(); await expect(board.getByText('סניף אלף')).toBeVisible({ timeout: 5_000 }); await expect(board.getByText('סניף בית')).toHaveCount(0) }).toPass({ timeout: 150_000 })

  // הודעה לכל העיר, וסיום
  await page.goto(manage); await page.reload()
  await page.getByRole('tab', { name: 'הודעות לעיר' }).click()
  await page.getByRole('textbox', { name: 'הודעה חדשה' }).fill('נפגשים מחר בכיכר')
  await page.getByRole('button', { name: 'הוספה' }).click()
  await expect(page.getByText('נפגשים מחר בכיכר')).toBeVisible({ timeout: 30_000 })
  await page.getByRole('tab', { name: 'הגדרות' }).click()
  await page.getByRole('button', { name: 'סיום המבצע עכשיו' }).click()
  await expect(page.getByText('המבצע הסתיים').first()).toBeVisible({ timeout: 30_000 })
  await expect(async () => { await pub.page.reload(); await expect(pub.page.getByText(/המבצע הסתיים/)).toBeVisible({ timeout: 5_000 }); await expect(board.getByText('נפגשים מחר בכיכר')).toBeVisible({ timeout: 1_000 }) }).toPass({ timeout: 150_000 })
})
