import { randomUUID } from 'node:crypto'
import type { Page } from '@playwright/test'
import { test, expect, sql } from '../fixtures'
import { activate, signUp, skipTour, uniq } from '../flows'
import { profilesNamed, toasts } from '../flows-1a'
import { dumpTracked, freshDashboard, markStart, open, track } from '../flows-1b'
import { asIfPaid, claimStudent, classList, closeCrowd, crowdCampaign, inWaves, passDays, reportKid, type CrowdCampaign, type Kid } from '../crowd'
import { attempt, clock, logExpected, look, moment, refusals } from '../sim'

/**
 * סבב 2, פריט 4א: "יום בחיי קמפיין" בבית ספר. שתי כיתות ה׳ (24 תלמידים בכל אחת) שמיובאות מקובץ, שתי מורות שמסמנות
 * נוכחות בשיעור בזום, תלמידים שנכנסים עם קוד כיתה ובוחרים את השם שלהם, וכמה ימים בשעון מואץ.
 * מה שכבר הוכח בבדיקה 50 (הצטרפות בעומס, מגבלה יומית, אישור הכול אצל המנהלת, סוף הקמפיין) לא נבדק כאן שוב.
 * כאן: הייבוא כשהחבילה קטנה, קוד הכיתה, תלמיד שבחר שם לא נכון, תלמידה שהחליפה טלפון, "כולם נכחו" של המורה,
 * ומה רואים בלוח כשהכיתות של האשף נשארות ריקות.
 * בדפדפן: המנהלת (מחשב), המורה רחל (מחשב, בזום), המורה יוסי (טלפון), ושלושה תלמידים בטלפון. שאר התלמידים ("הקהל")
 * נכנסים ומדווחים דרך אותן קריאות שהאפליקציה שולחת (crowd.ts).
 * מה נכתב למסד הזמני של הג'וב, ורק לקמפיין של הבדיקה: תוצאה של רכישת חבילה, ומעבר הימים (passDays).
 * רצה רק כש-GM_DAY_SIM=1.
 */
test.use({ actionTimeout: 30_000, navigationTimeout: 60_000 })
test.beforeEach(() => { markStart(); clock.day = 0; clock.tag = 'school' })
test.afterEach(async ({ serverLog }, info) => {
  logExpected(info)
  await closeCrowd()
  await dumpTracked(info.status !== info.expectedStatus, serverLog)
})

const FIRST = ['נועה', 'עמית', 'עידו', 'שירה', 'יונתן', 'מיכל', 'אריאל', 'הדר', 'רועי', 'טליה', 'אביב', 'ליאור']
const LAST = ['כהן', 'לוי']
const homeIp = (i: number) => `198.18.${70 + (i >> 8)}.${(i & 255) || 1}`
/** 24 תלמידים לכיתה. השמות בכיתה ה׳1: "עמית כהן" ו"עמית לוי" (שני עמית, כמו בכיתה אמיתית) */
const roster = (cls: string) => FIRST.flatMap((f) => LAST.map((l) => `${f} ${l}`)).map((name) => ({ cls, name }))
const TASK_TEACHER = 'שיעור או למידה מרחוק'

/** מורה בלי חשבון פותחת את קישור ההזמנה, נרשמת ומצטרפת (כמו המדריכים בבדיקה 50). */
async function teacherJoins(p: Page, url: string, email: string) {
  await p.goto(url)
  await expect(p.getByRole('heading', { name: 'הזמנה לצוות של קמפיין' })).toBeVisible()
  await p.getByRole('button', { name: 'התחברות' }).click()
  await p.getByRole('link', { name: 'פותחים קמפיין בחינם' }).click()
  await expect(p.getByRole('heading', { name: 'פותחים קמפיין בכמה דקות' })).toBeVisible()
  await p.getByRole('textbox', { name: 'אימייל' }).fill(email)
  await p.getByLabel('סיסמה').fill(`pw-${randomUUID()}`)
  await p.getByRole('button', { name: 'המשך', exact: true }).click()
  await p.getByRole('button', { name: 'הצטרפות לצוות' }).click()
  await expect(p.getByRole('heading', { name: 'הצטרפתם לצוות!' })).toBeVisible()
}

/** המורה מגיעה למסך המורה כמו משתמשת: "לקמפיין" ואז "מסך המורה". אם אין דרך כזו, זה ממצא, והיא מקבלת את הכתובת. */
async function teacherScreen(who: string, p: Page, cid: string) {
  const ok = await attempt(who, 'מההזמנה, "לקמפיין" ואז "מסך המורה"', p, async () => {
    await p.getByRole('link', { name: 'לקמפיין' }).click()
    await look(who, 'אחרי "לקמפיין"', p)
    await p.getByRole('link', { name: /מסך המורה/ }).or(p.getByRole('button', { name: /מסך המורה/ })).first().click()
    await expect(p.getByRole('heading', { level: 1, name: /מסך המורה/ })).toBeVisible({ timeout: 30_000 })
  })
  if (!ok) { await p.goto(`/#/teach/${cid}`); await expect(p.getByRole('heading', { level: 1, name: /מסך המורה/ })).toBeVisible({ timeout: 30_000 }) }
}

const markList = (p: Page) => p.getByRole('list', { name: new RegExp(`תלמידים, ${TASK_TEACHER}`) })

/** מסמנים את המשימה של המורה: "כולם נכחו", ואז מורידים את מי שלא נכח. מחזיר מה הוצג. */
async function markClass(who: string, p: Page, absent: string[]) {
  await p.reload()
  await p.getByRole('radio', { name: new RegExp(TASK_TEACHER) }).click()
  await expect(markList(p).locator('.sch__mark').first()).toBeVisible({ timeout: 30_000 })
  const t0 = Date.now()
  await p.getByRole('button', { name: 'כולם נכחו' }).click()
  const said = (await toasts(p).allInnerTexts()).join(' | ')
  for (const a of absent) {
    const b = markList(p).locator('.sch__mark', { hasText: a })
    await b.click()
    await expect(b).toHaveAttribute('aria-pressed', 'false')
  }
  await expect(p.getByText(/ממתינים לשליחה/)).toHaveCount(0, { timeout: 30_000 })
  const count = (await p.locator('.sch__count').innerText()).replace(/\s+/g, ' ')
  moment(who, `"כולם נכחו" והורדה של ${absent.length} שלא נכחו: ${Math.round((Date.now() - t0) / 1000)} שניות. הודעה: "${said}". במונה: "${count}"`)
}

/** סימוני המורה: דיווחים מאושרים מהשעות האחרונות לפי כיתה, ושורות הסימון (gm_r63_marks) לפי יום והאם זיכו בנקודות */
async function marksToday(c: CrowdCampaign) {
  const r = await sql<{ cls: string; n: number }>(`select g.name as cls, count(s.id)::int as n
    from submissions s join missions m on m.id = s.mission_id join participant_profiles p on p.id = s.profile_id left join campaign_groups g on g.id = p.group_id
    where s.campaign_id = $1 and m.title = $2 and s.status = 'APPROVED' and s.created_at > now() - interval '12 hours' group by 1 order by 1`, [c.cid, TASK_TEACHER])
  const m = await sql<{ day: string; awarded: boolean; undone: boolean; n: number }>(`select day::text, awarded, undone_at is not null as undone, count(*)::int as n
    from gm_r63_marks where campaign_id = $1 group by 1, 2, 3 order by 1, 2, 3`, [c.cid]).catch(() => [])
  return `דיווחים מאושרים מהשעות האחרונות: ${r.map((x) => `${x.cls} ${x.n}`).join(', ') || '(אין)'}; שורות סימון: ${m.map((x) => `${x.day}${x.awarded ? ' זיכה' : ' לא זיכה'}${x.undone ? ' בוטל' : ''} ${x.n}`).join(', ') || '(אין)'}`
}

async function classTotals(c: CrowdCampaign) {
  const r = await sql<{ name: string; kids: number; n: number }>(`select g.name, (select count(*) from participant_profiles p where p.group_id = g.id and p.archived_at is null)::int as kids,
    coalesce((select sum(l.amount) from gm_effective_score_ledger l where l.group_id = g.id and l.run_id = $2), 0)::int as n
    from campaign_groups g where g.campaign_id = $1 order by n desc, g.name`, [c.cid, c.run])
  return r.map((x) => `${x.name} (${x.kids} תלמידים) ${x.n}`).join(', ')
}

test('יום בחיי קמפיין: בית ספר, שתי כיתות, שתי מורות, קוד כיתה, כמה ימים', async ({ page, device, serverLog }, info) => {
  test.skip(process.env.GM_DAY_SIM !== '1', 'סימולציה ארוכה: רק כש-GM_DAY_SIM=1')
  test.skip((info.project.use.viewport?.width ?? 0) < 1000, 'מסע מרובה מכשירים: רץ פעם אחת, בפרויקט של המחשב')
  test.skip(!process.env.CI, 'כותב למסד (רכישה ושעון): רק במסד הזמני של GitHub Actions')
  test.setTimeout(12 * 60_000)
  const T0 = Date.now()

  /* ================= יום 0, ראשון בערב: המנהלת פותחת קמפיין ומייבאת את הכיתות ================= */
  track('מנהלת', page)
  await signUp(page)
  await page.getByRole('button', { name: 'בית ספר' }).click()
  await page.getByRole('button', { name: /משניות, דף יומי/ }).click()
  await page.getByRole('button', { name: /קבוצות מתחרות/ }).click()
  await page.getByRole('button', { name: /3 ימים/ }).click()
  const name = `שכבת ה׳ ${uniq().slice(0, 4)}: לומדים ועוזרים`
  await page.getByRole('textbox', { name: 'שם הקמפיין' }).fill(name)
  await page.getByRole('button', { name: 'פתיחת הקמפיין' }).click()
  await expect(page.getByRole('heading', { name: 'הקמפיין שלכם מוכן!' })).toBeVisible({ timeout: 40_000 })
  const dashboard = '/' + (await page.getByRole('link', { name: 'כניסה לניהול הקמפיין' }).getAttribute('href'))
  const campaign = '/' + (await page.getByRole('link', { name: 'צפייה בדף הקמפיין' }).getAttribute('href'))
  const slug = campaign.replace('/#/c/', ''), cid = dashboard.split('/').pop()!
  await activate(page, dashboard)
  let c: CrowdCampaign = await crowdCampaign(slug)
  moment('מנהלת', `קמפיין "${name}" פעיל. כיתות מהאשף: ${Object.keys(c.groups).join(', ')}. משימות: ${Object.keys(c.missions).join(' | ')}`)

  // ייבוא: 48 תלמידים בשתי כיתות, בחבילה החינמית (10 מקומות)
  const rows = [...roster('ה׳1'), ...roster('ה׳2')]
  const csv = Buffer.from(`כיתה,שם\n${rows.map((r) => `${r.cls},${r.name}`).join('\n')}\n`)
  await page.goto(`${dashboard}/people`); await page.reload(); await skipTour(page)
  await page.getByRole('tablist', { name: 'משתתפים וקבוצות' }).getByRole('tab', { name: 'בית ספר' }).click()
  const school = page.getByRole('tablist', { name: 'בית ספר' })
  const importAll = async () => {
    await school.getByRole('tab', { name: 'ייבוא תלמידים' }).click()
    await page.locator('input[type=file]').setInputFiles({ name: 'students.csv', mimeType: 'text/csv', buffer: csv })
    await expect(page.getByText(/48\s*תלמידים ב-\s*2\s*כיתות/)).toBeVisible()
    await page.getByRole('button', { name: 'בדיקה מול הקמפיין' }).click()
    await page.waitForTimeout(1500)
    await look('מנהלת', 'הייבוא אחרי "בדיקה מול הקמפיין"', page.locator('main'), true)
    await page.getByRole('button', { name: 'ייבוא 48 תלמידים' }).click({ timeout: 10_000 })
    await expect(page.getByRole('status').filter({ hasText: 'הייבוא הושלם' }).first()).toBeVisible({ timeout: 30_000 })
    moment('מנהלת', `הייבוא: ${(await page.getByRole('status').filter({ hasText: 'הייבוא הושלם' }).first().innerText()).replace(/\s+/g, ' ')}`)
  }
  const freeImport = await attempt('מנהלת', 'ייבוא 48 תלמידים בחבילה החינמית (10 מקומות)', page, importAll)
  const afterFree = await sql<{ n: number; enrolled: number }>(`select count(*)::int as n, count(pa.profile_id)::int as enrolled from participant_profiles p
    left join participations pa on pa.profile_id = p.id where p.campaign_id = $1`, [c.cid])
  moment('מערכת', `אחרי הייבוא בחבילה החינמית: ${afterFree[0].n} תלמידים במסד, ${afterFree[0].enrolled} מצורפים לריצה. הודעות: ${(await toasts(page).allInnerTexts()).join(' | ') || '(אין)'}`)
  // הרכישה (אין ספק תשלום מקומי): חבילה רגילה, 60 משתתפים, שבוע
  await asIfPaid(c, 60, 7)
  moment('מערכת', 'החבילה הרגילה נקנתה (במסד הזמני: 60 משתתפים, 7 ימים)')
  if (!freeImport || afterFree[0].n < 48) {
    await page.reload(); await skipTour(page)
    await page.getByRole('tablist', { name: 'משתתפים וקבוצות' }).getByRole('tab', { name: 'בית ספר' }).click()
    await attempt('מנהלת', 'ייבוא שוב אחרי הרכישה', page, importAll)
  }
  c = await crowdCampaign(slug)
  moment('מערכת', `הכיתות עכשיו: ${await classTotals(c)}`)
  expect(Object.keys(c.groups)).toEqual(expect.arrayContaining(['ה׳1', 'ה׳2']))

  // המשימה "שיעור או למידה מרחוק": המורה מסמנת
  await school.getByRole('tab', { name: 'משימות ומי מדווח' }).click()
  const trow = page.getByRole('listitem').filter({ has: page.getByRole('group', { name: `מי מדווח על ${TASK_TEACHER}` }) })
  await trow.getByRole('button', { name: 'המורה מסמנת' }).click()
  await trow.getByRole('button', { name: 'שמירה' }).click()
  await expect(trow.getByRole('button', { name: 'שמירה' })).toBeHidden({ timeout: 20_000 })
  await look('מנהלת', 'משימות ומי מדווח', page.locator('main'))

  // קוד כיתה לכל כיתה (מוצג פעם אחת)
  await school.getByRole('tab', { name: 'כניסה לתלמידים' }).click()
  const codes: Record<string, string> = {}
  for (const cls of ['ה׳1', 'ה׳2']) {
    const sel = page.getByRole('combobox', { name: 'כיתה' })
    await sel.selectOption({ value: await sel.locator('option', { hasText: cls }).getAttribute('value') ?? '' })
    await page.getByRole('button', { name: 'יצירת קוד כיתה' }).click()
    const codeEl = page.locator('.sch-code b.num')
    await expect(codeEl).toHaveText(/^[A-Z0-9-]{6,14}$/, { timeout: 20_000 })
    codes[cls] = (await codeEl.innerText()).trim()
  }
  await look('מנהלת', 'כניסה לתלמידים, אחרי יצירת הקוד של ה׳2', page.locator('main'), true)

  // שתי מורות: רחל לה׳1, יוסי לה׳2. כל אחת מקבלת קישור
  const invite = async (email: string, cls: string) => {
    await school.getByRole('tab', { name: 'מורות ומורים' }).click()
    await page.getByRole('textbox', { name: 'אימייל של המורה' }).fill(email)
    await page.getByRole('combobox', { name: 'כיתה' }).selectOption({ label: cls })
    await page.getByRole('button', { name: 'יצירת הזמנה' }).click()
    const href = await page.getByRole('link', { name: /#\/team\// }).getAttribute('href', { timeout: 20_000 })
    return href!.replace('https://localhost', '')
  }
  const rachelMail = `rachel-${uniq()}@example.com`, yossiMail = `yossi-${uniq()}@example.com`
  const rachelUrl = await invite(rachelMail, 'ה׳1')
  const yossiUrl = await invite(yossiMail, 'ה׳2')

  /* ================= יום 1, שני: שיעור בזום ================= */
  clock.day = 1
  const rachel = track('רחל (מורה ה׳1, מחשב)', await device('desktop'))
  await teacherJoins(rachel.page, rachelUrl, rachelMail)
  await teacherScreen('רחל', rachel.page, cid)
  await look('רחל', 'מסך המורה בפעם הראשונה', rachel.page, true)
  const yossi = track('יוסי (מורה ה׳2, טלפון)', await device('phone'))
  await teacherJoins(yossi.page, yossiUrl, yossiMail)
  await teacherScreen('יוסי', yossi.page, cid)

  // בתחילת השיעור רחל שולחת בזום את קוד הכיתה. נועה בטלפון שלה
  const kidPhone = async (who: string, cls: string, pick: string) => {
    const d = track(who, await device('phone'))
    await d.page.goto(`/#/claim/${slug}`)
    await d.page.getByRole('textbox', { name: 'קוד הכיתה מהמורה' }).fill(codes[cls])
    await d.page.getByRole('button', { name: 'המשך' }).click()
    const names = d.page.getByRole('group', { name: new RegExp(`כיתה ${cls}: מי אתם\\?`) })
    await expect(names.getByRole('radio').first()).toBeVisible({ timeout: 30_000 })
    return { d, names, pick: async () => {
      await names.getByRole('radio', { name: pick, exact: true }).check()
      await d.page.getByRole('button', { name: 'זה אני' }).click()
      await d.page.getByRole('button', { name: 'כן, זה השם שלי' }).click()
      await expect(d.page.getByRole('heading', { name: `ברוכים הבאים, ${pick}!` })).toBeVisible({ timeout: 30_000 })
    } }
  }
  const noa = await kidPhone('נועה (ה׳1)', 'ה׳1', 'נועה כהן')
  await look('נועה', 'רשימת השמות בכיתה ה׳1 (24 שמות)', noa.d.page.locator('main'), true)
  await noa.pick()
  await look('נועה', 'אחרי "זה אני"', noa.d.page.locator('main'), true)

  // עידו לוחץ בטעות על "עמית לוי" (השורה ליד "עידו לוי"). עמית לוי, כמה דקות אחר כך, לא מוצא את עצמו
  const ido = await kidPhone('עידו (ה׳1, בחר שם לא נכון)', 'ה׳1', 'עמית לוי')
  await ido.pick()
  moment('עידו', 'בחר בטעות "עמית לוי" ונכנס כעמית')
  const amit = await kidPhone('עמית לוי (ה׳1)', 'ה׳1', 'עמית לוי')
  moment('עמית', `"עמית לוי" ברשימה: ${await amit.names.getByRole('radio', { name: 'עמית לוי', exact: true }).count() ? 'כן' : 'לא'}`)
  await look('עמית', 'מחפש את השם שלו ולא מוצא', amit.d.page.locator('main'), true)

  // שאר הכיתות נכנסות מהבית (הקהל): 20 מה׳1, 22 מה׳2. בה׳1 נשארים בחוץ: עידו כהן, עידו לוי (עידו נכנס בטעות כעמית), שירה לוי
  const left1 = roster('ה׳1').map((r) => r.name).filter((n) => !['נועה כהן', 'עמית לוי', 'עידו כהן', 'עידו לוי', 'שירה לוי'].includes(n))
  const left2 = roster('ה׳2').map((r) => r.name).filter((n) => !['רועי כהן', 'טליה לוי'].includes(n))
  const crowd: Kid[] = []
  const claimed = await inWaves(left1.length + left2.length, 8, (i) => i < left1.length
    ? claimStudent(c, codes['ה׳1'], left1[i], homeIp(i)) : claimStudent(c, codes['ה׳2'], left2[i - left1.length], homeIp(i)))
  for (const k of claimed) if ('profile' in k) crowd.push(k)
  const failed = claimed.filter((k) => 'error' in k).map((k) => (k as { error: string }).error)
  moment('קהל', `${crowd.length} תלמידים נכנסו עם קוד הכיתה מהבית${failed.length ? `; נכשלו ${failed.length}: ${[...new Set(failed)].join(', ')}` : ''}`)
  expect(failed).toEqual([])

  // רחל מסמנת: "כולם נכחו", ומורידה את שני מי שלא היו בזום
  await markClass('רחל', rachel.page, ['שירה לוי', 'הדר כהן'])
  await look('רחל', 'מסך המורה אחרי הסימון', rachel.page, true)
  moment('מערכת', `סימוני מורה היום (מאושרים): ${await marksToday(c)}`)
  // יוסי בטלפון, בהפסקה: אותו דבר
  await markClass('יוסי', yossi.page, ['רועי כהן'])
  await look('יוסי', 'מסך המורה בטלפון אחרי הסימון', yossi.page, true)
  moment('מערכת', `סימוני מורה היום אחרי שתי הכיתות: ${await marksToday(c)}`)

  // אחרי השיעור התלמידים מדווחים בעצמם: מעשה טוב בבית (מיד) והגשת משימה (באישור)
  const r1 = await inWaves(crowd.length, 10, (i) => reportKid(c, crowd[i], 'מעשה טוב בבית'))
  const r2 = await inWaves(crowd.length, 10, (i) => reportKid(c, crowd[i], 'הגשת משימה או חידון'))
  moment('קהל', `מעשה טוב ${r1.filter((x) => x === 'accepted').length}/${r1.length}, הגשת משימה ${r2.filter((x) => x === 'accepted').length}/${r2.length}`)
  // תלמיד מנסה לדווח בעצמו על השיעור (המשימה בסימון מורה)
  const self = await reportKid(c, crowd[0], TASK_TEACHER)
  moment('קהל', `${crowd[0].alias} מדווח בעצמו על "${TASK_TEACHER}": ${self}`)
  // מי מאשר את ההגשות? המורה (מסך המורה), או רק המנהלת?
  await rachel.page.reload()
  await look('רחל', 'מסך המורה: האם רואים את ההגשות שמחכות לאישור?', rachel.page)
  const pend = await sql<{ n: number }>(`select count(*)::int as n from submissions where campaign_id = $1 and status = 'PENDING'`, [c.cid])
  moment('מערכת', `${pend[0].n} הגשות מחכות לאישור. במסך המורה: ${await rachel.page.getByRole('button', { name: /^אישור הדיווח של / }).count()} כפתורי אישור`)

  // נועה רואה את הנקודות שלה ואת הלוח של הכיתות
  await noa.d.page.getByRole('link', { name: 'לקמפיין' }).click()
  await expect(noa.d.page.getByText('נועה כהן').first()).toBeVisible({ timeout: 30_000 })
  await look('נועה', 'דף הקמפיין אחרי הסימון של המורה', noa.d.page.locator('main'), true)
  // בכרטיס של השיעור יש "עשיתי!", אף שהמשימה בסימון מורה. נועה לוחצת: מה היא רואה?
  await attempt('נועה', `לוחצת "עשיתי!" על "${TASK_TEACHER}" (המשימה בסימון מורה)`, noa.d.page, async () => {
    await noa.d.page.getByRole('button', { name: `עשיתי! דיווח על ${TASK_TEACHER}` }).click()
    await noa.d.page.waitForTimeout(2500)
    moment('נועה', `אחרי הלחיצה: חלון "${(await noa.d.page.getByRole('dialog').first().innerText().catch(() => '(אין)')).replace(/\s+/g, ' ').slice(0, 200)}"; הודעות: ${(await toasts(noa.d.page).allInnerTexts()).join(' | ') || '(אין)'}`)
    await look('נועה', `אחרי "עשיתי!" על ${TASK_TEACHER}`, noa.d.page, true)
    const mine = await sql<{ status: string; n: number }>(`select s.status, count(*)::int as n from submissions s join missions m on m.id = s.mission_id
      join participant_profiles p on p.id = s.profile_id where p.campaign_id = $1 and p.alias = 'נועה כהן' and m.title = $2 group by 1`, [c.cid, TASK_TEACHER])
    moment('מערכת', `הדיווחים של נועה כהן על "${TASK_TEACHER}" במסד: ${mine.map((x) => `${x.status} ${x.n}`).join(', ')}`)
    await look('נועה', `הכרטיס "${TASK_TEACHER}" אחרי הלחיצה`, noa.d.page.getByRole('article').filter({ has: noa.d.page.getByRole('heading', { name: TASK_TEACHER }) }).first())
    const close = noa.d.page.getByRole('dialog').getByRole('button', { name: /^(מעולה|אחר כך|סגירה)$/ }).first()
    if (await close.isVisible().catch(() => false)) await close.click()
  })
  moment('מערכת', `הנקודות לפי כיתה: ${await classTotals(c)}`)

  // המנהלת: מה רואים בדשבורד ב"נוכחות לפי כיתה"?
  await freshDashboard(page, dashboard)
  await look('מנהלת', 'הדשבורד אחרי יום ראשון', page.locator('main'))

  /* ================= יום 2, שלישי: נועה החליפה טלפון; עמית מבקש עזרה ================= */
  clock.day = 2
  await passDays(c, 1)
  await noa.d.context.close()
  const noa2 = track('נועה (טלפון חדש)', await device('phone'))
  await noa2.page.goto(`/#/claim/${slug}?code=${codes['ה׳1']}`)
  await noa2.page.getByRole('button', { name: 'המשך' }).click()
  await noa2.page.waitForTimeout(1500)
  const noaListed = await noa2.page.getByRole('radio', { name: 'נועה כהן', exact: true }).count()
  moment('נועה', `בטלפון החדש, עם קוד הכיתה: "נועה כהן" ${noaListed ? 'ברשימה' : 'לא ברשימה'}`)
  await look('נועה', 'טלפון חדש, קוד הכיתה', noa2.page.locator('main'), true)
  // היא מנסה "כניסה למשתתפים" בדף הקמפיין: יש לה קוד שחזור?
  await noa2.page.goto(campaign)
  await attempt('נועה', 'בדף הקמפיין: "כניסה למשתתפים" ← "יש לי קוד שחזור"', noa2.page, async () => {
    await noa2.page.getByRole('button', { name: 'כניסה למשתתפים' }).click()
    await noa2.page.getByRole('dialog', { name: 'מי משתתף?' }).getByRole('button', { name: 'יש לי קוד שחזור' }).click()
    await look('נועה', 'מסך השחזור (קוד לא קיבלה אף פעם)', noa2.page.getByRole('dialog').first(), true)
  })
  // רחל: האם יש לה כלי לעזור לנועה או לעמית?
  await rachel.page.reload()
  await look('רחל', 'מסך המורה ביום 2: עמית ונועה מבקשים עזרה', rachel.page)
  // המנהלת: "כניסה לתלמידים". כרטיסים "למי שעוד לא נכנס" לא יכללו את נועה ואת עמית (הם "נכנסו")
  await page.goto(`${dashboard}/people`); await page.reload(); await skipTour(page)
  await page.getByRole('tablist', { name: 'משתתפים וקבוצות' }).getByRole('tab', { name: 'בית ספר' }).click()
  await school.getByRole('tab', { name: 'כניסה לתלמידים' }).click()
  const sel = page.getByRole('combobox', { name: 'כיתה' })
  await sel.selectOption({ value: await sel.locator('option', { hasText: 'ה׳1' }).getAttribute('value') ?? '' })
  moment('מנהלת', `בבחירת הכיתה: "${(await sel.locator('option', { hasText: 'ה׳1' }).innerText()).trim()}"`)
  await look('מנהלת', 'כניסה לתלמידים, ה׳1, ביום 2', page.locator('main'), true)
  // עמית לוי עדיין בחוץ. בכיתה יש עוד שם פנוי? (עידו לוי, השם של מי שתפס את עמית)
  const still = await classList(c, codes['ה׳1'], homeIp(300))
  moment('מערכת', `השמות הפנויים בה׳1 ביום 2: ${'error' in still ? still.error : still.names.map((n) => n.alias).join(', ')}`)

  // רחל מסמנת שוב (יום חדש)
  await markClass('רחל', rachel.page, ['שירה לוי'])
  moment('מערכת', `סימוני מורה היום: ${await marksToday(c)}`)

  /* ================= יום 3, רביעי, וסוף השבוע ================= */
  clock.day = 3
  await passDays(c, 1)
  await markClass('יוסי', yossi.page, [])
  const r3 = await inWaves(crowd.length, 10, (i) => reportKid(c, crowd[i], 'מעשה טוב בבית'))
  moment('קהל', `ביום 3: מעשה טוב ${r3.filter((x) => x === 'accepted').length}/${r3.length}`)
  // המנהלת: נוכחות לפי כיתה (הדוח של בית הספר)
  await attempt('מנהלת', 'פותחת "נוכחות לפי כיתה"', page, async () => {
    await page.goto(`${dashboard}/people`); await page.reload(); await skipTour(page)
    await page.getByRole('tablist', { name: 'משתתפים וקבוצות' }).getByRole('tab', { name: 'בית ספר' }).click()
    await page.getByRole('button', { name: /נוכחות לפי כיתה/ }).or(page.getByRole('link', { name: /נוכחות לפי כיתה/ })).first().click()
    await page.waitForTimeout(2000)
    await look('מנהלת', 'נוכחות לפי כיתה, אחרי 3 ימים', page.locator('main'), true)
  })
  // הלוח שהתלמידים רואים: 5 כיתות, שלוש מהן ריקות (מהאשף)
  const guest = track('הורה (אורח)', await device('phone'))
  await open(guest.page, campaign)
  await guest.page.getByRole('region', { name: 'מה קורה עכשיו' }).waitFor({ timeout: 30_000 }).catch(() => {})
  await look('הורה', 'דף הקמפיין אצל הורה ביום 3', guest.page.locator('main'), true)
  moment('מערכת', `הנקודות לפי כיתה ביום 3: ${await classTotals(c)}`)
  const amitRows = await profilesNamed(slug, 'עמית לוי')
  moment('מערכת', `"עמית לוי" במסד: ${amitRows.length} פרופיל(ים); מי שמחובר אליו הוא עידו`)
  moment('מערכת', `סירובים מהשרת: ${refusals(await serverLog(), T0)}`)
})

/* ============ תקלה שהסימולציה הראתה (F-SCH-01), ותוקנה ============ */

test('51b: תלמידה שהחליפה טלפון יכולה לחזור לפרופיל שלה דרך קוד הכיתה', async ({ page, device }, info) => {
  test.skip(process.env.GM_DAY_SIM !== '1', 'חלק מהסימולציה: רק כש-GM_DAY_SIM=1')
  test.skip((info.project.use.viewport?.width ?? 0) < 1000, 'רץ פעם אחת, בפרויקט של המחשב')
  test.setTimeout(240_000)
  clock.tag = 'school-b'
  await signUp(page)
  await page.getByRole('button', { name: 'בית ספר' }).click()
  await page.getByRole('button', { name: /משניות, דף יומי/ }).click()
  await page.getByRole('button', { name: /קבוצות מתחרות/ }).click()
  await page.getByRole('button', { name: /יומיים/ }).click()
  await page.getByRole('textbox', { name: 'שם הקמפיין' }).fill(`כיתה ${uniq().slice(0, 4)}`)
  await page.getByRole('button', { name: 'פתיחת הקמפיין' }).click()
  await expect(page.getByRole('heading', { name: 'הקמפיין שלכם מוכן!' })).toBeVisible({ timeout: 40_000 })
  const dashboard = '/' + (await page.getByRole('link', { name: 'כניסה לניהול הקמפיין' }).getAttribute('href'))
  const slug = (await page.getByRole('link', { name: 'צפייה בדף הקמפיין' }).getAttribute('href'))!.replace('#/c/', '')
  await activate(page, dashboard)
  await page.goto(`${dashboard}/people`); await skipTour(page)
  await page.getByRole('tablist', { name: 'משתתפים וקבוצות' }).getByRole('tab', { name: 'בית ספר' }).click()
  const school = page.getByRole('tablist', { name: 'בית ספר' })
  await school.getByRole('tab', { name: 'ייבוא תלמידים' }).click()
  await page.locator('input[type=file]').setInputFiles({ name: 's.csv', mimeType: 'text/csv', buffer: Buffer.from('כיתה,שם\nו׳1,נועה כהן\nו׳1,איתי לוי\n') })
  await page.getByRole('button', { name: 'בדיקה מול הקמפיין' }).click()
  await page.getByRole('button', { name: 'ייבוא 2 תלמידים' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'הייבוא הושלם' }).first()).toBeVisible({ timeout: 30_000 })
  await school.getByRole('tab', { name: 'כניסה לתלמידים' }).click()
  await page.getByRole('button', { name: 'יצירת קוד כיתה' }).click()
  const codeEl = page.locator('.sch-code b.num')
  await expect(codeEl).toHaveText(/^[A-Z0-9-]{6,14}$/, { timeout: 20_000 })
  const code = (await codeEl.innerText()).trim()
  const enter = async () => {
    const d = await device('phone')
    await d.page.goto(`/#/claim/${slug}?code=${code}`)
    await d.page.getByRole('button', { name: 'המשך' }).click()
    return d
  }
  const first = await enter()
  await first.page.getByRole('radio', { name: 'נועה כהן' }).check()
  await first.page.getByRole('button', { name: 'זה אני' }).click()
  await first.page.getByRole('button', { name: 'כן, זה השם שלי' }).click()
  await expect(first.page.getByRole('heading', { name: 'ברוכים הבאים, נועה כהן!' })).toBeVisible({ timeout: 30_000 })
  await expect(first.page.getByRole('button', { name: 'להציג את הקוד' })).toBeVisible() // הקוד מוצג גם בכניסה עם קוד כיתה
  // טלפון חדש, בלי הקוד: השם כבר לא ברשימה, והמנהלת נותנת קישור חזרה אישי
  const second = await enter()
  await expect(second.page.getByRole('radio', { name: 'איתי לוי' })).toBeVisible({ timeout: 30_000 })
  await expect(second.page.getByRole('radio', { name: 'נועה כהן' })).toHaveCount(0)
  await page.getByRole('tab', { name: 'משתתפים', exact: true }).click()
  await page.getByRole('button', { name: /^ניהול נועה כהן/ }).click()
  await page.getByRole('button', { name: 'קישור חזרה לטלפון חדש' }).click()
  const wa = await page.getByRole('dialog').getByRole('link', { name: 'שליחה ב-WhatsApp' }).getAttribute('href', { timeout: 20_000 })
  const back = /#\/claim\/\S+/.exec(decodeURIComponent(wa ?? ''))?.[0]
  expect(back, 'קישור חזרה').toBeTruthy()
  await second.page.goto(`/${back}`)
  await second.page.reload()
  await expect(second.page.getByRole('heading', { name: 'ברוכים הבאים, נועה כהן!' })).toBeVisible({ timeout: 30_000 })
})
