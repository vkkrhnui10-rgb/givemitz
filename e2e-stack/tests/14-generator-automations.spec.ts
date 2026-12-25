import { test, expect, sql } from '../fixtures'
import { activate, NAME_FIELD, signUp, skipTour, uniq } from '../flows'
import { track } from '../flows-1b'

/**
 * מסע 14: המחולל והאוטומציות. ארבעה משפטים חופשיים שונים הופכים לטיוטות אמיתיות, וכל שלב בשמירה מצליח.
 * קמפיין אחד מופעל, עם שתי אוטומציות: בונוס לכל מצטרף, ובאנר בלחיצה. משתתף מצטרף ומקבל את הבונוס פעם אחת בלבד,
 * והבאנר מופיע בדף הקמפיין.
 */
const ASKS = [
  'מבצע חנוכה לסניף לשבוע, שישה שבטים, תחרות ביניהם על לימוד תורה, תפילה ומעשים טובים, משימות יומיות, דרגות, תיבות הפתעה וחידון',
  'יום המעשים הטובים לכל בית הספר, תחרות בין שש כיתות',
  'שבוע של תהילים לרפואה שלמה, כל הקהילה יחד, בלי תחרות',
  'אתגר משפחתי קטן לשבת: עזרה בבית ודברי תורה',
]
test('מחולל ואוטומציות: ארבע בקשות חופשיות נשמרות, בונוס לכל מצטרף ובאנר בלחיצה', async ({ page, device }, info) => {
  test.skip((info.project.use.viewport?.width ?? 0) < 1000, 'רץ פעם אחת, בפרויקט של המחשב')
  test.setTimeout(420_000)
  await signUp(page)
  const made: string[] = [], bad: string[] = []
  for (const ask of ASKS) {
    await page.goto('/#/new'); await page.reload()
    await page.getByRole('textbox', { name: 'מה תרצו לעשות?' }).fill(ask)
    await page.getByRole('button', { name: 'בנו לי קמפיין' }).click()
    await expect(page.getByRole('heading', { name: 'הקמפיין המוצע' })).toBeVisible({ timeout: 30_000 })
    const later = page.getByRole('button', { name: 'להמשיך עם ההצעה כמו שהיא' })
    if (await later.isVisible()) await later.click()
    await page.getByRole('button', { name: 'שמירה כטיוטה' }).click()
    await expect(page.getByRole('heading', { name: 'הטיוטה נשמרה' })).toBeVisible({ timeout: 90_000 })
    const steps = await page.locator('.gn-steps li').evaluateAll((l) => l.map((x) => `${x.className} ${(x as HTMLElement).innerText.replace(/\s+/g, ' ')}`))
    console.log(`\n${ask}\n  ${steps.join('\n  ')}`)
    bad.push(...steps.filter((s) => !s.startsWith('is-done')).map((s) => `${ask.slice(0, 25)}: ${s}`))
    made.push((await page.getByRole('link', { name: 'לדשבורד: בדיקה והפעלה' }).getAttribute('href'))!)
  }
  expect(bad, 'כל שלב בשמירה הצליח').toEqual([])

  const dash = `/${made[2]}`, cid = /dashboard\/([\w-]+)/.exec(dash)![1]
  await activate(page, dash)
  // שתי אוטומציות
  await page.goto(`${dash}/insights/auto`); await skipTour(page)
  const rule = async (name: string, when: string, what: string, fill: (d: ReturnType<typeof page.getByRole>) => Promise<unknown>) => {
    await page.getByRole('button', { name: 'אוטומציה חדשה' }).click()
    const d = page.getByRole('dialog', { name: 'אוטומציה חדשה' })
    await d.getByRole('textbox', { name: 'שם' }).fill(name)
    await d.getByRole('combobox', { name: 'מתי' }).selectOption({ label: when })
    await d.getByRole('combobox', { name: 'מה קורה' }).selectOption({ label: what })
    await fill(d)
    await d.getByRole('button', { name: 'יצירה' }).click()
    await expect(d).toBeHidden({ timeout: 30_000 })
  }
  const what = await page.evaluate(() => 0).then(async () => {
    await page.getByRole('button', { name: 'אוטומציה חדשה' }).click()
    const d = page.getByRole('dialog', { name: 'אוטומציה חדשה' })
    await d.getByRole('combobox', { name: 'מתי' }).selectOption({ label: 'כשמשתתף מצטרף' })
    const o = await d.getByRole('combobox', { name: 'מה קורה' }).locator('option').allInnerTexts()
    await d.getByRole('button', { name: 'ביטול' }).click()
    return o
  })
  console.log('פעולות לכל משתתף:', what.join(' | '))
  await rule('ברוכים הבאים', 'כשמשתתף מצטרף', what.find((x) => /בונוס/.test(x))!, (d) => d.getByRole('spinbutton').fill('7'))
  const text = `ההפתעה מתחילה ${uniq()}`
  await rule('רגע מיוחד', 'אירוע מיוחד (בלחיצה)', 'להציג באנר בדף הקמפיין', async (d) => {
    await d.getByRole('textbox', { name: 'הטקסט' }).fill(text)
    const on = d.getByRole('button', { name: /הפעל|להדליק/ }); if (await on.isVisible().catch(() => false)) await on.click()
  })

  const [c] = await sql<{ slug: string }>('select slug from campaigns where id = $1', [cid])
  const kid = track('משתתף', await device('phone'))
  await kid.page.goto(`/#/c/${c.slug}`)
  await kid.page.getByRole('button', { name: 'כניסה למשתתפים' }).click()
  const dlg = kid.page.getByRole('dialog', { name: 'מי משתתף?' })
  await dlg.getByRole('textbox', { name: NAME_FIELD }).fill(`דביר ${uniq()}`)
  await dlg.getByRole('button', { name: 'יצירת פרופיל' }).click()
  await expect.poll(async () => (await sql<{ n: number }>('select count(*)::int as n from participant_profiles where campaign_id = $1', [cid]))[0].n, { timeout: 30_000 }).toBe(1)

  await page.reload()
  for (let i = 0; i < 2; i++) { const run = page.getByRole('button', { name: /הפעלה עכשיו/ }).first(); if (await run.isVisible({ timeout: 8_000 }).catch(() => false)) { await run.click(); await page.waitForTimeout(2500) } }
  const points = async () => (await sql<{ p: number; n: number }>('select coalesce(sum(amount),0)::int as p, count(*)::int as n from gm_effective_score_ledger where campaign_id = $1', [cid]))[0]
  await expect.poll(points, { timeout: 60_000 }).toEqual({ p: 7, n: 1 })

  await page.getByRole('listitem').filter({ hasText: 'רגע מיוחד' }).getByRole('button', { name: 'עכשיו' }).click()
  await expect(async () => { await kid.page.reload(); await expect(kid.page.getByText(text)).toBeVisible({ timeout: 6_000 }) }).toPass({ timeout: 200_000 })
})
