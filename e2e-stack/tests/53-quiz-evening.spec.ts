import { test, expect, sql, type Device } from '../fixtures'
import { activate, signUp, uniq, wizard } from '../flows'
import { QUIZ, answer, dumpTracked, joinQuiz, markStart, hostGo, openQuizRoom, track } from '../flows-1b'
import { asIfPaid, closeCrowd, crowdCampaign, enrollKid, inWaves, quizAnswer, quizJoin, type CrowdCampaign, type Kid } from '../crowd'
import { attempt, clock, logExpected, look, moment, refusals } from '../sim'

/**
 * סבב 2, פריט 4ג: "יום בחיי קמפיין": ערב חידון באולם של הקהילה. מנחה עם מחשב נייד, מקרן גדול (1920 על 1080),
 * 20 שחקנים מהקהל (crowd.ts, כולם מאותה רשת WiFi של האולם) ועוד ארבעה טלפונים אמיתיים: יעל ותמר, אורי שהרשת שלו
 * נופלת באמצע שאלה, ודני שמגיע באיחור (אחרי השאלה הראשונה). לפני השאלה האחרונה הדפדפן של המנחה נסגר, והוא חוזר
 * כמו משתמש: מהאתר, דרך הדשבורד. בסוף: פודיום על המקרן, ניקוד לכולם, ונקודות לקמפיין.
 * מה שכבר הוכח בבדיקה 06 (8 טלפונים, ניתוק וחזרה לפי כתובת) לא נבדק כאן שוב. כאן: קהל של 24, אולם עם רשת אחת,
 * מצטרף מאוחר, מנחה שחוזר בלי הכתובת, ומה המקרן מראה כשיש יותר שחקנים ממה שנכנס במסך.
 * מה נכתב למסד הזמני של הג'וב, ורק לקמפיין של הבדיקה: תוצאה של רכישת חבילה (יותר מ-10 משתתפים). רצה רק כש-GM_DAY_SIM=1.
 */
test.use({ actionTimeout: 30_000, navigationTimeout: 60_000 })
test.beforeEach(() => { markStart(); clock.day = 0; clock.tag = 'quiz' })
test.afterEach(async ({ serverLog }, info) => {
  logExpected(info)
  await closeCrowd()
  await dumpTracked(info.status !== info.expectedStatus, serverLog)
})

const HALL_WIFI = '198.18.90.1'
const CROWD = 20
const guest = (i: number) => `${['בני', 'גילה', 'צבי', 'נחמה', 'עוזי', 'פנינה', 'שלום', 'תהילה', 'זאב', 'אורית'][i % 10]} ${i + 1}`

/** כל הקהל עונה על השאלה הפתוחה (מי ש-wrong(i) טועה). מנסה כמה פעמים, כי השאלה נפתחת אצל השרת רגע אחרי הלחיצה. */
async function crowdRound(c: CrowdCampaign, seats: Kid[], rid: string, qi: number, wrong: (i: number) => boolean) {
  return inWaves(seats.length, 10, async (i) => {
    let r = ''
    for (let t = 0; t < 8; t++) {
      r = await quizAnswer(c, seats[i], rid, wrong(i) ? QUIZ[qi].wrong : QUIZ[qi].right)
      if (!r.startsWith('state')) break
      await new Promise((ok) => setTimeout(ok, 700))
    }
    return r
  })
}
const tally = (r: string[]) => { const m = new Map<string, number>(); for (const x of r) m.set(x, (m.get(x) ?? 0) + 1); return [...m].map(([k, n]) => `${k} ${n}`).join(', ') }

async function topPlayers(code: string) {
  return sql<{ name: string; score: number; correct: number; answered: number }>(`select p.name, p.score::int, p.correct, p.answered from gm_r72_players p
    join gm_r72_runs r on r.id = p.run_id where r.code = $1 and not p.removed order by p.score desc, p.correct desc, p.time_ms limit 5`, [code])
}

test('יום בחיי קמפיין: ערב חידון באולם, מקרן, 24 שחקנים, ניתוק, מצטרף מאוחר, מנחה שחוזר', async ({ page, device, serverLog }, info) => {
  test.skip(process.env.GM_DAY_SIM !== '1', 'סימולציה ארוכה: רק כש-GM_DAY_SIM=1')
  test.skip((info.project.use.viewport?.width ?? 0) < 1000, 'מסע מרובה מכשירים: רץ פעם אחת, בפרויקט של המחשב')
  test.skip(!process.env.CI, 'כותב למסד (רכישה): רק במסד הזמני של GitHub Actions')
  test.setTimeout(10 * 60_000)
  // F-1b-02 (בדיקה 06): טלפון בלי רשת מקבל דחיפה וזורק דחייה שלא נתפסה. לא נראה למשתמש; מתועד שם
  test.info().annotations.push({ type: 'known-uncaught', description: '^uncaught: UNCERTAIN$' })
  const T0 = Date.now()

  /* ================= לפני הערב: המנחה מכין חידון ================= */
  track('מנחה', page)
  await signUp(page)
  const made = await wizard(page, { org: 'קהילה', length: /3 ימים/ })
  await activate(page, made.dashboard)
  const c = await crowdCampaign(made.slug)
  await asIfPaid(c, 40, 3)
  moment('מערכת', 'החבילה הרגילה נקנתה (במסד הזמני: 40 משתתפים): בערב יגיעו יותר מ-10')
  const title = `ערב חידון ${uniq().slice(0, 4)}`
  const { code, hostUrl } = await openQuizRoom(page, made.dashboard, title)
  const [run] = await sql<{ id: string }>('select id from gm_r72_runs where code = $1 order by created_at desc limit 1', [code])
  await look('מנחה', 'חדר הבקרה לפני שמישהו נכנס', page.locator('main'), true)

  /* ================= באולם: המקרן, והקהל נכנס ================= */
  const tv = track('מקרן', await device('desktop'))
  await tv.page.setViewportSize({ width: 1920, height: 1080 })
  await tv.page.goto(`/#/qtv/${code}`)
  await expect(tv.page.getByRole('heading', { name: title })).toBeVisible({ timeout: 30_000 })
  await look('מקרן', 'המקרן לפני שנכנסים (קוד וברקוד)', tv.page, true)

  // 20 אורחים סורקים את הקוד מהמקרן, כולם מה-WiFi של האולם
  const seats: Kid[] = []
  const enrolled = await inWaves(CROWD, 10, (i) => enrollKid(c, guest(i), '', HALL_WIFI))
  for (const k of enrolled) if ('profile' in k) seats.push(k)
  const joined = await inWaves(seats.length, 10, (i) => quizJoin(c, seats[i], run.id))
  moment('קהל', `${seats.length}/${CROWD} הצטרפו לקמפיין מאותה רשת, ${joined.filter((x) => x === 'ok').length} נכנסו לחדר. ${tally(joined)}`)
  expect(enrolled.filter((k) => 'error' in k).map((k) => (k as { error: string }).error)).toEqual([])
  expect(joined.every((x) => x === 'ok'), tally(joined)).toBe(true)

  // ארבעה טלפונים אמיתיים (דני יגיע אחר כך)
  const names = { yael: `יעל ${uniq().slice(0, 3)}`, tamar: `תמר ${uniq().slice(0, 3)}`, uri: `אורי ${uniq().slice(0, 3)}`, dani: `דני ${uniq().slice(0, 3)}` }
  const yael = track('יעל', await device('phone')), tamar = track('תמר', await device('phone')), uri = track('אורי (הרשת נופלת)', await device('phone'))
  const phones: Device[] = [yael, tamar, uri]
  await Promise.all([joinQuiz(yael.page, code, names.yael), joinQuiz(tamar.page, code, names.tamar), joinQuiz(uri.page, code, names.uri)])
  for (const p of phones) await expect(p.page.getByRole('heading', { name: 'נכנסת!' })).toBeVisible({ timeout: 30_000 })
  let N = seats.length + phones.length
  await expect(tv.page.getByText(new RegExp(`${N}\\s*משתתפים בחדר`))).toBeVisible({ timeout: 30_000 })
  await look('מקרן', `המקרן כשיש ${N} בחדר`, tv.page, true)
  await look('יעל', 'הטלפון בחדר ההמתנה', yael.page, true)

  /* ================= שאלה 1: כולם עונים ================= */
  await hostGo(page, new RegExp(`מתחילים \\(${N}\\)`)).click({ timeout: 30_000 })
  await hostGo(page, 'להציג את התשובות').click({ timeout: 30_000 })
  const [c1] = await Promise.all([
    crowdRound(c, seats, run.id, 0, (i) => i % 4 === 3),
    answer(yael.page, QUIZ[0].right), answer(tamar.page, QUIZ[0].right), answer(uri.page, QUIZ[0].wrong),
  ])
  moment('קהל', `שאלה 1: ${tally(c1)}`)
  const right1 = seats.length - seats.filter((_, i) => i % 4 === 3).length + 2
  await expect(tv.page.getByRole('status').filter({ hasText: new RegExp(`${right1}\\s*מתוך\\s*${N}\\s*צדקו`) })).toBeVisible({ timeout: 30_000 })
  await look('מקרן', 'חשיפת התשובה בשאלה 1', tv.page, true)
  await hostGo(page, 'להמשיך').click()
  await expect(yael.page.getByText('המקום שלך')).toBeVisible({ timeout: 30_000 })
  await tv.page.waitForTimeout(1500)
  await look('מקרן', `טבלת המובילים עם ${N} שחקנים (כמה רואים?)`, tv.page, true)
  await look('יעל', 'המקום שלי אחרי שאלה 1', yael.page)
  await hostGo(page, 'לשאלה הבאה').click()

  // דני מגיע באיחור, בזמן שהשאלה השנייה מוצגת
  const dani = track('דני (מגיע באיחור)', await device('phone'))
  const late = await attempt('דני', 'מצטרף באמצע החידון', dani.page, async () => {
    await joinQuiz(dani.page, code, names.dani)
    await dani.page.waitForTimeout(1500)
    await look('דני', 'מה דני רואה אחרי שנכנס באמצע', dani.page, true)
  })
  if (late) { phones.push(dani); N++ }

  /* ================= שאלה 2: הרשת של אורי נופלת ================= */
  await uri.context.setOffline(true)
  await hostGo(page, 'להציג את התשובות').click({ timeout: 30_000 })
  const real2 = [yael, tamar, ...(late ? [dani] : [])]
  const [c2] = await Promise.all([crowdRound(c, seats, run.id, 1, (i) => i % 5 === 0), ...real2.map((p) => answer(p.page, QUIZ[1].right))])
  moment('קהל', `שאלה 2: ${tally(c2)}`)
  await page.waitForTimeout(2000)
  await look('מנחה', 'חדר הבקרה: כולם ענו חוץ מאורי', page.locator('main'), true)
  await hostGo(page, 'לסגור את השאלה').click({ timeout: 30_000 })
  await expect(yael.page.getByText('נכון!')).toBeVisible({ timeout: 30_000 })
  await hostGo(page, 'להמשיך').click()
  await uri.context.setOffline(false)
  const back = await uri.page.getByRole('heading', { name: 'טבלת המובילים' }).waitFor({ state: 'attached', timeout: 45_000 }).then(() => true, () => false)
  moment('אורי', back ? 'הרשת חזרה, והטלפון הגיע לטבלה בלי לגעת' : 'הרשת חזרה, ואחרי 45 שניות הטלפון עדיין לא בטבלה')
  await look('אורי', 'הטלפון של אורי אחרי שהרשת חזרה', uri.page, true)
  await uri.page.waitForTimeout(6000)
  await look('אורי', 'הטלפון של אורי 6 שניות אחר כך (האם הטבלה של שאלה 2?)', uri.page.locator('main'))
  await look('מקרן', 'המקרן באותו רגע', tv.page.locator('main'))

  /* ================= הדפדפן של המנחה נסגר, והוא חוזר מהאתר ================= */
  await page.goto('about:blank')
  await tv.page.waitForTimeout(3000)
  await look('מקרן', 'המקרן בזמן שהמנחה לא מחובר', tv.page)
  await page.goto('/')
  const viaDash = await attempt('מנחה', 'חוזר לחדר הבקרה: האתר ← הקמפיינים שלי ← הקמפיין ← חידונים ← "לחדר הבקרה"', page, async () => {
    await page.goto('/#/campaigns'); await page.reload()
    await page.getByRole('link', { name: new RegExp(made.name) }).or(page.getByRole('link', { name: 'פתיחה' })).first().click()
    await page.waitForURL(/#\/dashboard\//, { timeout: 30_000 })
    await page.goto(`${made.dashboard}/quiz`); await page.reload()
    await look('מנחה', 'לשונית החידונים כשחידון באמצע', page.locator('main'), true)
    await page.getByRole('link', { name: /לחדר הבקרה/ }).first().click()
    await page.waitForURL(/#\/host\//, { timeout: 30_000 })
  })
  if (!viaDash) await page.goto(hostUrl)
  const go = page.locator('.qh__go').first()
  await expect(go).toBeVisible({ timeout: 30_000 })
  await look('מנחה', 'חדר הבקרה אחרי החזרה', page.locator('main'), true)
  // לפני שיצא, המנחה היה בטבלת המובילים אחרי שאלה 2 (התשובה כבר נחשפה). מה הכפתור הגדול אומר עכשיו? המנחה לוחץ עליו
  const label = (await go.innerText()).split('\n')[0].trim()
  const [st] = await sql<{ state: string; q: number; flow: string }>(`select state, q, settings->>'flow' as flow from gm_r72_runs where id = $1`, [run.id])
  moment('מנחה', `אחרי החזרה הכפתור הגדול אומר "${label}" (במסד: ${st.state}, שאלה ${st.q + 1}, סדר ${st.flow})`)
  if (label !== 'לשאלה הבאה') {
    await go.click()
    await page.waitForTimeout(1500)
    await look('מנחה', `אחרי לחיצה על "${label}"`, page.locator('main'))
    await look('מקרן', `המקרן אחרי שהמנחה לחץ "${label}"`, tv.page.locator('main'))
  }

  /* ================= שאלה 3, פודיום, סיום ================= */
  if (await hostGo(page, 'לשאלה הבאה').isVisible()) await hostGo(page, 'לשאלה הבאה').click()
  await hostGo(page, 'להציג את התשובות').click({ timeout: 30_000 })
  const [c3] = await Promise.all([crowdRound(c, seats, run.id, 2, () => false), ...phones.map((p) => answer(p.page, QUIZ[2].right))])
  moment('קהל', `שאלה 3: ${tally(c3)}`)
  await expect(uri.page.getByText('נכון!')).toBeVisible({ timeout: 30_000 })
  await hostGo(page, 'להמשיך').click()
  await hostGo(page, 'לפודיום').click()
  // פעם אחת בשש ריצות הלחיצה הראשונה על "לפודיום" לא העבירה לפודיום. מנחה היה לוחץ שוב: כך גם כאן, והרגע נרשם
  if (!(await hostGo(page, 'לסיים ולשמור נקודות').waitFor({ timeout: 15_000 }).then(() => true, () => false))) {
    moment('מנחה', 'אחרי 15 שניות הלחיצה על "לפודיום" עוד לא העבירה לפודיום. לוחץ שוב')
    await look('מנחה', 'אחרי לחיצה על "לפודיום" שלא עשתה כלום', page.locator('main'), true)
    await hostGo(page, 'לפודיום').click()
  }
  await tv.page.waitForTimeout(4000)
  await look('מקרן', 'הפודיום על המקרן', tv.page, true)
  const top = await topPlayers(code)
  moment('מערכת', `חמשת הראשונים במסד: ${top.map((t) => `${t.name} ${t.score} (${t.correct}/${t.answered})`).join(', ')}`)
  const tvText = await tv.page.locator('body').innerText()
  moment('מקרן', `שלושת הראשונים מופיעים על המקרן: ${top.slice(0, 3).map((t) => `${t.name} ${tvText.includes(t.name) ? 'כן' : 'לא'}`).join(', ')}`)
  await hostGo(page, 'לסיים ולשמור נקודות').click({ timeout: 30_000 })
  await page.getByRole('dialog', { name: 'לסיים ולשמור?' }).getByRole('button', { name: 'לסיים ולשמור' }).click()
  await expect(page.getByRole('heading', { name: '🎉 החידון הסתיים' })).toBeVisible({ timeout: 30_000 })
  await expect(tv.page.getByRole('heading', { name: 'הניקוד של כולם' })).toBeVisible({ timeout: 30_000 })
  await look('מקרן', '"הניקוד של כולם" בסוף', tv.page, true)
  const end = yael.page.getByRole('region', { name: 'הסיכום שלך' })
  await expect(end).toContainText(`כל הכבוד, ${names.yael}!`, { timeout: 30_000 })
  await look('יעל', 'הסיכום בטלפון', end, true)
  if (late) await look('דני', 'הסיכום של מי שהגיע באיחור', dani.page, true)

  // במסד: כמה שחקנים, כמה תשובות, כמה קיבלו נקודות לקמפיין
  const [db] = await sql<{ players: number; answers: number; awards: number; state: string }>(
    `select (select count(*) from gm_r72_players p where p.run_id = r.id)::int players,
            (select count(*) from gm_r72_answers a where a.run_id = r.id)::int answers,
            (select count(*) from gm_r72_awards w where w.run_id = r.id)::int awards, r.state
       from gm_r72_runs r where r.id = $1`, [run.id])
  const want = { players: N, answers: (N - (late ? 1 : 0)) + (N - 1) + N, awards: N, state: 'COMPLETED' }
  moment('מערכת', `במסד: ${JSON.stringify(db)}; מצופה: ${JSON.stringify(want)}`)
  expect(db.players).toBe(N)
  expect(db.state).toBe('COMPLETED')
  const pts = await sql<{ alias: string; n: number }>(`select p.alias, coalesce(sum(l.amount), 0)::int as n from participant_profiles p
    left join gm_effective_score_ledger l on l.profile_id = p.id and l.run_id = $2 where p.campaign_id = $1 group by p.alias order by n desc limit 5`, [c.cid, c.run])
  moment('מערכת', `נקודות בקמפיין אחרי החידון (5 הראשונים): ${pts.map((x) => `${x.alias} ${x.n}`).join(', ')}`)
  // הדשבורד אחרי הערב: מה המנהל רואה (דוח החידון)
  await attempt('מנחה', 'פותח את הדוח של החידון בלשונית החידונים', page, async () => {
    await page.goto(`${made.dashboard}/quiz`); await page.reload()
    await page.getByRole('button', { name: new RegExp(title) }).first().click()
    await page.waitForTimeout(1500)
    await look('מנחה', 'דוח החידון', page.getByRole('dialog').first().or(page.locator('main')).first(), true)
  })
  moment('מערכת', `סירובים מהשרת: ${refusals(await serverLog(), T0)}`)
})
