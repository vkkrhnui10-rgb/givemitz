import { readFile } from 'node:fs/promises'
import type { Download } from '@playwright/test'
import { test, expect, sql } from '../fixtures'
import { activate, joinAndReport, signUp, uniq, wizard } from '../flows'
import { dumpTracked, freshDashboard, markStart, open, track } from '../flows-1b'
test.beforeEach(() => markStart())
test.afterEach(async ({ serverLog }, info) => {
  if (info.expectedStatus === 'failed') console.log(`[צפוי להיכשל: ${info.title}] ${info.status === 'failed' ? (info.error?.message ?? '').split('\n').slice(0, 3).join(' | ') : 'עבר!'}`)
  await dumpTracked(info.status !== info.expectedStatus, serverLog)
})

const text = async (d: Download) => (await readFile((await d.path())!, 'utf8')).replace(/^\uFEFF/, '')

/**
 * מסע 8: סוף קמפיין. שני משתתפים מדווחים, המנהל מאשר ומוריד את רשימת המשתתפים לאקסל. הקמפיין מגיע לסופו (סיום ידני
 * אין בשרת, ולכן הזמן מוזז במסד של הג'וב), המנהל מאשר וחותם את התוצאות ומוריד אותן, המשתתף רואה את דף התוצאות ומוריד
 * תעודה. כל קובץ שירד נבדק לפי התוכן שלו.
 */
test('סוף קמפיין: ייצוא משתתפים, סיום, אישור תוצאות וייצוא, דף תוצאות ותעודה', async ({ page, device }, info) => {
  test.skip((info.project.use.viewport?.width ?? 0) < 1000, 'מסע מרובה מכשירים: רץ פעם אחת, בפרויקט של המחשב')
  test.skip(!process.env.CI, 'מזיז את סוף הריצה במסד: רק במסד הזמני של GitHub Actions')
  test.setTimeout(360_000)
  track('מנהל', page)
  await signUp(page)
  const made = await wizard(page)
  await activate(page, made.dashboard)

  const a = track('משתתף א', await device('phone')), b = track('משתתף ב', await device('phone'))
  const nameA = `דנה ${uniq().slice(0, 4)}`, nameB = `יואב ${uniq().slice(0, 4)}`
  await joinAndReport(a.page, made.campaign, 'שעת התנדבות', nameA)
  await joinAndReport(b.page, made.campaign, 'שעת התנדבות', nameB)

  await freshDashboard(page, made.dashboard)
  await page.getByRole('button', { name: `אישור הדיווח של ${nameA}` }).click()
  await page.getByRole('button', { name: `אישור הדיווח של ${nameB}` }).click()
  // בלי רענון: הדשבורד קורא שוב את המספרים אחרי אישור (תוקן כאן, F-1b-04). השרת מפרסם אותם מחדש עד 90 שניות אחרי שינוי
  await expect(page.getByText(/80\s*נקודות מאושרות/)).toBeVisible({ timeout: 150_000 })

  // ייצוא המשתתפים: הקובץ מכיל את שני השמות ואת הנקודות
  await page.goto(`${made.dashboard}/people`)
  const [people] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'ייצוא לאקסל' }).click()])
  expect(people.suggestedFilename()).toMatch(/\.csv$/)
  const pcsv = await text(people)
  expect(pcsv).toContain(nameA)
  expect(pcsv).toContain(nameB)
  expect(pcsv.split(/\r?\n/).find((l) => l.includes(nameA))).toContain('40')

  // סיום מוקדם: בקמפיין אמיתי אין לזה פעולה בשרת. ההגדרות אומרות מתי הוא יסתיים, ולא מציעות כפתור שנכשל (F-1b-05, תוקן כאן)
  await page.goto(`${made.dashboard}/settings`)
  await page.getByRole('tablist', { name: 'הגדרות' }).getByRole('tab', { name: 'פרסום וחבילה' }).click()
  await expect(page.getByText(/הקמפיין יסתיים לבד ב-.*סיום ידני עוד לא פתוח/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'סיום', exact: true })).toHaveCount(0)

  // הקמפיין מגיע לסוף הזמן שלו. כאן במסד של הג'וב (מסד זמני שנמחק איתו): הריצה של הקמפיין הזה מסתיימת לפני דקה,
  // במקום לחכות יומיים. כל השאר בדפדפן
  const [{ run }] = await sql<{ run: string }>(`select r.id run from campaign_runs r join campaigns c on c.id = r.campaign_id where c.slug = $1`, [made.slug])
  expect(run).toMatch(/^[0-9a-f-]{36}$/)
  // ריצה חינמית: ends_at הוא המוקדם מבין הסוף המתוכנן לסוף הזכאות (אילוץ gm_free_entitlement_bounds), ולכן שניהם
  await sql(`update campaign_runs set scheduled_end_at = now() - interval '1 minute', ends_at = now() - interval '1 minute' where id = $1`, [run])

  // אישור וחתימה של התוצאות, וייצוא התוצאות המאושרות
  await freshDashboard(page, made.dashboard)
  const cert = page.getByRole('region', { name: 'אישור התוצאות' })
  await expect(cert).toContainText('80', { timeout: 30_000 })
  await cert.getByRole('button', { name: 'אישור התוצאות' }).click({ timeout: 60_000 })
  const ask = page.getByRole('dialog', { name: 'לאשר את התוצאות?' })
  await ask.getByRole('checkbox', { name: 'בדקתי את הנתונים' }).check()
  await ask.getByRole('button', { name: 'אישור וחתימה' }).click()
  await expect(cert.getByText('מאושר', { exact: true })).toBeVisible({ timeout: 30_000 })
  const [results] = await Promise.all([page.waitForEvent('download'), cert.getByRole('button', { name: 'ייצוא התוצאות המאושרות' }).click()])
  const rcsv = await text(results)
  expect(rcsv).toContain('נקודות מאושרות')
  const lines = rcsv.split(/\r?\n/)
  expect(lines).toContain('"סה""כ נקודות מאושרות",80') // CSV: מרכאות בתוך תא מוכפלות
  expect(lines).toContain('משתתפים,2')

  // המשתתף: דף התוצאות, החלק שלו, ותעודה שיורדת כתמונה
  // דף הקמפיין עובר לתוצאות כשהשרת מפרסם את תמונת המצב של הסוף (עד 90 שניות)
  await open(a.page, made.campaign)
  await expect(a.page.getByText('הקמפיין הסתיים')).toBeVisible({ timeout: 150_000 })
  const mine = a.page.getByRole('region', { name: nameA })
  await expect(mine).toContainText('40')
  await mine.getByRole('button', { name: 'התעודה שלי' }).click()
  const dlg = a.page.getByRole('dialog', { name: 'התעודה שלי' })
  await expect(dlg.getByRole('img', { name: new RegExp(`תעודת השתתפות של ${nameA}.*40 נקודות`) })).toBeVisible()
  const [png] = await Promise.all([a.page.waitForEvent('download'), dlg.getByRole('button', { name: 'הורדה כתמונה' }).click()])
  const bytes = await readFile((await png.path())!)
  expect(bytes.subarray(1, 4).toString()).toBe('PNG')
  expect(bytes.length).toBeGreaterThan(20_000)
  // אורח שלא השתתף רואה את התוצאות בלי "החלק שלך"
  const guest = await device('desktop')
  await guest.page.goto(made.campaign)
  await expect(guest.page.getByText('הקמפיין הסתיים')).toBeVisible({ timeout: 60_000 })
  await expect(guest.page.getByRole('button', { name: 'התעודה שלי' })).toHaveCount(0)
})

/**
 * 08b: מנהלת שהדשבורד פתוח אצלה רואה דיווח חדש שמחכה לאישור בלי לרענן את הדף.
 * F-1b-03 (תוקן כאן): הדשבורד טען את רשימת הממתינים ואת המספרים פעם אחת, ולא התעדכן עד רענון. עכשיו כל 30 שניות.
 */
test('08b: דיווח חדש מופיע בדשבורד פתוח בלי רענון', async ({ page, device }, info) => {
  test.skip((info.project.use.viewport?.width ?? 0) < 1000, 'רץ פעם אחת, בפרויקט של המחשב')
  test.setTimeout(240_000)
  await signUp(page)
  const made = await wizard(page)
  await activate(page, made.dashboard)
  await expect(page.getByRole('button', { name: '0 ממתינים לאישור' })).toBeVisible()
  const phone = await device('phone')
  const who = `נגה ${uniq().slice(0, 4)}`
  await joinAndReport(phone.page, made.campaign, 'שעת התנדבות', who)
  await expect.poll(async () => (await sql(`select 1 from submissions s join campaigns c on c.id = s.campaign_id where c.slug = $1`, [made.slug])).length, { timeout: 30_000 }).toBe(1)
  // הדיווח שמור בשרת. בלי לגעת בדף: תוך פחות מדקה הוא מופיע אצל המנהלת
  await expect(page.getByRole('button', { name: `אישור הדיווח של ${who}` })).toBeVisible({ timeout: 60_000 })
})

/**
 * 08c: אחרי שהמנהלת מאשרת דיווח, הנקודות המאושרות בדשבורד מתעדכנות בלי רענון.
 * F-1b-04 (תוקן כאן): הדף ביקש את תמונת המצב מיד אחרי האישור, לפני שהשרת פרסם את החדשה, ולא ביקש שוב, כך שנשאר 0.
 * עכשיו הדף קורא שוב (2.5, 8, 30 ו-95 שניות, ובכל 30 שניות) ומבקש את הקובץ מהשרת ולא מהעותק שהדפדפן שומר.
 * השרת עצמו מפרסם את תמונת המצב מחדש עד 90 שניות אחרי שינוי (בתכנון), ולכן עד שתי דקות.
 */
test('08c: אחרי אישור, הנקודות בדשבורד מתעדכנות בלי רענון', async ({ page, device }, info) => {
  test.skip((info.project.use.viewport?.width ?? 0) < 1000, 'רץ פעם אחת, בפרויקט של המחשב')
  test.setTimeout(240_000)
  await signUp(page)
  const made = await wizard(page)
  await activate(page, made.dashboard)
  const phone = await device('phone')
  const who = `אורי ${uniq().slice(0, 4)}`
  await joinAndReport(phone.page, made.campaign, 'שעת התנדבות', who)
  await expect.poll(async () => (await sql(`select 1 from submissions s join campaigns c on c.id = s.campaign_id where c.slug = $1`, [made.slug])).length, { timeout: 30_000 }).toBe(1)
  await freshDashboard(page, made.dashboard)
  await page.getByRole('button', { name: `אישור הדיווח של ${who}` }).click()
  await expect(page.getByRole('button', { name: '0 ממתינים לאישור' })).toBeVisible({ timeout: 20_000 })
  // האישור נשמר בשרת
  await expect.poll(async () => (await sql<{ status: string }>(`select s.status from submissions s join campaigns c on c.id = s.campaign_id where c.slug = $1`, [made.slug]))[0]?.status, { timeout: 20_000 }).toBe('APPROVED')
  await expect(page.getByText(/40\s*נקודות מאושרות/)).toBeVisible({ timeout: 150_000 })
})
