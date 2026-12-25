import { test, expect, sql } from '../fixtures'
import { activate, joinAndReport, signUp, uniq } from '../flows'
import { closeDone } from '../flows-1a'
import { track } from '../flows-1b'

/**
 * מסע 15: שנה הבאה. קמפיין עשיר מהמחולל רץ, יש בו משתתף ודיווח, ומשכפלים אותו עם תאריך חדש. העותק נושא את כל מה שנבנה
 * (משימות, קבוצות, דרגות, קופסאות, תשובות לחידון) ושום דבר של אנשים. ואותו קמפיין נשמר גם כתבנית ונפתח ממנה.
 */
test('שכפול לשנה הבאה ותבנית: הכול מועתק חוץ מהאנשים', async ({ page, device }, info) => {
  test.skip((info.project.use.viewport?.width ?? 0) < 1000, 'רץ פעם אחת, בפרויקט של המחשב')
  test.setTimeout(300_000)
  await signUp(page)
  await page.goto('/#/new')
  await page.getByRole('textbox', { name: 'מה תרצו לעשות?' }).fill('מבצע חנוכה לסניף לשבוע, שישה שבטים, תחרות ביניהם על לימוד תורה, תפילה ומעשים טובים, משימות יומיות, דרגות, תיבות הפתעה וחידון')
  await page.getByRole('button', { name: 'בנו לי קמפיין' }).click()
  await page.getByRole('button', { name: 'שמירה כטיוטה' }).click({ timeout: 30_000 })
  await expect(page.getByRole('heading', { name: 'הטיוטה נשמרה' })).toBeVisible({ timeout: 90_000 })
  const dash = `/${await page.getByRole('link', { name: 'לדשבורד: בדיקה והפעלה' }).getAttribute('href')}`, cid = /dashboard\/([\w-]+)/.exec(dash)![1]
  await activate(page, dash)
  const facts = async (id: string) => (await sql<Record<string, unknown>>(`select c.slug, c.status, c.competition_mode as mode, jsonb_array_length(coalesce(c.levels,'[]'::jsonb)) as levels,
    (select jsonb_agg(m.title order by m.title) from missions m where m.campaign_id = c.id) as tasks,
    (select jsonb_agg(g.name order by g.name) from campaign_groups g where g.campaign_id = c.id) as groups,
    (select count(*)::int from participant_profiles p where p.campaign_id = c.id) as people, (select count(*)::int from submissions s where s.campaign_id = c.id) as reports
    from campaigns c where c.id = $1`, [id]))[0]
  const src = await facts(cid)
  const kid = track('משתתף', await device('phone'))
  await joinAndReport(kid.page, `/#/c/${src.slug}`, (src.tasks as string[]).find((t) => /תפילה|תורה/.test(t))!, `אלון ${uniq()}`, (src.groups as string[])[0]).catch(async (e) => { console.log('כפתורים:', await kid.page.getByRole('button').allInnerTexts()); throw e })
  await closeDone(kid.page)

  await page.goto(`/#/duplicate/${cid}`)
  await expect(page.getByRole('heading', { level: 1, name: /^שכפול מתקדם/ })).toBeVisible({ timeout: 30_000 })
  console.log('מוצע להעתיק:', (await page.locator('.gn-pick b').allInnerTexts()).join(' | '))
  const name = `חנוכה הבאה ${uniq()}`
  await page.getByRole('textbox', { name: /שם/ }).first().fill(name)
  await page.getByRole('button', { name: /^(שכפול|יצירת העותק)/ }).first().click()
  await expect(page.getByRole('heading', { name: 'העותק מוכן כטיוטה' })).toBeVisible({ timeout: 60_000 })
  const skipped = await page.locator('.gn-steps li').allInnerTexts()
  const copyId = /dashboard\/([\w-]+)/.exec((await page.getByRole('link', { name: 'לקמפיין החדש' }).getAttribute('href'))!)![1]
  const copy = await facts(copyId)
  console.log('מקור:', JSON.stringify(await facts(cid)), '\nעותק:', JSON.stringify(copy), '\nדולג:', skipped.join(' | '))
  expect(skipped).toEqual([])
  expect([copy.mode, copy.levels, copy.tasks, copy.groups]).toEqual([src.mode, src.levels, src.tasks, src.groups])
  expect(copy.slug, 'קישור שאפשר לשלוח').toMatch(/^[a-z][a-z0-9-]{3,}$/)
  expect(copy.slug).not.toMatch(/^g-[0-9a-f]{32}$/)
  expect([copy.status, copy.people, copy.reports]).toEqual(['DRAFT', 0, 0])
  const boxes = (id: string) => sql<{ n: number }>('select count(*)::int as n from gm_r56_boxes where campaign_id = $1', [id]).then((r) => r[0].n)
  expect(await boxes(copyId)).toBe(await boxes(cid))
  // העותק נפתח ועובד
  await page.getByRole('link', { name: 'לקמפיין החדש' }).click()
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible({ timeout: 30_000 })

  // תבנית: נשמרת מהשכפול ונפתחת במחולל
  await page.goto(`/#/duplicate/${cid}`); await page.reload()
  const tpl = `תבנית ${uniq()}`
  await page.getByRole('textbox', { name: /שם התבנית/ }).fill(tpl)
  await page.getByRole('button', { name: /תבנית/ }).last().click()
  await page.waitForTimeout(2500)
  await page.goto('/#/new'); await page.reload()
  await page.getByRole('button', { name: 'התבניות שלי' }).click()
  await page.getByRole('listitem').filter({ hasText: tpl }).getByRole('button', { name: 'פתיחה' }).click()
  await expect(page.getByRole('heading', { name: 'הקמפיין המוצע' })).toBeVisible({ timeout: 30_000 })
  for (const t of src.tasks as string[]) await expect(page.locator('main')).toContainText(t).catch(async () => expect(await page.locator('main input').evaluateAll((l) => l.map((x) => (x as HTMLInputElement).value))).toContain(t))
})
