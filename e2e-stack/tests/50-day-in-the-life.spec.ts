import { mkdirSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import type { Locator, Page } from '@playwright/test'
import { test, expect, sql } from '../fixtures'
import { activate, joinAndReport, NAME_BOX, signUp, skipTour, taskCard, uniq, wizard } from '../flows'
import { closeDone, profilesNamed, publicFiles, report, submissionsOf, toasts } from '../flows-1a'
import { dumpTracked, freshDashboard, markStart, open, track } from '../flows-1b'
import { asIfPaid, closeCrowd, crowdCampaign, enrollKid, inWaves, passDays, reportKid, type CrowdCampaign, type Kid } from '../crowd'

/**
 * סבב 2, פריט 3: "יום בחיי קמפיין". סניף של תנועת נוער: 80 ילדים, 4 שבטים, 3 מדריכים (ועוד אחת שמצטרפת באמצע), שבוע שלם
 * בשעון מואץ. האנשים שאת החוויה שלהם שופטים עובדים בדפדפן אמיתי: הרכזת (המנהלת), המדריכים, וכמה ילדים בטלפונים,
 * ביניהם ילד שבחר שבט לא נכון וילד שאיבד את הטלפון. שאר הילדים ("הקהל", crowd.ts) מצטרפים ומדווחים דרך אותן קריאות
 * ציבוריות שהאפליקציה שולחת, מרשת ה-WiFi של הסניף.
 *
 * מה נכתב למסד הזמני של הג'וב, ורק לקמפיין של הבדיקה: (1) תוצאה של רכישת חבילה (אין ספק תשלום מקומי), (2) מעבר הימים
 * (passDays). כל השאר בלחיצות על המסך.
 *
 * כל "רגע" נרשם ביומן ה-CI ([day …]) עם מה שהאדם ראה (עץ הנגישות, ובחלק מהרגעים צילום שמודפס כ-base64 עם GM_PRINT_SHOTS=1).
 * את השיפוט (האם ילד בן 10 או מדריך עסוק יבין מה לעשות) כותבים ב-docs/DAY_IN_THE_LIFE_HE.md, מתוך היומן הזה.
 * הבדיקה בודקת רק מה שחייב לעבוד כדי שהשבוע יתקדם; התקלות המוכחות בבדיקות נפרדות למטה, עם test.fail.
 *
 * רצה רק כש-GM_DAY_SIM=1 (בענף duet/5-r2-day, או ידנית), כי היא ארוכה.
 */
// בלי זמן קצוב ללחיצה, צעד שלא מוצא את הכפתור מחכה עד סוף הבדיקה (45 דקות). כאן: חצי דקה, ואז רואים מה היה במסך
test.use({ actionTimeout: 30_000, navigationTimeout: 60_000 })
test.beforeEach(() => markStart())
test.afterEach(async ({ serverLog }, info) => {
  // בדיקה שמסומנת test.fail: היכן בדיוק נכשלה, כדי לוודא שזו התקלה המתועדת ולא צעד שבור בדרך
  if (info.expectedStatus === 'failed') console.log(`[צפוי להיכשל: ${info.title}] ${info.status === 'failed' ? (info.error?.message ?? '').split('\n').slice(0, 4).join(' | ') : 'עבר!'}`)
  await closeCrowd()
  await dumpTracked(info.status !== info.expectedStatus, serverLog)
})

const SHOTS = new URL('../shots-out/', import.meta.url).pathname
let shotN = 0
let day = 0
/** רגע בציר הזמן: מי, מה קרה. נכנס ליומן ולהערות הבדיקה. */
function moment(who: string, what: string) {
  const line = `[day ${day}] ${who}: ${what}`
  test.info().annotations.push({ type: 'moment', description: line })
  console.log(line)
}
/** מה האדם רואה עכשיו: עץ הנגישות (קצר) ליומן, ולפי הצורך גם צילום. */
async function look(who: string, what: string, where: Page | Locator, shot = false) {
  const isPage = typeof (where as Page).goto === 'function'
  const page = isPage ? (where as Page) : (where as Locator).page()
  const loc = isPage ? page.locator('body') : (where as Locator)
  await page.waitForTimeout(400)
  const snap = await loc.ariaSnapshot({ timeout: 8_000 }).catch((e: Error) => `(${e.message.split('\n')[0]})`)
  console.log(`\n----- [look day ${day}] ${who}: ${what} (${page.url().replace('https://localhost', '')})\n${snap.slice(0, 5000)}\n-----`)
  if (shot) {
    mkdirSync(SHOTS, { recursive: true })
    const name = `${String(++shotN).padStart(2, '0')}-d${day}-${who.replace(/\s+/g, '_')}.png`
    await page.screenshot({ path: SHOTS + name, scale: 'css', fullPage: false }).catch(() => {})
    console.log(`[shot] ${name}: ${what}`)
  }
}
/** צעד שעוד לא בטוח שאפשר לעשות במסך: אם לא הצליח, זה עצמו ממצא (נרשם עם מה שהיה במסך) והסימולציה ממשיכה. */
async function attempt(who: string, what: string, page: Page, f: () => Promise<void>): Promise<boolean> {
  try { await f(); moment(who, `הצליח: ${what}`); return true } catch (e) {
    moment(who, `לא הצליח: ${what}: ${(e as Error).message.split('\n')[0].slice(0, 200)}`)
    await look(who, `אחרי שלא הצליח: ${what}`, page, true)
    return false
  }
}

const TRIBES = ['שבט האש', 'שבט המים', 'שבט הרוח', 'שבט האדמה'] as const
const BRANCH_WIFI = '198.18.50.1' // כל הילדים בפעולה מחוברים לאותה רשת של הסניף
const homeIp = (i: number) => `198.18.${60 + (i >> 8)}.${(i & 255) || 1}`
const kidName = (i: number) => `${['נועם', 'אורי', 'תמר', 'יעל', 'עומר', 'שירה', 'איתן', 'מאיה', 'דניאל', 'הילה'][i % 10]} ${String.fromCharCode(1488 + (i % 22))}. ${i + 1}`

/**
 * ילד בטלפון מנסה להצטרף מהדף (טעינה מחדש בכל ניסיון, כמו ילד שסוגר ופותח: במערכת המקומית בדיקת "אני לא רובוט" המדומה
 * לא נותנת אישור חדש בלי טעינה). מחזיר 'ok', או את הודעת השגיאה שהילד ראה.
 */
async function tryJoin(p: Page, campaign: string, who: string, group: string): Promise<string> {
  await open(p, campaign)
  await p.getByRole('button', { name: 'עשיתי! דיווח על הגעה לפעולת הסניף' }).click()
  const dlg = p.getByRole('dialog', { name: 'מי משתתף?' })
  await dlg.getByRole('textbox', { name: NAME_BOX }).fill(who)
  await dlg.getByRole('button', { name: group, exact: true }).click()
  await dlg.getByRole('button', { name: 'יצירת פרופיל' }).click()
  const ready = p.getByRole('dialog', { name: 'הפרופיל מוכן' }), err = dlg.getByRole('alert')
  await expect(ready.or(err).first()).toBeVisible({ timeout: 30_000 })
  if (await err.isVisible().catch(() => false)) return (await err.innerText()).trim()
  await ready.getByRole('button', { name: 'המשך' }).click()
  await closeDone(p)
  return 'ok'
}

/** הנקודות לפי שבט, מהמסד (ספר הנקודות, לפי השבט שבו הילד היה ברגע האישור), ולפי השבט שהילד נמצא בו עכשיו. */
async function tribeTotals(c: CrowdCampaign) {
  const byLedger = await sql<{ name: string; n: number }>(`select g.name, coalesce(sum(l.amount), 0)::int as n from campaign_groups g
    left join gm_effective_score_ledger l on l.group_id = g.id and l.run_id = $2 where g.campaign_id = $1 group by g.name order by n desc`, [c.cid, c.run])
  const byNow = await sql<{ name: string; n: number }>(`select g.name, coalesce(sum(l.amount), 0)::int as n from campaign_groups g
    left join participant_profiles p on p.group_id = g.id left join gm_effective_score_ledger l on l.profile_id = p.id and l.run_id = $2
    where g.campaign_id = $1 group by g.name order by n desc`, [c.cid, c.run])
  return `לפי ספר הנקודות: ${byLedger.map((x) => `${x.name} ${x.n}`).join(', ')}; לפי השבט הנוכחי של כל ילד: ${byNow.map((x) => `${x.name} ${x.n}`).join(', ')}`
}

/** כמה דיווחים מחכים לאישור בכל שבט (מי יאשר אותם?) */
async function pendingByTribe(c: CrowdCampaign) {
  const r = await sql<{ name: string; n: number }>(`select g.name, count(s.id)::int as n from campaign_groups g left join participant_profiles p on p.group_id = g.id
    left join submissions s on s.profile_id = p.id and s.status = 'PENDING' where g.campaign_id = $1 group by g.name order by g.name`, [c.cid])
  return r.map((x) => `${x.name} ${x.n}`).join(', ')
}

async function inviteGuide(page: Page, dashboard: string, email: string, group: string): Promise<string | null> {
  await page.goto(`${dashboard}/settings/team`)
  await page.reload()
  await skipTour(page)
  await page.getByRole('textbox', { name: 'כתובת מייל' }).fill(email)
  await page.getByRole('group', { name: 'תפקיד' }).getByRole('button', { name: 'מדריך/ה של קבוצה' }).click()
  await page.getByRole('combobox', { name: 'הקבוצה של המדריך' }).selectOption({ label: group })
  await page.getByRole('button', { name: 'יצירת קישור הזמנה' }).click()
  const inv = page.getByRole('dialog', { name: 'קישור ההזמנה מוכן' })
  const ok = await inv.waitFor({ timeout: 15_000 }).then(() => true, () => false)
  if (!ok) return null
  const url = (await inv.locator('code').innerText()).trim()
  await inv.getByRole('button', { name: 'סגירה' }).click()
  return url.replace('https://localhost', '')
}

/** מדריך בלי חשבון פותח את הקישור בטלפון שלו, נרשם ומצטרף. מחזיר את כתובת המסך שלו. */
async function acceptInvite(g: Page, url: string, email: string): Promise<string> {
  await g.goto(url)
  await expect(g.getByRole('heading', { name: 'הזמנה לצוות של קמפיין' })).toBeVisible()
  await g.getByRole('button', { name: 'התחברות' }).click()
  await g.getByRole('link', { name: 'פותחים קמפיין בחינם' }).click()
  await expect(g.getByRole('heading', { name: 'פותחים קמפיין בכמה דקות' })).toBeVisible()
  await g.getByRole('textbox', { name: 'אימייל' }).fill(email)
  await g.getByLabel('סיסמה').fill(`pw-${randomUUID()}`)
  await g.getByRole('button', { name: 'המשך', exact: true }).click()
  await g.getByRole('button', { name: 'הצטרפות לצוות' }).click()
  await expect(g.getByRole('heading', { name: 'הצטרפתם לצוות!' })).toBeVisible()
  await g.getByRole('link', { name: 'לקמפיין' }).click()
  await expect(g.getByText(/אתם רואים את הקבוצה שלכם בלבד/)).toBeVisible()
  return g.url().replace('https://localhost', '')
}

/** כמה דיווחים מחכים אצל המדריך ברשימה שלו (כפתורי "אישור"). */
const guideQueue = (g: Page) => g.getByRole('button', { name: /^אישור הדיווח של / })
/** הרשימה של המדריך נטענה (יש בה דיווח, או "אין דיווחים שממתינים") */
const queueReady = (g: Page) => expect(guideQueue(g).first().or(g.getByText('אין דיווחים שממתינים'))).toBeVisible({ timeout: 30_000 })

/** המדריך מאשר את כל מה שמחכה לו: "אישור הכול" ואישור אחד. מחזיר כמה לחיצות וכמה שניות זה לקח. */
async function guideApprovesAll(g: Page, max = 40) {
  const t0 = Date.now(); let n = 0
  const all = g.getByRole('button', { name: /^אישור הכול \(\d+\)$/ })
  if (await all.count()) {
    await all.click()
    await g.getByRole('dialog').getByRole('button', { name: 'אישור הכול' }).click()
    n = 2
    await expect(g.getByText('אין דיווחים שממתינים')).toBeVisible({ timeout: 30_000 })
  }
  while (n < max && (await guideQueue(g).count()) > 0) {
    const before = await guideQueue(g).count()
    await guideQueue(g).first().click()
    await expect.poll(() => guideQueue(g).count(), { timeout: 15_000 }).toBeLessThan(before)
    n++
  }
  return { clicks: n, seconds: Math.round((Date.now() - t0) / 1000) }
}

test('יום בחיי קמפיין: סניף, 80 ילדים, 4 שבטים, 3 מדריכים, שבוע שלם', async ({ page, device, serverLog }, info) => {
  test.skip(process.env.GM_DAY_SIM !== '1', 'סימולציה ארוכה: רק כש-GM_DAY_SIM=1')
  test.skip((info.project.use.viewport?.width ?? 0) < 1000, 'מסע מרובה מכשירים: רץ פעם אחת, בפרויקט של המחשב')
  test.skip(!process.env.CI, 'כותב למסד (רכישה ושעון): רק במסד הזמני של GitHub Actions')
  test.setTimeout(45 * 60_000)
  const T0 = Date.now()

  /* ================= יום 0, מוצאי שבת בבית: הרכזת פותחת קמפיין ================= */
  track('רכזת', page)
  await signUp(page)
  // האשף: תנועת נוער, "קצת מהכול" (המודל "מלחמת השבטים", 4 שבטים), קבוצות מתחרות. היא רוצה שבוע; מה מוצע?
  await page.getByRole('button', { name: 'תנועת נוער' }).click()
  await page.getByRole('button', { name: /קצת מהכול/ }).click()
  await page.getByRole('button', { name: /קבוצות מתחרות/ }).click()
  await expect(page.getByRole('heading', { name: 'כמה זמן?' })).toBeVisible()
  await look('רכזת', 'האשף, "כמה זמן?" (היא רוצה שבוע)', page.locator('main'), true)
  await page.getByRole('button', { name: /3 ימים/ }).click()
  const name = `סניף ${uniq().slice(0, 4)}: מלחמת השבטים`
  await page.getByRole('textbox', { name: 'שם הקמפיין' }).fill(name)
  await page.getByRole('button', { name: 'פתיחת הקמפיין' }).click()
  await expect(page.getByRole('heading', { name: 'הקמפיין שלכם מוכן!' })).toBeVisible({ timeout: 40_000 })
  const dashboard = '/' + (await page.getByRole('link', { name: 'כניסה לניהול הקמפיין' }).getAttribute('href'))
  const campaign = '/' + (await page.getByRole('link', { name: 'צפייה בדף הקמפיין' }).getAttribute('href'))
  const slug = campaign.replace('/#/c/', '')
  await look('רכזת', 'הקמפיין מוכן', page.locator('main'))
  await activate(page, dashboard)
  const c: CrowdCampaign = await crowdCampaign(slug)
  moment('רכזת', `קמפיין "${name}" פעיל. שבטים: ${Object.keys(c.groups).join(', ')}. משימות: ${Object.keys(c.missions).join(' | ')}`)
  expect(Object.keys(c.groups).sort()).toEqual([...TRIBES].sort())
  const rules = await sql<{ title: string; repeat_mode: string; daily_limit: number | null; verify_mode: string; is_special: boolean; points: number }>(
    `select title, repeat_mode, daily_limit, verify_mode, is_special, points_per_step as points from missions where campaign_id = $1 order by created_at`, [c.cid])
  moment('מערכת', `חוקי המשימות: ${rules.map((r) => `${r.title} (${r.points} נק', ${r.repeat_mode}${r.daily_limit ? ` ${r.daily_limit} ביום` : ''}, ${r.verify_mode}${r.is_special ? ', מיוחדת' : ''})`).join(' | ')}`)
  await look('רכזת', 'הסקירה בדשבורד אחרי ההפעלה', page.locator('main'), true)

  // אתגר יומי: אחת התוספות שמומלצות לתנועת נוער
  await attempt('רכזת', 'הדלקת "אתגר יומי" בתוספות', page, async () => {
    await page.goto(`${dashboard}/features`); await page.reload(); await skipTour(page)
    await page.getByRole('tab', { name: /^פועלות אצלי \(\d+\)$/ }).waitFor()
    const all = page.getByRole('tab', { name: 'כל התוספות' })
    if ((await all.getAttribute('aria-selected')) !== 'true') await all.click()
    const sw = page.getByRole('switch', { name: 'אתגר יומי' })
    await sw.click()
    await expect(sw).toBeChecked({ timeout: 15_000 })
    await look('רכזת', 'כרטיס "אתגר יומי" אחרי ההדלקה', page.locator('#ftc-daily-challenge'))
  })

  // הצוות: שלושה מדריכים לארבעה שבטים. גיל לשבט האש, דנה לשבט המים, רון לשבט הרוח וגם לשבט האדמה
  const mail = (k: string) => `${k}-${uniq()}@example.com`
  const gilMail = mail('gil'), danaMail = mail('dana'), ronMail = mail('ron')
  const gilUrl = await inviteGuide(page, dashboard, gilMail, 'שבט האש')
  const danaUrl = await inviteGuide(page, dashboard, danaMail, 'שבט המים')
  const ronUrl = await inviteGuide(page, dashboard, ronMail, 'שבט הרוח')
  expect(gilUrl && danaUrl && ronUrl, 'שלוש הזמנות נוצרו').toBeTruthy()
  // רון צריך גם את שבט האדמה: הזמנה שנייה לאותו מייל
  const ronSecond = await inviteGuide(page, dashboard, ronMail, 'שבט האדמה')
  moment('רכזת', ronSecond ? 'הזמנה שנייה לרון (שבט האדמה) נוצרה' : `הזמנה שנייה לרון (שבט האדמה) לא נוצרה. הודעות: ${(await toasts(page).allInnerTexts()).join(' | ')}`)
  await look('רכזת', 'מסך הצוות אחרי ההזמנות', page.locator('main'), true)

  /* ================= יום 1, ראשון: המדריכים מצטרפים, פעולה בסניף ================= */
  day = 1
  const gil = track('גיל (מדריך שבט האש)', await device('phone'))
  const gilStaff = await acceptInvite(gil.page, gilUrl!, gilMail)
  const dana = track('דנה (מדריכה שבט המים)', await device('phone'))
  const danaStaff = await acceptInvite(dana.page, danaUrl!, danaMail)
  const ron = track('רון (מדריך שבט הרוח)', await device('phone'))
  await acceptInvite(ron.page, ronUrl!, ronMail)
  await look('גיל', 'המסך של המדריך מיד אחרי ההצטרפות', gil.page, true)
  if (ronSecond) {
    await ron.page.goto(ronSecond)
    await look('רון', 'פותח את ההזמנה השנייה (שבט האדמה)', ron.page)
    await attempt('רון', 'מקבל את ההזמנה השנייה', ron.page, async () => {
      await ron.page.getByRole('button', { name: 'הצטרפות לצוות' }).click()
      await expect(ron.page.getByRole('heading', { name: 'הצטרפתם לצוות!' })).toBeVisible()
    })
    const ronRows = await sql<{ name: string; active: boolean }>(`select g.name, s.active from gm_campaign_staff s join auth.users u on u.id = s.user_id
      left join campaign_groups g on g.id = s.group_id where s.campaign_id = $1 and u.email = $2`, [c.cid, ronMail])
    moment('מערכת', `השבטים של רון אחרי שתי ההזמנות: ${ronRows.map((r) => `${r.name}${r.active ? '' : ' (לא פעיל)'}`).join(', ') || '(אין)'}`)
  }
  // הרכזת רואה מי בצוות
  await page.goto(`${dashboard}/settings/team`); await page.reload(); await skipTour(page)
  await look('רכזת', 'רשימת הצוות אחרי שכולם הצטרפו', page.getByRole('region').filter({ hasText: 'הצוות' }).last(), true)

  // לפני הפעולה: 8 ילדים מהבית (שניים בכל שבט), ונועה ואיתי בטלפונים. איתי בוחר בטעות את שבט המים (הוא של גיל, שבט האש)
  const crowd: Kid[] = []
  const add = async (n: number, ip: (i: number) => string) => {
    const base = crowd.length
    const got = await inWaves(n, 8, (j) => enrollKid(c, kidName(base + j), TRIBES[(base + j) % 4], ip(base + j)))
    for (const k of got) if ('profile' in k) crowd.push(k)
    return got.filter((k) => 'error' in k).map((k) => (k as { error: string }).error)
  }
  expect(await add(8, homeIp)).toEqual([])
  const noaP = track('נועה (שבט האש)', await device('phone'))
  const noa = `נועה ${uniq().slice(0, 3)}`
  const noaCode = await joinAndReport(noaP.page, campaign, 'הגעה לפעולת הסניף', noa, 'שבט האש')
  await closeDone(noaP.page)
  await look('נועה', 'דף הקמפיין אחרי הדיווח הראשון', noaP.page, true)
  const itaiP = track('איתי (בחר שבט לא נכון)', await device('phone'))
  const itai = `איתי ${uniq().slice(0, 3)}`
  await joinAndReport(itaiP.page, campaign, 'הגעה לפעולת הסניף', itai, 'שבט המים')
  await closeDone(itaiP.page)

  // הילדה ה-11: שירה. החבילה החינמית מסתיימת ב-10
  const shiraP = track('שירה (הילדה ה-11)', await device('phone'))
  const shira = `שירה ${uniq().slice(0, 3)}`
  const shiraFirst = await tryJoin(shiraP.page, campaign, shira, 'שבט המים')
  moment('שירה', `מנסה להצטרף: ${shiraFirst}`)
  expect(shiraFirst).toMatch(/מלא|מקסימלי|אין כרגע מקום פנוי/)
  await look('שירה', 'מנסה להצטרף כשהקמפיין מלא (10 בחינם)', shiraP.page.getByRole('dialog').first(), true)
  // הרכזת בדשבורד: מה היא רואה ומה היא יכולה לעשות
  await freshDashboard(page, dashboard)
  await look('רכזת', 'הדשבורד כשיש 10 משתתפים', page.locator('main'), true)
  await attempt('רכזת', 'לחיצה על "שדרוג"', page, async () => {
    await page.getByRole('button', { name: 'שדרוג' }).first().click()
    await page.getByRole('dialog').first().waitFor()
    await look('רכזת', 'חלון השדרוג', page.getByRole('dialog').first(), true)
    await page.keyboard.press('Escape')
  })
  // הרכישה עצמה לא אפשרית כאן (אין ספק תשלום מקומי). התוצאה שלה: חבילה רגילה, 80 משתתפים, שבוע
  await asIfPaid(c, 80, 7)
  moment('מערכת', 'החבילה הרגילה נקנתה (במסד הזמני: 80 משתתפים, 7 ימים מההתחלה)')
  await freshDashboard(page, dashboard)
  await look('רכזת', 'הדשבורד אחרי הרכישה', page.locator('main'))

  // שירה מנסה שוב, אחרי שהרכזת אמרה לה שיש מקום
  const shiraSecond = await tryJoin(shiraP.page, campaign, shira, 'שבט המים')
  moment('שירה', `אחרי הרכישה מנסה שוב: ${shiraSecond}`)
  expect(shiraSecond).toBe('ok')
  // ועוד 65 ילדים מצטרפים בפעולה מה-WiFi של הסניף (סך הכול 76)
  expect(await add(65, () => BRANCH_WIFI)).toEqual([])
  const seats = await sql<{ n: number }>('select count(*)::int as n from participations where run_id = $1', [c.run])
  moment('מערכת', `אחרי הפעולה: ${seats[0].n} ילדים בקמפיין (מתוך 80)`)

  // כל ילדי הקהל מדווחים "הגעה לפעולת הסניף" (אישור ידני) ו"מעשה טוב בבית" (מיד)
  const r1 = await inWaves(crowd.length, 10, (i) => reportKid(c, crowd[i], 'הגעה לפעולת הסניף'))
  const r2 = await inWaves(crowd.length, 10, (i) => reportKid(c, crowd[i], 'מעשה טוב בבית'))
  moment('קהל', `דיווחים: הגעה ${r1.filter((x) => x === 'accepted').length}/${r1.length}, מעשה טוב ${r2.filter((x) => x === 'accepted').length}/${r2.length}`)
  expect(r1.every((x) => x === 'accepted'), r1.join(',')).toBe(true)

  // נועה עושה עוד מעשים טובים בבית: המגבלה היא 3 ביום. מה היא רואה בפעם הרביעית?
  await open(noaP.page, campaign)
  for (let i = 0; i < 3; i++) await report(noaP.page, 'מעשה טוב בבית')
  await look('נועה', 'כרטיס "מעשה טוב בבית" אחרי 3 דיווחים היום', taskCard(noaP.page, 'מעשה טוב בבית'), true)
  const fourth = noaP.page.getByRole('button', { name: 'עשיתי! דיווח על מעשה טוב בבית' })
  if (await fourth.isVisible() && await fourth.isEnabled()) {
    await fourth.click()
    await noaP.page.waitForTimeout(1500)
    moment('נועה', `דיווח רביעי היום. הודעות: ${(await toasts(noaP.page).allInnerTexts()).join(' | ') || '(אין)'}`)
    await look('נועה', 'אחרי הדיווח הרביעי', noaP.page, true)
    await closeDone(noaP.page)
  } else moment('נועה', 'הכפתור של הדיווח הרביעי לא זמין')
  await look('נועה', 'האתגר היומי בדף (יום 1)', noaP.page.locator('main'))

  // גיל, אחרי הפעולה: כמה מחכים לו, ואיפה איתי?
  await gil.page.goto(gilStaff); await gil.page.reload()
  await expect(gil.page.getByRole('button', { name: `אישור הדיווח של ${noa}` })).toBeVisible({ timeout: 30_000 })
  const gilWaiting = await guideQueue(gil.page).count()
  moment('גיל', `${gilWaiting} דיווחים מחכים לו. איתי ${await gil.page.getByText(itai).count() ? 'מופיע' : 'לא מופיע'} אצלו`)
  await look('גיל', 'התור של המדריך אחרי הפעולה', gil.page, true)
  const g1 = await guideApprovesAll(gil.page)
  moment('גיל', `אישר את כל השבט: ${g1.clicks} לחיצות, ${g1.seconds} שניות`)
  await dana.page.goto(danaStaff); await dana.page.reload(); await queueReady(dana.page)
  const itaiAtDana = dana.page.getByRole('button', { name: `אישור הדיווח של ${itai}` })
  moment('דנה', `איתי ${await itaiAtDana.count() ? 'מופיע אצלה (הוא לא מהשבט שלה)' : 'לא מופיע אצלה'}`)
  await look('דנה', 'התור של דנה', dana.page)
  // דנה לא מכירה את כל הילדים בשמם, ומאשרת את כל התור שלה, גם את איתי
  const d1 = await guideApprovesAll(dana.page)
  moment('דנה', `אישרה את כל השבט: ${d1.clicks} לחיצות, ${d1.seconds} שניות`)
  moment('מערכת', `לפני ההעברה של איתי: ${await tribeTotals(c)}`)

  // איתי בשבט הלא נכון: מי יכול להעביר אותו? גיל לא רואה אותו. הרכזת, בלשונית המשתתפים
  await page.goto(`${dashboard}/people`); await page.reload(); await skipTour(page)
  await look('רכזת', 'לשונית המשתתפים עם 76 ילדים', page.locator('main'), true)
  const moved = await attempt('רכזת', `העברת ${itai} לשבט האש`, page, async () => {
    const q = page.getByRole('searchbox').or(page.getByRole('textbox', { name: /חיפוש/ })).first()
    if (await q.isVisible().catch(() => false)) await q.fill(itai.split(' ')[0])
    await page.getByRole('combobox', { name: `הקבוצה של ${itai}` }).selectOption({ label: 'שבט האש' })
    await expect(toasts(page).filter({ hasText: 'השיוך עודכן' })).toBeVisible({ timeout: 15_000 })
  })
  if (moved) {
    expect((await profilesNamed(slug, itai))[0].group).toBe('שבט האש')
    await gil.page.reload(); await queueReady(gil.page)
    moment('גיל', `אחרי ההעברה: הדיווח של איתי ${await gil.page.getByRole('button', { name: `אישור הדיווח של ${itai}` }).count() ? 'מופיע אצלו' : 'לא מופיע אצלו'}`)
    await look('גיל', 'התור אחרי שאיתי הועבר', gil.page)
    moment('מערכת', `אחרי ההעברה של איתי: ${await tribeTotals(c)}`)
    await open(itaiP.page, campaign)
    await look('איתי', 'הדף של איתי אחרי שהועבר לשבט האש', itaiP.page.locator('main'), true)
  }

  // הרכזת מאשרת את כל השאר מלשונית המשימות (יש לה "בחירת כל")
  await attempt('רכזת', 'אישור כל הממתינים בלשונית המשימות', page, async () => {
    await page.goto(`${dashboard}/tasks`); await page.reload(); await skipTour(page)
    await page.getByRole('tab', { name: /^דיווחים/ }).click()
    await look('רכזת', 'לשונית הדיווחים, ממתינים', page.locator('main'), true)
    // במחשב: תיבת "בחירת כל הממתינים" בראש הטבלה (בטלפון: הכפתור "בחירת כל ה-…")
    await page.getByRole('checkbox', { name: 'בחירת כל הממתינים' }).check()
    await page.getByRole('region', { name: 'פעולות על הנבחרים' }).getByRole('button', { name: 'אישור הכול' }).click()
    await expect(toasts(page).first()).toBeVisible({ timeout: 20_000 })
    moment('רכזת', `אחרי "אישור הכול": ${(await toasts(page).allInnerTexts()).join(' | ')}`)
  })
  const left = await sql<{ n: number }>(`select count(*)::int as n from submissions where campaign_id = $1 and status = 'PENDING'`, [c.cid])
  moment('מערכת', `נשארו ${left[0].n} דיווחים ממתינים במסד אחרי "אישור הכול"`)
  await page.reload(); await skipTour(page)
  await look('רכזת', 'לשונית המשימות אחרי רענון', page.locator('main'))

  /* ================= יום 2, שני ================= */
  day = 2
  await passDays(c, 1)
  const r3 = await inWaves(40, 10, (i) => reportKid(c, crowd[i], 'מעשה טוב בבית'))
  moment('קהל', `40 ילדים מדווחים מעשה טוב מהבית: ${r3.filter((x) => x === 'accepted').length} התקבלו`)
  expect(r3.every((x) => x === 'accepted'), 'יום חדש, המגבלה היומית מתחילה מחדש: ' + r3.join(',')).toBe(true)
  await open(noaP.page, campaign)
  await report(noaP.page, 'מעשה טוב בבית')
  const [noaRow] = await profilesNamed(slug, noa)
  moment('נועה', `ביום 2 דיווחה שוב על מעשה טוב בבית. במסד: ${(await submissionsOf(noaRow.id)).length} דיווחים שלה`)
  await look('נועה', 'האתגר היומי בדף (יום 2)', noaP.page.locator('main'), true)
  // גיל, מחר בבוקר, פותח את האתר מאפס: איך הוא מגיע למסך שלו?
  await gil.page.goto('/')
  await look('גיל', 'פותח את האתר בבוקר (דף הבית)', gil.page)
  await attempt('גיל', 'מגיע למסך המדריך דרך "הקמפיינים שלי"', gil.page, async () => {
    await gil.page.goto('/#/campaigns'); await gil.page.reload()
    await look('גיל', '"הקמפיינים שלי" אצל מדריך', gil.page, true)
    await gil.page.getByRole('link', { name: 'פתיחה' }).first().click()
    await expect(gil.page.getByText(/אתם רואים את הקבוצה שלכם בלבד/)).toBeVisible()
  })

  /* ================= יום 3, שלישי: איתי איבד את הטלפון; נועה עברה לטלפון חדש ================= */
  day = 3
  await passDays(c, 1)
  await itaiP.context.close()
  const itai2 = track('איתי (טלפון חדש, בלי קוד)', await device('phone'))
  await itai2.page.goto(campaign)
  await itai2.page.getByRole('button', { name: 'כניסה למשתתפים' }).click()
  await look('איתי', 'טלפון חדש, "כניסה למשתתפים" (אין לו קוד שחזור)', itai2.page.getByRole('dialog').first(), true)
  await itai2.page.getByRole('dialog', { name: 'מי משתתף?' }).getByRole('button', { name: 'יש לי קוד שחזור' }).click()
  await look('איתי', 'מסך שחזור הפרופיל', itai2.page.getByRole('dialog').first(), true)
  // אין לו קוד. הוא יוצר פרופיל חדש באותו שם
  await itai2.page.reload()
  await joinAndReport(itai2.page, campaign, 'הגעה לפעולת הסניף', itai, 'שבט האש')
  await closeDone(itai2.page)
  const itaiRows = await profilesNamed(slug, itai)
  moment('איתי', `יצר פרופיל חדש באותו שם. במסד יש עכשיו ${itaiRows.length} פרופילים בשם "${itai}"`)
  await look('איתי', 'הפרופיל החדש (הנקודות הקודמות?)', itai2.page.locator('main'), true)
  await gil.page.reload()
  await look('גיל', 'התור עם שני "איתי"', gil.page)

  const noa2 = track('נועה (טלפון חדש)', await device('phone'))
  await noa2.page.goto(campaign)
  await noa2.page.getByRole('button', { name: 'כניסה למשתתפים' }).click()
  await noa2.page.getByRole('dialog', { name: 'מי משתתף?' }).getByRole('button', { name: 'יש לי קוד שחזור' }).click()
  const rd = noa2.page.getByRole('dialog', { name: 'שחזור פרופיל' })
  await rd.getByRole('textbox', { name: 'קוד שחזור' }).fill(noaCode)
  await rd.getByRole('button', { name: 'שחזור', exact: true }).click()
  const back = noa2.page.getByRole('dialog', { name: 'הפרופיל מוכן' })
  await expect(back.or(rd.getByRole('alert')).first()).toBeVisible({ timeout: 30_000 })
  await look('נועה', 'אחרי שחזור בטלפון חדש', noa2.page.getByRole('dialog').first(), true)
  if (await back.isVisible()) await back.getByRole('button', { name: 'המשך' }).click()
  moment('נועה', `קוד השחזור שהיא הייתה צריכה לשמור: ${noaCode.length} תווים`)

  // עוד ילדים מצטרפים באמצע השבוע עד שהקמפיין מלא, ואז יעל, האחרונה
  const now = (await sql<{ n: number }>('select count(*)::int as n from participations where run_id = $1', [c.run]))[0].n
  expect(await add(80 - now, homeIp)).toEqual([])
  const yaelP = track('יעל (מאחרת, יום 3)', await device('phone'))
  const yael = `יעל ${uniq().slice(0, 3)}`
  const yaelFirst = await tryJoin(yaelP.page, campaign, yael, 'שבט הרוח')
  expect(yaelFirst).toMatch(/מלא|מקסימלי|אין כרגע מקום פנוי/)
  moment('יעל', `הקמפיין מלא (80): "${yaelFirst}"`)
  // הרכזת מוחקת את הפרופיל הישן של איתי, כדי לפנות מקום ליעל
  await page.goto(`${dashboard}/people`); await page.reload(); await skipTour(page)
  await look('רכזת', 'משתתפים: 80 מתוך 80, שני "איתי"', page.locator('main'), true)
  const removed = await attempt('רכזת', `הסרת הפרופיל הישן של ${itai}`, page, async () => {
    await page.getByRole('button', { name: `ניהול ${itai}: קבוצה, בונוס או תיקון נקודות` }).first().click()
    const dlg = page.getByRole('dialog', { name: itai })
    await look('רכזת', `חלון הניהול של ${itai}`, dlg, true)
    await dlg.getByRole('button', { name: 'הסרת המשתתף ומחיקת פרטיו' }).click()
    await dlg.getByRole('button', { name: 'הסרה לצמיתות' }).click()
    await expect(toasts(page).filter({ hasText: 'המשתתף הוסר' })).toBeVisible({ timeout: 15_000 })
  })
  if (removed) {
    await page.reload(); await skipTour(page)
    await look('רכזת', 'משתתפים אחרי ההסרה', page.locator('main'))
    const yaelSecond = await tryJoin(yaelP.page, campaign, yael, 'שבט הרוח')
    moment('יעל', yaelSecond === 'ok' ? 'אחרי שהרכזת פינתה מקום: נכנסה' : `אחרי שהרכזת פינתה מקום: עדיין "${yaelSecond}"`)
    await look('יעל', 'ניסיון אחרי שפונה מקום', yaelP.page.getByRole('dialog').first(), true)
  }

  /* ================= יום 4, רביעי: מדריכה חדשה לשבט האדמה ================= */
  day = 4
  await passDays(c, 1)
  const r4 = await inWaves(30, 10, (i) => reportKid(c, crowd[(i * 4 + 3) % crowd.length], 'שעת התנדבות'))
  moment('קהל', `ילדים משבט האדמה ושבטים אחרים מדווחים שעת התנדבות: ${r4.filter((x) => x === 'accepted').length}/30`)
  const maya = mail('maya')
  const mayaUrl = await inviteGuide(page, dashboard, maya, 'שבט האדמה')
  expect(mayaUrl).toBeTruthy()
  const mayaP = track('מאיה (מדריכה חדשה, שבט האדמה)', await device('phone'))
  await acceptInvite(mayaP.page, mayaUrl!, maya)
  await look('מאיה', 'המסך של מדריכה שהצטרפה ביום 4', mayaP.page, true)
  await queueReady(mayaP.page)
  moment('מאיה', `רואה ${await guideQueue(mayaP.page).count()} דיווחים שמחכים`)
  moment('מערכת', `ממתינים לפי שבט לפני שמאיה מאשרת: ${await pendingByTribe(c)} (לשבט הרוח אין מדריך מאז שרון עבר)`)
  const m1 = await guideApprovesAll(mayaP.page)
  moment('מאיה', `אישרה את כל מה שחיכה: ${m1.clicks} לחיצות, ${m1.seconds} שניות`)

  /* ================= ימים 5-7: עוד פעילות, ואז סוף השבוע ================= */
  day = 5
  await passDays(c, 1)
  await inWaves(30, 10, (i) => reportKid(c, crowd[i], 'מעשה טוב בבית'))
  day = 7
  await passDays(c, 2)
  // עוד לא נגמר: הריצה נגמרת בעוד דקות ספורות של השעון האמיתי. מעבירים עוד יום כדי שייגמר
  await passDays(c, 1)
  const [run] = await sql<{ ends_at: Date; status: string }>('select ends_at, status from campaign_runs where id = $1', [c.run])
  moment('מערכת', `הריצה נגמרה ב-${run.ends_at.toISOString()} (סטטוס ${run.status})`)
  await open(noa2.page, campaign)
  const ended = await noa2.page.getByText('הקמפיין הסתיים').waitFor({ timeout: 180_000 }).then(() => true, () => false)
  moment('נועה', ended ? 'דף הקמפיין עבר לתוצאות' : 'אחרי 3 דקות, דף הקמפיין עדיין לא מראה שהקמפיין הסתיים')
  await look('נועה', 'דף הקמפיין בסוף השבוע', noa2.page, true)
  await freshDashboard(page, dashboard)
  await look('רכזת', 'הדשבורד בסוף השבוע', page.locator('main'), true)
  moment('מערכת', `הנקודות לפי שבט: ${await tribeTotals(c)}`)
  const pub = await publicFiles(page.request, slug)
  const v2 = JSON.parse(pub[`snapshots-v2/${slug}.json`] || '{}') as { groups?: { name: string; points: number }[] }
  moment('מערכת', `הנקודות לפי שבט בקובץ הציבורי (מה שכולם רואים): ${(v2.groups ?? []).map((g) => `${g.name} ${g.points}`).join(', ')}`)
  const nums = JSON.parse(pub[`snapshots-v2/${slug}.json`] || '{}')
  const db = await sql<{ approved: number; ledger: number; goal_unit: string }>(`select
      (select count(*)::int from submissions where campaign_id = $1 and status = 'APPROVED') as approved,
      (select count(*)::int from score_ledger where run_id = $2) as ledger, (select goal_unit from campaigns where id = $1) as goal_unit`, [c.cid, c.run])
  moment('מערכת', `מספרי הסיכום: בקובץ הציבורי ${JSON.stringify(nums.totals ?? Object.fromEntries(Object.entries(nums).filter(([, v]) => typeof v === 'number')))}; במסד: ${JSON.stringify(db[0])}`)
  moment('מערכת', `ממתינים לפי שבט בסוף השבוע: ${await pendingByTribe(c)}`)
  const resultsText = await noa2.page.locator('body').innerText()
  moment('נועה', `בדף התוצאות: ${resultsText.match(/\d[\d,]*\s*מעשים טובים[^\n]*/)?.[0] ?? '(אין מספר מעשים)'}; "הוסר" מופיע ${(resultsText.match(/הוסר/g) ?? []).length} פעמים`)
  await gil.page.reload()
  await look('גיל', 'המסך של המדריך בסוף השבוע', gil.page)
  // כל הרגעים בשבוע שבהם מישהו קיבל סירוב מהשרת (4xx): מה, כמה פעמים, ובאיזו הודעה
  const refusals = new Map<string, number>()
  for (const r of await serverLog()) if ((r.t ?? 0) >= T0 && r.s >= 400 && r.s < 500 && r.p.startsWith('/functions')) { const k = `${r.s} ${r.action ?? r.p} ${(r.err ?? '').slice(0, 80)}`; refusals.set(k, (refusals.get(k) ?? 0) + 1) }
  moment('מערכת', `סירובים מהשרת בשבוע: ${[...refusals].map(([k, n]) => `${k} ×${n}`).join(' | ') || '(אין)'}`)
})

/* ============ תקלות שהסימולציה הראתה, כל אחת בבדיקה קצרה שנכשלת היום (test.fail): היא תעבור כשיתקנו ============ */

test('50b: הסרת משתתף מפנה את המקום שלו בחבילה', async ({ page, device }, info) => {
  test.skip(process.env.GM_DAY_SIM !== '1', 'חלק מהסימולציה: רק כש-GM_DAY_SIM=1')
  test.skip((info.project.use.viewport?.width ?? 0) < 1000, 'רץ פעם אחת, בפרויקט של המחשב')
  test.skip(!process.env.CI, 'כותב למסד (רכישה): רק במסד הזמני של GitHub Actions')
  // F-DAY-01 (נמצא כאן): המקום נספר לפי participations גם אחרי הסרה. מועמד R111 באינטגרציה מתקן, והמערכת המקומית מריצה אותו
  test.setTimeout(240_000)
  await signUp(page)
  const made = await wizard(page, { mode: /קבוצות מתחרות/ })
  await activate(page, made.dashboard)
  const c = await crowdCampaign(made.slug)
  await asIfPaid(c, 3, 7) // חבילה קטנה, כדי שיהיה מהר מלא
  const kids = await inWaves(3, 3, (i) => enrollKid(c, `ילד ${i + 1} ${uniq().slice(0, 3)}`, 'שבט א', homeIp(200 + i)))
  const first = kids[0] as Kid
  await page.goto(`${made.dashboard}/people`); await page.reload(); await skipTour(page)
  await page.getByRole('button', { name: `ניהול ${first.alias}: קבוצה, בונוס או תיקון נקודות` }).click()
  const dlg = page.getByRole('dialog', { name: first.alias })
  await dlg.getByRole('button', { name: 'הסרת המשתתף ומחיקת פרטיו' }).click()
  await dlg.getByRole('button', { name: 'הסרה לצמיתות' }).click()
  await expect(toasts(page).filter({ hasText: 'המשתתף הוסר' })).toBeVisible({ timeout: 15_000 })
  await page.reload(); await skipTour(page)
  await expect(page.getByText(/2\s*מתוך\s*3/)).toBeVisible() // הרכזת רואה שיש מקום
  // ילדה חדשה בטלפון: אמורה להיכנס
  const p = await device('phone')
  await p.page.goto(made.campaign)
  await p.page.getByRole('button', { name: 'עשיתי! דיווח על שעת התנדבות' }).click()
  const join = p.page.getByRole('dialog', { name: 'מי משתתף?' })
  await join.getByRole('textbox', { name: NAME_BOX }).fill(`חדשה ${uniq().slice(0, 3)}`)
  await join.getByRole('button', { name: 'שבט ב', exact: true }).click()
  await join.getByRole('button', { name: 'יצירת פרופיל' }).click()
  await expect(p.page.getByRole('dialog', { name: 'הפרופיל מוכן' })).toBeVisible({ timeout: 30_000 })
})
