import { readFile } from 'node:fs/promises'
import type { Download } from '@playwright/test'
import { test, expect, sql } from '../fixtures'
import { activate, joinAndReport, signUp, skipTour, uniq, wizard } from '../flows'
import { dumpTracked, markStart, track } from '../flows-1b'
test.beforeEach(() => markStart())
test.afterEach(async ({ serverLog }, info) => { await dumpTracked(info.status !== info.expectedStatus, serverLog) })

const text = async (d: Download) => (await readFile((await d.path())!, 'utf8')).replace(/^\uFEFF/, '')

/**
 * מסע 8: סוף קמפיין. שני משתתפים מדווחים, המנהל מאשר, מוריד את רשימת המשתתפים לאקסל, מסיים את הקמפיין מההגדרות,
 * מאשר וחותם את התוצאות ומוריד אותן. המשתתף רואה את דף התוצאות ומוריד תעודה. כל קובץ שירד נבדק לפי התוכן שלו.
 */
test('סוף קמפיין: ייצוא משתתפים, סיום, אישור תוצאות וייצוא, דף תוצאות ותעודה', async ({ page, device }, info) => {
  test.skip((info.project.use.viewport?.width ?? 0) < 1000, 'מסע מרובה מכשירים: רץ פעם אחת, בפרויקט של המחשב')
  test.setTimeout(300_000)
  track('מנהל', page)
  await signUp(page)
  const made = await wizard(page)
  await activate(page, made.dashboard)

  const a = track('משתתף א', await device('phone')), b = track('משתתף ב', await device('phone'))
  const nameA = `דנה ${uniq().slice(0, 4)}`, nameB = `יואב ${uniq().slice(0, 4)}`
  await joinAndReport(a.page, made.campaign, 'שעת התנדבות', nameA)
  await joinAndReport(b.page, made.campaign, 'שעת התנדבות', nameB)

  await page.goto(made.dashboard)
  await skipTour(page)
  await page.getByRole('button', { name: `אישור הדיווח של ${nameA}` }).click()
  await page.getByRole('button', { name: `אישור הדיווח של ${nameB}` }).click()
  await expect(page.getByText(/80\s*נקודות מאושרות/)).toBeVisible({ timeout: 30_000 })

  // ייצוא המשתתפים: הקובץ מכיל את שני השמות ואת הנקודות
  await page.goto(`${made.dashboard}/people`)
  const [people] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'ייצוא לאקסל' }).click()])
  expect(people.suggestedFilename()).toMatch(/\.csv$/)
  const pcsv = await text(people)
  expect(pcsv).toContain(nameA)
  expect(pcsv).toContain(nameB)
  expect(pcsv.split(/\r?\n/).find((l) => l.includes(nameA))).toContain('40')

  // סיום הקמפיין מההגדרות, עם הקלדת השם לאישור
  await page.goto(`${made.dashboard}/settings`)
  await page.getByRole('button', { name: 'סיום', exact: true }).click()
  const end = page.getByRole('dialog', { name: 'לסיים את הקמפיין?' })
  await end.getByRole('textbox', { name: 'שם הקמפיין לאישור' }).fill(made.name)
  await end.getByRole('button', { name: 'כן, לסיים' }).click()
  await expect(end).toBeHidden({ timeout: 20_000 })
  const [st] = await sql<{ status: string }>(`select status from campaigns where slug = $1`, [made.slug])
  test.info().annotations.push({ type: 'status-after-end', description: st.status })

  // אישור וחתימה של התוצאות, וייצוא התוצאות המאושרות
  await page.goto(made.dashboard)
  await skipTour(page)
  const cert = page.getByRole('region', { name: 'אישור התוצאות' })
  await expect(cert).toContainText('80', { timeout: 30_000 })
  await cert.getByRole('button', { name: 'אישור התוצאות' }).click({ timeout: 60_000 })
  const ask = page.getByRole('dialog', { name: 'לאשר את התוצאות?' })
  await ask.getByRole('checkbox', { name: 'בדקתי את הנתונים' }).check()
  await ask.getByRole('button', { name: 'אישור וחתימה' }).click()
  await expect(cert.getByText('מאושר')).toBeVisible({ timeout: 30_000 })
  const [results] = await Promise.all([page.waitForEvent('download'), cert.getByRole('button', { name: 'ייצוא התוצאות המאושרות' }).click()])
  const rcsv = await text(results)
  expect(rcsv).toContain('נקודות מאושרות')
  expect(rcsv).toMatch(/סה"כ נקודות מאושרות"?,"?80/)
  expect(rcsv).toMatch(/משתתפים"?,"?2/)

  // המשתתף: דף התוצאות, החלק שלו, ותעודה שיורדת כתמונה
  await a.page.goto(made.campaign)
  await expect(a.page.getByText('הקמפיין הסתיים')).toBeVisible({ timeout: 30_000 })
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
  await expect(guest.page.getByText('הקמפיין הסתיים')).toBeVisible({ timeout: 30_000 })
  await expect(guest.page.getByRole('button', { name: 'התעודה שלי' })).toHaveCount(0)
})
