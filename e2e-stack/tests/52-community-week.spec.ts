import type { Page } from '@playwright/test'
import { test, expect, sql } from '../fixtures'
import { activate, joinAndReport, NAME_BOX, signUp, skipTour, uniq } from '../flows'
import { closeDone, publicFiles, report, toasts } from '../flows-1a'
import { dumpTracked, freshDashboard, markStart, open, track } from '../flows-1b'
import { asIfPaid, closeCrowd, crowdCampaign, enrollKid, inWaves, passDays, reportKid, type CrowdCampaign, type Kid } from '../crowd'
import { attempt, clock, logExpected, look, moment, refusals } from '../sim'

/**
 * סבב 2, פריט 4ב: "יום בחיי קמפיין" בקהילה (בית כנסת). מבוגרים ומשפחות, בלי קבוצות ובלי תחרות, יעד משותף אחד
 * (המודל "תהילים בימי מלחמה" שהאשף בוחר ל"קהילה" + "תהילים ותפילה"), כמה ימים בשעון מואץ.
 * מה שכבר הוכח בבדיקה 50 (הצטרפות בעומס, מגבלה יומית, אישור הכול, סוף הקמפיין) לא נבדק כאן שוב.
 * כאן: רכזת שעובדת רק מהטלפון, סבא בטלפון קטן, טלפון אחד למשפחה, מי שגמר ספר תהילים שלם, "מבצע תהילים",
 * שמות מלאים (כולם מכירים), המסך בבית הכנסת, והאם היעד המשותף סופר את מה שהקהילה עשתה.
 * בדפדפן: הרכזת (טלפון), המסך בבית הכנסת (מחשב), סבא משה (טלפון 320), אבא לוי (טלפון של המשפחה), רבקה (טלפון).
 * שאר הקהילה ("הקהל") מצטרפת ומדווחת דרך אותן קריאות שהאפליקציה שולחת (crowd.ts).
 * מה נכתב למסד הזמני של הג'וב, ורק לקמפיין של הבדיקה: תוצאה של רכישת חבילה, ומעבר הימים (passDays).
 * רצה רק כש-GM_DAY_SIM=1.
 */
test.use({ actionTimeout: 30_000, navigationTimeout: 60_000 })
test.beforeEach(() => { markStart(); clock.day = 0; clock.tag = 'community' })
test.afterEach(async ({ serverLog }, info) => {
  logExpected(info)
  await closeCrowd()
  await dumpTracked(info.status !== info.expectedStatus, serverLog)
})

const CHAPTER = 'פרק תהילים', BOOK = 'ספר תהילים שלם', DEED = 'תפילה או מעשה טוב לזכות חייל'
const ADULTS = ['אברהם', 'שרה', 'יצחק', 'רבקה', 'יעקב', 'רחל', 'לאה', 'יוסף', 'מרים', 'אהרן', 'חנה', 'שמואל', 'דבורה', 'אליהו', 'אסתר', 'מרדכי', 'רות', 'נחום']
const SURN = ['כהן', 'לוי', 'מזרחי', 'פרץ', 'ביטון', 'אזולאי']
const adult = (i: number) => `${ADULTS[i % ADULTS.length]} ${SURN[(i >> 1) % SURN.length]} ${i + 1}`
const homeIp = (i: number) => `198.18.${80 + (i >> 8)}.${(i & 255) || 1}`

/** מה המסד אומר על היעד: כמה דיווחים מאושרים, כמה מהם "פרק תהילים", כמה ספרים שלמים, וכמה נקודות */
async function goalFacts(c: CrowdCampaign) {
  const [r] = await sql<{ approved: number; chapters: number; books: number; points: number; unit: string; target: number }>(`select
    (select count(*) from submissions where campaign_id = $1 and status = 'APPROVED')::int as approved,
    (select count(*) from submissions s join missions m on m.id = s.mission_id where s.campaign_id = $1 and s.status = 'APPROVED' and m.title = $3)::int as chapters,
    (select count(*) from submissions s join missions m on m.id = s.mission_id where s.campaign_id = $1 and s.status = 'APPROVED' and m.title = $4)::int as books,
    (select coalesce(sum(amount), 0) from gm_effective_score_ledger where run_id = $2)::int as points,
    (select goal_unit from campaigns where id = $1) as unit, (select goal_amount from campaigns where id = $1)::int as target`, [c.cid, c.run, CHAPTER, BOOK])
  // פרקים שנקראו ב"מבצע תהילים" (כפתור "קראתי"): טבלה נפרדת
  const [t] = await sql<{ n: number }>(`select count(*)::int as n from gm_r73_chapters where campaign_id = $1 and status = 'read'`, [c.cid]).catch(() => [{ n: -1 }])
  return `יעד "${r.target} ${r.unit}". במסד: ${r.approved} דיווחים מאושרים, מהם ${r.chapters} "${CHAPTER}" ו-${r.books} "${BOOK}" (= ${r.chapters + r.books * 150} פרקים בפועל), ועוד ${t.n} פרקים שנקראו ב"מבצע תהילים"; ${r.points} נקודות`
}

/** מה כתוב על היעד בדף (הטקסט של האזור שמכיל "מתוך") */
async function goalOnPage(p: Page) {
  const t = await p.locator('body').innerText().catch(() => '')
  return t.split('\n').map((l) => l.trim()).filter((l) => /\d[\d,]*\s*מתוך\s*\d|הושג עד כה|מהיעד/.test(l)).slice(0, 4).join(' | ') || '(אין בדף שורה של התקדמות ליעד)'
}

test('יום בחיי קמפיין: קהילה, מבוגרים ומשפחות, יעד משותף, כמה ימים', async ({ page, device, serverLog }, info) => {
  test.skip(process.env.GM_DAY_SIM !== '1', 'סימולציה ארוכה: רק כש-GM_DAY_SIM=1')
  test.skip((info.project.use.viewport?.width ?? 0) < 1000, 'מסע מרובה מכשירים: רץ פעם אחת, בפרויקט של המחשב')
  test.skip(!process.env.CI, 'כותב למסד (רכישה ושעון): רק במסד הזמני של GitHub Actions')
  test.setTimeout(12 * 60_000)
  const T0 = Date.now()

  /* ================= יום 0, מוצאי שבת: הרכזת פותחת קמפיין מהטלפון ================= */
  const yd = track('יהודית (רכזת הקהילה, טלפון)', await device('phone'))
  const y = yd.page
  await signUp(y)
  await y.getByRole('button', { name: 'קהילה' }).click()
  await y.getByRole('button', { name: /תהילים ותפילה/ }).click()
  await look('יהודית', 'האשף: "איך זה יתנהל?" אחרי "קהילה"', y.locator('main'))
  await y.getByRole('button', { name: /כולם יחד ליעד אחד/ }).click()
  await y.getByRole('button', { name: /3 ימים/ }).click()
  await look('יהודית', 'האשף, השלב האחרון (האם רואים את היעד שנבחר?)', y.locator('main'), true)
  const name = `קהילת נווה ${uniq().slice(0, 4)}: תהילים יחד`
  await y.getByRole('textbox', { name: 'שם הקמפיין' }).fill(name)
  await y.getByRole('button', { name: 'פתיחת הקמפיין' }).click()
  await expect(y.getByRole('heading', { name: 'הקמפיין שלכם מוכן!' })).toBeVisible({ timeout: 40_000 })
  await look('יהודית', 'הקמפיין מוכן', y.locator('main'))
  const dashboard = '/' + (await y.getByRole('link', { name: 'כניסה לניהול הקמפיין' }).getAttribute('href'))
  const campaign = '/' + (await y.getByRole('link', { name: 'צפייה בדף הקמפיין' }).getAttribute('href'))
  const slug = campaign.replace('/#/c/', '')
  await activate(y, dashboard)
  const c = await crowdCampaign(slug)
  const rules = await sql<{ title: string; repeat_mode: string; daily_limit: number | null; verify_mode: string; points: number }>(
    `select title, repeat_mode, daily_limit, verify_mode, points_per_step as points from missions where campaign_id = $1 order by created_at`, [c.cid])
  moment('יהודית', `קמפיין "${name}" פעיל, ${Object.keys(c.groups).length} קבוצות. משימות: ${rules.map((r) => `${r.title} (${r.points} נק', ${r.repeat_mode}${r.daily_limit ? ` ${r.daily_limit} ביום` : ''}, ${r.verify_mode})`).join(' | ')}`)
  moment('מערכת', await goalFacts(c))
  await look('יהודית', 'הדשבורד בטלפון אחרי ההפעלה', y.locator('main'), true)
  // הקהילה גדולה מ-10: החבילה הרגילה (אין ספק תשלום מקומי; בדיקה 50 כבר עברה את רגע השדרוג)
  await asIfPaid(c, 60, 7)
  moment('מערכת', 'החבילה הרגילה נקנתה (במסד הזמני: 60 משתתפים, 7 ימים)')

  // יהודית רוצה שהפרקים יחולקו: "מבצע תהילים" בתוספות
  await attempt('יהודית', 'הדלקת "מבצע תהילים" בתוספות, מהטלפון', y, async () => {
    await y.goto(`${dashboard}/features`); await y.reload(); await skipTour(y)
    const all = y.getByRole('tab', { name: 'כל התוספות' })
    if (await all.isVisible().catch(() => false) && (await all.getAttribute('aria-selected')) !== 'true') await all.click()
    const sw = y.getByRole('switch', { name: 'מבצע תהילים פעיל' }).or(y.getByRole('switch', { name: 'מבצע תהילים' })).first()
    await sw.scrollIntoViewIfNeeded()
    await look('יהודית', 'כרטיס "מבצע תהילים" לפני ההדלקה', y.locator('#ftc-tehillim, #ft-th').first().or(y.locator('main')).first())
    await sw.click()
    await expect(sw).toBeChecked({ timeout: 15_000 })
  })
  // בקהילה כולם מכירים: שמות מלאים בדף
  await attempt('יהודית', 'שמות מלאים בדף הקמפיין (פרטיות והרשאות), מהטלפון', y, async () => {
    await y.goto(`${dashboard}/people`); await y.reload(); await skipTour(y)
    await y.getByRole('tab', { name: 'פרטיות והרשאות' }).click()
    await y.getByRole('group', { name: 'תצוגת שמות' }).getByRole('button', { name: 'שם מלא' }).click()
    await expect(toasts(y).filter({ hasText: 'הגדרת הפרטיות נשמרה' })).toBeVisible()
  })

  // המסך בבית הכנסת (מחשב מחובר למסך)
  track('המסך בבית הכנסת', page)
  await page.goto(`${campaign}/tv`)
  await page.waitForTimeout(3000)
  await look('המסך', 'המסך בבית הכנסת, לפני שמישהו הצטרף', page, true)

  /* ================= יום 1, ראשון ================= */
  clock.day = 1
  // סבא משה, טלפון ישן וקטן (320), מקבל את הקישור בוואטסאפ
  const moshe = track('סבא משה (טלפון 320)', await device('phone'))
  await moshe.page.setViewportSize({ width: 320, height: 640 })
  await moshe.page.goto(campaign)
  await look('סבא משה', 'דף הקמפיין בטלפון קטן', moshe.page.locator('main'), true)
  await moshe.page.getByRole('button', { name: `עשיתי! דיווח על ${CHAPTER}` }).click()
  const dlg = moshe.page.getByRole('dialog', { name: 'מי משתתף?' })
  await look('סבא משה', 'חלון ההצטרפות בטלפון קטן', dlg, true)
  await dlg.getByRole('textbox', { name: NAME_BOX }).fill('משה פרידמן')
  await dlg.getByRole('button', { name: 'יצירת פרופיל' }).click()
  const ready = moshe.page.getByRole('dialog', { name: 'הפרופיל מוכן' })
  await expect(ready).toBeVisible({ timeout: 30_000 })
  await look('סבא משה', '"הפרופיל מוכן" בטלפון קטן', ready, true)
  await ready.getByRole('button', { name: 'המשך' }).click()
  await closeDone(moshe.page)
  // הוא אמר חמישה פרקים: אחד כבר דווח, וארבעה הנוספים יחד
  const t5 = Date.now()
  await moshe.page.getByRole('button', { name: `דיווח על כמה יחד: ${CHAPTER}` }).click()
  const plus = moshe.page.getByRole('button', { name: 'אחד יותר' })
  await plus.click(); await plus.click()
  await moshe.page.getByRole('button', { name: /^לדווח על 4/ }).click()
  await expect(moshe.page.getByRole('button', { name: /^לדווח על 4/ })).toHaveCount(0, { timeout: 30_000 })
  await closeDone(moshe.page)
  moment('סבא משה', `דיווח על 5 פרקים: ארבעה נוספים יחד, ${Math.round((Date.now() - t5) / 1000)} שניות לארבעת האחרונים`)
  await look('סבא משה', 'כרטיס "פרק תהילים" אחרי 5 דיווחים', moshe.page.getByRole('article').filter({ has: moshe.page.getByRole('heading', { name: CHAPTER }) }).first())
  // מבצע תהילים בדף (אם הודלק): פרק לקריאה ו"קראתי"
  await attempt('סבא משה', 'מבצע תהילים: מקבל פרק וקורא', moshe.page, async () => {
    const th = moshe.page.getByRole('region', { name: '📖 מבצע תהילים' })
    await th.scrollIntoViewIfNeeded()
    await look('סבא משה', 'מבצע תהילים בדף', th, true)
    const take = th.getByRole('button', { name: /פרק|לקבל|קריאה/ }).first()
    await take.click()
    await moshe.page.getByRole('button', { name: /קראתי/ }).first().click({ timeout: 15_000 })
    await moshe.page.waitForTimeout(1500)
    await look('סבא משה', 'אחרי "קראתי"', th)
  })
  const [mo] = await sql<{ reports: number; points: number }>(`select (select count(*) from submissions s where s.profile_id = p.id)::int as reports,
    (select coalesce(sum(amount), 0) from gm_effective_score_ledger l where l.profile_id = p.id)::int as points from participant_profiles p where p.campaign_id = $1 and p.alias = 'משה פרידמן'`, [c.cid])
  moment('מערכת', `סבא משה אחרי 5 דיווחים ו"קראתי" אחד במבצע תהילים: ${mo?.reports} דיווחים, ${mo?.points} נקודות. ${await goalFacts(c)}`)

  // משפחת לוי: טלפון אחד. אבא מצטרף, ואחר כך מוסיף את דוד (בן 9) באותו טלפון
  const levi = track('אבא לוי (טלפון המשפחה)', await device('phone'))
  await joinAndReport(levi.page, campaign, CHAPTER, 'אליעזר לוי')
  await closeDone(levi.page)
  await attempt('אבא לוי', 'מוסיף את דוד באותו טלפון ("משתתף נוסף")', levi.page, async () => {
    await levi.page.getByRole('button', { name: /משתתף נוסף/ }).first().click()
    const d2 = levi.page.getByRole('dialog', { name: 'מי משתתף?' })
    await look('אבא לוי', 'חלון "משתתף נוסף"', d2.or(levi.page.getByRole('dialog').first()).first(), true)
    await d2.getByRole('textbox', { name: NAME_BOX }).fill('דוד לוי')
    await d2.getByRole('button', { name: 'יצירת פרופיל' }).click()
    const r2 = levi.page.getByRole('dialog', { name: 'הפרופיל מוכן' })
    await expect(r2).toBeVisible({ timeout: 30_000 })
    await r2.getByRole('button', { name: 'המשך' }).click()
    await closeDone(levi.page)
    await report(levi.page, CHAPTER)
  })
  await look('אבא לוי', 'הדף עם שני פרופילים בטלפון (מי מדווח עכשיו?)', levi.page.locator('main'), true)
  const leviRows = await sql<{ alias: string; n: number }>(`select p.alias, count(s.id)::int as n from participant_profiles p left join submissions s on s.profile_id = p.id
    where p.campaign_id = $1 and p.alias in ('אליעזר לוי', 'דוד לוי') group by p.alias order by p.alias`, [c.cid])
  moment('מערכת', `הדיווחים בטלפון של משפחת לוי: ${leviRows.map((r) => `${r.alias} ${r.n}`).join(', ') || '(אין)'}`)

  // רבקה גמרה ספר תהילים שלם בשבת, ומדווחת במוצאי שבת
  const rivka = track('רבקה (גמרה ספר שלם)', await device('phone'))
  await joinAndReport(rivka.page, campaign, BOOK, 'רבקה שטרן')
  await rivka.page.waitForTimeout(1200)
  moment('רבקה', `אחרי הדיווח על ספר שלם: ${(await rivka.page.getByRole('dialog').first().innerText().catch(() => '(אין חלון)')).replace(/\s+/g, ' ').slice(0, 200)}`)
  await closeDone(rivka.page)

  // שאר הקהילה מהבית: 36 מבוגרים. כל אחד חמישה פרקים ותפילה אחת לזכות חייל
  const crowd: Kid[] = []
  const got = await inWaves(36, 8, (i) => enrollKid(c, adult(i), '', homeIp(i)))
  for (const k of got) if ('profile' in k) crowd.push(k)
  expect(got.filter((k) => 'error' in k).map((k) => (k as { error: string }).error)).toEqual([])
  let ok = 0
  for (let r = 0; r < 5; r++) ok += (await inWaves(crowd.length, 12, (i) => reportKid(c, crowd[i], CHAPTER))).filter((x) => x === 'accepted').length
  const deeds = await inWaves(crowd.length, 12, (i) => reportKid(c, crowd[i], DEED))
  moment('קהל', `${crowd.length} מבוגרים הצטרפו. "${CHAPTER}": ${ok}/${crowd.length * 5} התקבלו; "${DEED}": ${deeds.filter((x) => x === 'accepted').length}/${deeds.length}`)

  // יהודית מאשרת את הספר של רבקה, מהטלפון
  await attempt('יהודית', `אישור "${BOOK}" של רבקה מהטלפון`, y, async () => {
    await freshDashboard(y, dashboard)
    await look('יהודית', 'הדשבורד בטלפון עם דיווח שמחכה', y.locator('main'), true)
    await y.getByRole('button', { name: 'אישור הדיווח של רבקה שטרן' }).first().click()
    await expect(y.getByRole('button', { name: 'אישור הדיווח של רבקה שטרן' })).toHaveCount(0)
  })
  moment('מערכת', `סוף יום 1: ${await goalFacts(c)}`)
  await open(rivka.page, campaign)
  await rivka.page.waitForTimeout(2000)
  moment('רבקה', `מה כתוב על היעד בדף: ${await goalOnPage(rivka.page)}`)
  await look('רבקה', 'דף הקמפיין בסוף יום 1 (היעד)', rivka.page.locator('main'), true)
  await page.reload(); await page.waitForTimeout(3000)
  await look('המסך', 'המסך בבית הכנסת בסוף יום 1', page, true)

  /* ================= יום 2, שני: יום תפילה מיוחד ================= */
  clock.day = 2
  await passDays(c, 1)
  let ok2 = 0
  for (let r = 0; r < 10; r++) ok2 += (await inWaves(20, 10, (i) => reportKid(c, crowd[i], CHAPTER))).filter((x) => x === 'accepted').length
  moment('קהל', `יום תפילה: 20 מבוגרים, 10 פרקים כל אחד: ${ok2}/200 התקבלו`)
  await open(moshe.page, campaign)
  for (let i = 0; i < 3; i++) await report(moshe.page, CHAPTER)
  moment('מערכת', `סוף יום 2: ${await goalFacts(c)}`)
  // יהודית רואה שהיעד (10,000) רחוק, ורוצה להוריד אותו ל-1,500
  await attempt('יהודית', 'הורדת היעד מהטלפון (הגדרות)', y, async () => {
    await y.goto(`${dashboard}/settings`); await y.reload(); await skipTour(y)
    await y.getByRole('tab', { name: 'כללים ותאריכים' }).click()
    const target = y.getByLabel('כמה', { exact: true })
    await target.scrollIntoViewIfNeeded()
    await look('יהודית', 'הגדרות: היעד המשותף', y.locator('section').filter({ hasText: 'יעד משותף' }).first(), true)
    await expect(target).toBeEnabled({ timeout: 5_000 })
    await target.fill('1500')
  })
  // מי שגמר עוד ספר: האם אפשר לדווח שוב היום? (פעם ביום)
  await open(rivka.page, campaign)
  await look('רבקה', `כרטיס "${BOOK}" ביום 2`, rivka.page.getByRole('article').filter({ has: rivka.page.getByRole('heading', { name: BOOK }) }).first())

  /* ================= יום 3, שלישי, וסוף ================= */
  clock.day = 3
  await passDays(c, 1)
  await inWaves(crowd.length, 12, (i) => reportKid(c, crowd[i], CHAPTER))
  await page.reload(); await page.waitForTimeout(3000)
  await look('המסך', 'המסך בבית הכנסת ביום 3', page, true)
  // הקמפיין נגמר (השבוע עבר)
  await passDays(c, 5)
  await open(moshe.page, campaign)
  const ended = await moshe.page.getByText('הקמפיין הסתיים').waitFor({ timeout: 180_000 }).then(() => true, () => false)
  moment('סבא משה', ended ? 'דף הקמפיין עבר לתוצאות' : 'אחרי 3 דקות, הדף עדיין לא מראה שהקמפיין הסתיים')
  await look('סבא משה', 'דף התוצאות בסוף', moshe.page.locator('main'), true)
  moment('סבא משה', `מה כתוב על היעד בסוף: ${await goalOnPage(moshe.page)}`)
  moment('מערכת', `בסוף: ${await goalFacts(c)}`)
  const pub = JSON.parse((await publicFiles(page.request, slug))[`snapshots-v2/${slug}.json`] || '{}') as { totals?: unknown; campaign?: { goal?: unknown; goal_unit?: unknown } }
  moment('מערכת', `בקובץ הציבורי: יעד ${JSON.stringify(pub.campaign?.goal)} ${JSON.stringify(pub.campaign?.goal_unit)}, totals ${JSON.stringify(pub.totals)}`)
  await freshDashboard(y, dashboard)
  await look('יהודית', 'הדשבורד בטלפון בסוף', y.locator('main'), true)
  moment('מערכת', `סירובים מהשרת: ${refusals(await serverLog(), T0)}`)
})
