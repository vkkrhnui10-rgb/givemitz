import { test, expect, sql } from '../fixtures'
import { activate, joinAndReport, signUp, skipTour, uniq, wizard } from '../flows'
import { approve, campaignId, closeDone } from '../flows-1a'
import { track } from '../flows-1b'

/**
 * מסע 17: רשת עם שני קמפיינים, ואחר כך העברה ללקוח. בעלים אחד רואה את שני הקמפיינים בלשונית "הארגון" וקובע יעד משותף.
 * הוא מעביר אחד מהם למייל של הלקוח: מי שמחובר במייל אחר נדחה, הלקוח מקבל, הבעלים הקודם מאבד גישה, והמשתתפים לא מרגישים דבר.
 */
test('ארגון והעברת בעלות: שני קמפיינים, יעד משותף, קישור העברה, דחיית זר, והמשתתפים נשארים', async ({ page, device }, info) => {
  test.skip((info.project.use.viewport?.width ?? 0) < 1000, 'מסע מרובה מכשירים: רץ פעם אחת, בפרויקט של המחשב')
  test.setTimeout(300_000)
  await signUp(page)
  const one = await wizard(page, { mode: /קבוצות מתחרות/, name: `סניף צפון ${uniq()}` })
  // קמפיין ששולם עליו (כמו שהמפעיל רושם תשלום בהעברה, R114), כי קמפיין חינמי נשאר בחשבון שפתח אותו
  const own = (await sql<{ id: string }>('select o.owner_id as id from campaigns c join organizations o on o.id = c.organization_id where c.slug = $1', [one.slug]))[0].id
  await sql('insert into gm_platform_operators(user_id) values($1)', [own])
  await sql(`select gm_r114_record_payment($1, (select id from campaigns where slug = $2), gen_random_uuid(), 'regular', 24900, 'transfer', 'קבלה 17')`, [own, one.slug])
  await sql('delete from gm_platform_operators where user_id = $1', [own])
  await activate(page, one.dashboard)
  await page.goto('/#/start')
  const two = await wizard(page, { mode: /קבוצות מתחרות/, name: `סניף דרום ${uniq()}` })

  const kid = track('משתתף', await device('phone')), who = `אלעד ${uniq()}`
  await joinAndReport(kid.page, one.campaign, 'שעת התנדבות', who, 'שבט א')
  await closeDone(kid.page)
  await approve(page, one.dashboard, who)

  await page.goto(`${one.dashboard}/insights/org`); await page.reload(); await skipTour(page)
  const table = page.getByRole('table').first()
  await expect(table).toContainText(one.name, { timeout: 30_000 })
  await expect(table).toContainText(two.name)
  await expect(page.locator('main')).toContainText('2 קמפיינים')
  await page.getByRole('button', { name: 'יעד חדש' }).click()
  const goal = page.getByRole('dialog', { name: 'יעד משותף חדש' })
  await goal.getByRole('textbox', { name: 'שם' }).fill('כל הרשת יחד')
  await goal.getByRole('combobox', { name: /^יחידה/ }).or(goal.getByRole('textbox', { name: /^יחידה/ })).first().fill('מעשים טובים')
  await goal.getByRole('spinbutton').fill('100')
  for (const n of [one.name, two.name]) await goal.getByRole('checkbox', { name: n }).check()
  await goal.getByRole('button', { name: /שמירה|יצירה/ }).click()
  await expect(goal).toBeHidden({ timeout: 30_000 })
  await expect(page.locator('.op__goals')).toContainText('כל הרשת יחד')
  console.log('יעד משותף:', (await page.locator('.op__goals').innerText()).replace(/\s+/g, ' '))

  // קמפיין חינמי: הכפתור נעול ומוסבר למה
  await activate(page, two.dashboard)
  await page.goto(`${two.dashboard}/insights/org`); await page.reload(); await skipTour(page)
  await expect(page.getByText(/^קמפיין שפועל בחינם נשאר בחשבון שפתח אותו/)).toBeVisible({ timeout: 30_000 })
  await expect(page.getByRole('button', { name: 'העברה לחשבון אחר' })).toBeDisabled()
  await page.goto(`${one.dashboard}/insights/org`); await page.reload(); await skipTour(page)

  // הלקוח והזר, כל אחד בחשבון שלו
  const cust = track('לקוח', await device('phone')), other = track('זר', await device('phone'))
  const mail = await signUp(cust.page); await signUp(other.page)
  await page.getByRole('button', { name: 'העברה לחשבון אחר' }).click()
  const dlg = page.getByRole('dialog', { name: 'העברת בעלות' })
  await dlg.getByRole('textbox', { name: 'המייל של הבעלים החדשים' }).fill(mail.email)
  await expect(dlg.getByRole('button', { name: 'יצירת קישור העברה' })).toBeDisabled()
  await dlg.getByRole('textbox', { name: /^לאישור, הקלידו/ }).fill(one.name)
  await dlg.getByRole('button', { name: 'יצירת קישור העברה' }).click()
  const url = (await dlg.locator('code').innerText()).trim().replace(/^https:\/\/[^/]+/, '')
  await dlg.getByRole('button', { name: 'סיום' }).click()

  const yes = 'קבלת הקמפיין'
  await other.page.goto(url)
  await other.page.getByRole('button', { name: yes }).click()
  await expect(other.page.getByText('הקמפיין שלכם עכשיו')).toHaveCount(0)
  await other.page.waitForTimeout(2500)
  await expect(other.page.getByText(/^הקישור לא שייך לחשבון הזה/)).toBeVisible()
  const cid = (await campaignId(one.slug))!
  const owner = async () => (await sql<{ e: string }>('select u.email as e from campaigns c join organizations o on o.id = c.organization_id join auth.users u on u.id = o.owner_id where c.id = $1', [cid]))[0].e
  expect(await owner()).not.toBe(mail.email)

  await cust.page.goto(url)
  await cust.page.getByRole('button', { name: yes }).click()
  await expect(cust.page.getByText('הקמפיין שלכם עכשיו')).toBeVisible({ timeout: 30_000 })
  expect(await owner()).toBe(mail.email)
  await cust.page.goto(one.dashboard); await cust.page.reload(); await skipTour(cust.page)
  await expect(cust.page.getByRole('heading', { level: 1, name: one.name })).toBeVisible({ timeout: 30_000 })
  // קישור שנוצל לא עובד שוב
  await cust.page.goto(url); await cust.page.getByRole('button', { name: yes }).click(); await cust.page.waitForTimeout(2500)
  await expect(cust.page.getByText(/^הקישור לא שייך לחשבון הזה/)).toBeVisible()

  // הבעלים הקודם: הקמפיין לא ברשימה והדשבורד סגור
  await page.goto('/#/campaigns'); await page.reload()
  await expect(page.getByText(two.name).first()).toBeVisible({ timeout: 30_000 })
  await expect(page.getByText(one.name)).toHaveCount(0)
  await page.goto(one.dashboard); await page.reload(); await page.waitForTimeout(4000)
  await expect(page.getByRole('button', { name: /אישור הדיווח/ })).toHaveCount(0)
  console.log('הבעלים הקודם בדשבורד:', (await page.locator('body').innerText()).replace(/\s+/g, ' ').slice(0, 260))
  // המשתתף ממשיך כרגיל
  await kid.page.goto(one.campaign); await kid.page.reload()
  await expect(kid.page.getByRole('region', { name: who })).toBeVisible({ timeout: 30_000 })
})
