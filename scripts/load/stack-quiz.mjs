#!/usr/bin/env node
/**
 * חלק 8: חידון חי עם מאות שחקנים על המערכת המקומית המלאה (שער, campaign-api ב-Deno, PostgREST, Postgres, ערוץ Realtime של השער).
 * כל שחקן מתנהג כמו src/features/quiz/PlayPage.tsx + sync.ts: קוד, כניסה, ואז או ערוץ חי (קריאת מצב אחרי חשיפה/לוח בתוך 1.5 שניות,
 * וקריאת ביטחון כל 15 שניות), או בדיקה חוזרת (5 שניות בלובי, 2.5 בשאלה פתוחה, 2 בשאר, עם ריצוד). עונה 1 עד 8 שניות אחרי שראה שאלה.
 * המנחה כמו journey-calls (חלק 4): קורא מצב ואז פעולה. המקרן קורא כל 2 עד 2.5 שניות.
 *
 *   NO_PROXY='*' NODE_EXTRA_CA_CERTS=/tmp/gm-stack/ca.pem node scripts/load/stack-quiz.mjs [שחקנים=500] [שאלות=6] [בערוץ חי=200] [רשת=many|one] [כניסה בשניות=30]
 * "בערוץ חי": כמה שחקנים מקבלים ערוץ (ב-Supabase Free יש 200 חיבורים בו זמנית; השאר בודקים שוב ושוב).
 * "רשת one": כל השחקנים מאותה כתובת רשת (אולם, בית ספר). many: כתובת לכל שחקן.
 * עוצר מיד אם ביומן המסד מופיע 40001 (PostgREST מנסה שוב בלולאה, ממצא H1 של חלק 10).
 */
import { refuseNonLocal, newCampaign, enroll, api, ok, sleep, rand, testIp, psql, pssSnap, pssDiff, pgLogMark, pgLogSince, cpuSampler, gatewayLog,
  clientTable, gatewayTable, printPss, printCpu, callsBy, randomUUID } from './stack-lib.mjs'
import { pct } from './stats.mjs'

const [N = 500, QS = 6, RT = 200, NET = 'many', JOIN_S = 30] = process.argv.slice(2).map((x, i) => (i === 3 ? x : Number(x)))
await refuseNonLocal()
const ipOf = (i) => (NET === 'one' ? '198.18.200.1' : testIp(i + 1000))
console.log(`# חידון חי: ${N} שחקנים, ${QS} שאלות, ${Math.min(RT, N)} בערוץ חי, רשת ${NET === 'one' ? 'אחת לכולם' : 'נפרדת לכל שחקן'}, כניסה על פני ${JOIN_S} שניות`)

// ---------- הכנה: קמפיין ו-N משתתפים (לא נמדד כחלק מהחידון) ----------
const c = await newCampaign({ limit: N + 50, tag: 'חידון עומס' })
const players = []
for (let i = 0; i < N; i += 50) players.push(...(await Promise.all(Array.from({ length: Math.min(50, N - i) }, (_, k) => enroll(c, i + k, { ip: ipOf(i + k) })))))
const bad = players.filter((p) => p.error)
if (bad.length) { console.error('הצטרפות נכשלה', bad.length, JSON.stringify(bad[0]).slice(0, 300)); process.exit(1) }
const opts = Array.from({ length: 4 }, (_, i) => ({ id: `o${i + 1}`, text: 'תשובה ' + (i + 1) }))
const quiz = { title: 'חידון עומס', description: '', cover_emoji: '🧪', scheduled_at: null,
  settings: { scoring: 'speed', competition: 'solo', teamScore: 'average', flow: 'board_then_reveal', boardEvery: 1, autoAdvanceSec: 0, shuffleOptions: false, streakBonus: true, lateJoin: true, theme: 'classic', campaign: { affects: true, participation: 10, ratePer100: 1, winners: [50, 30, 20], cap: 200 } },
  questions: Array.from({ length: QS }, (_, i) => ({ id: 'q' + i, kind: 'single', text: 'שאלה ' + (i + 1), options: opts, correct: ['o1'], timeSec: 20, points: 'standard' })) }
const H = { token: c.owner, ip: '198.18.250.1' }
const saved = ok(await api({ action: 'admin-live-save', campaign_id: c.cid, quiz }, H), 'שמירת חידון')
const started = ok(await api({ action: 'admin-live-start', campaign_id: c.cid, quiz_id: saved.id, practice: false }, H), 'פתיחת חידון')
const rid = started.runId

// ---------- מדידה ----------
const pss0 = pssSnap(), mark = pgLogMark(), cpu = cpuSampler(), T0 = Date.now()
let stop = false, stopWhy = ''
const guard = setInterval(() => { const l = pgLogSince(mark); if (l && l.s40001 > 0 && !stop) { stop = true; stopWhy = `40001 ביומן המסד (${l.s40001} פעמים): עוצרים את התרחיש` } }, 3000)
const actStart = new Map()     // version -> מתי המנחה לחץ (תחילת הבקשה שיצרה את הגרסה)
const arrivals = []           // [version, מתי הגיע לשחקן בערוץ]
let answersSent = 0, answersOk = 0, answersRejected = {}
const P = (pl, action, extra = {}) => api({ action, campaign_id: c.cid, run_id: c.run, profile_id: pl.profile, device_token: pl.token, live_run_id: rid, ...extra }, { ip: pl.ip, who: pl.i })

function pollDelay(state) { const b = !state || state === 'LOBBY' ? 5000 : state === 'QUESTION_OPEN' ? 2500 : state === 'COMPLETED' || state === 'CANCELLED' ? 0 : 2000; return b ? b + Math.floor(Math.random() * Math.min(b * 0.4, 1500)) : 0 }
function onView(pl, v) {
  if (!v || typeof v.version !== 'number' || v.version < pl.ver) return
  pl.ver = v.version; pl.state = v.state
  if (v.state === 'QUESTION_OPEN' && v.question && !pl.answered.has(v.question.index)) {
    const q = v.question.index; pl.answered.add(q)
    setTimeout(async () => {
      if (stop) return
      answersSent++
      const r = await P(pl, 'participant-live-answer', { q, choice: [opts[Math.floor(Math.random() * 4)].id] })
      if (r.status === 200 && r.json?.accepted) answersOk++; else { const k = `${r.status} ${r.json?.code ?? ''}`; answersRejected[k] = (answersRejected[k] ?? 0) + 1 }
    }, rand(1000, 8000))
  }
}
async function readState(pl) { const r = await P(pl, 'participant-live-state'); if (r.status === 200) onView(pl, r.json?.view); return r }

function realtime(pl, ch) {
  return new Promise((resolve) => {
    const ws = new WebSocket(`${ch.url}/websocket?apikey=${encodeURIComponent(ch.key)}&vsn=1.0.0`)
    let ref = 0; const send = (m) => { try { ws.send(JSON.stringify({ ...m, ref: String(++ref) })) } catch { /* סגור */ } }
    const hb = setInterval(() => send({ topic: 'phoenix', event: 'heartbeat', payload: {} }), 25_000)
    ws.onopen = () => send({ topic: 'realtime:' + ch.topic, event: 'phx_join', payload: { config: { broadcast: { self: false }, private: true }, access_token: ch.token }, join_ref: '1' })
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data)
      if (m.event === 'phx_reply' && m.topic === 'realtime:' + ch.topic) { pl.pushed = m.payload?.status === 'ok'; resolve(pl.pushed) }
      if (m.event === 'broadcast' && m.payload?.event === 'state') {
        const v = m.payload.payload
        if (typeof v?.version === 'number') arrivals.push([v.version, Date.now()])
        onView(pl, v)
        if (['ANSWER_REVEAL', 'LEADERBOARD', 'PODIUM', 'QUESTION_INTRO', 'COMPLETED'].includes(v?.state)) setTimeout(() => { if (!stop) readState(pl) }, Math.random() * 1500)
      }
    }
    ws.onerror = () => resolve(false); ws.onclose = () => { clearInterval(hb); pl.pushed = false }
    pl.close = () => { clearInterval(hb); try { ws.close() } catch { /* כבר סגור */ } }
  })
}
async function playerLoop(pl) {
  for (;;) {
    if (stop || pl.state === 'COMPLETED' || pl.state === 'CANCELLED') return
    const d = pl.pushed ? 15000 + Math.random() * 1500 : pollDelay(pl.state)
    if (!d) return
    await sleep(d)
    if (stop || pl.state === 'COMPLETED') return
    await readState(pl)
  }
}

// כניסה: קוד ואז הצטרפות, מפוזר על פני JOIN_S שניות (סורקים את הקוד מהמקרן)
let rtWanted = Math.min(RT, N), rtOk = 0, joinFail = {}
const loops = []
await Promise.all(players.map(async (pl, k) => {
  pl.ver = 0; pl.state = null; pl.answered = new Set(); pl.pushed = false
  await sleep(Math.random() * JOIN_S * 1000)
  await api({ action: 'public-live-lookup', code: started.code }, { ip: pl.ip, who: pl.i })
  const j = await P(pl, 'participant-live-join', { avatar: 'fox.1.1' })
  if (j.status !== 200) { const key = `${j.status} ${j.json?.code ?? ''}`; joinFail[key] = (joinFail[key] ?? 0) + 1; return }
  onView(pl, j.json.view)
  if (k < rtWanted && j.json.channel?.token) { if (await realtime(pl, j.json.channel)) rtOk++ }
  loops.push(playerLoop(pl))
}))
const T_JOINED = Date.now()
console.log(`נכנסו: ${loops.length}/${N}, ערוץ חי פעיל: ${rtOk}/${rtWanted}, כישלונות כניסה: ${JSON.stringify(joinFail)}`)

// מקרן: קורא לפי הקוד כל 2 עד 2.5 שניות
let screenOn = true
const screen = (async () => { while (screenOn && !stop) { const r = await api({ action: 'public-live-screen', code: started.code }, { ip: '198.18.250.2' }); const s = r.json?.view?.state; if (s === 'COMPLETED') break; await sleep(pollDelay(s)) } })()

// מנחה
let curQ = 0, st = 'LOBBY', hostErr = ''
const act = async (a) => {
  const hv = ok(await api({ action: 'admin-live-host', campaign_id: c.cid, run_id: rid }, H), 'מנחה').view
  const v = hv.version; curQ = hv.question?.index ?? curQ
  const t = Date.now()
  const r = await api({ action: 'admin-live-act', campaign_id: c.cid, run_id: rid, a, expected: v, request_id: randomUUID() }, H)
  if (a.t === 'close' && r.status === 409) return null // כולם ענו או שהזמן נגמר: השאלה נסגרה מעצמה
  const o = ok(r, 'פעולה ' + a.t)
  if (o.version) actStart.set(o.version, t)
  curQ = o.question?.index ?? curQ
  return o.state
}
try {
  st = await act({ t: 'start' })
  const done = new Set()
  for (let k = 0; k < QS * 12 && st !== 'COMPLETED' && !stop; k++) {
    if (st === 'QUESTION_OPEN' && !done.has(curQ)) {
      done.add(curQ)
      const until = Date.now() + 21_000
      while (Date.now() < until && !stop) { const n = Number(psql(`select count(*) from public.gm_r72_answers where run_id='${rid}' and q=${curQ}`)); if (n >= loops.length) break; await sleep(1000) }
      st = (await act({ t: 'close' })) ?? st
    } else { await sleep(st === 'QUESTION_INTRO' ? 2500 : 4000); st = await act({ t: 'next' }) }
  }
} catch (e) { hostErr = String(e.message) }
screenOn = false
await sleep(4000); stop = stop || false
const stopPlayers = () => { for (const pl of players) pl.close?.() }
stopPlayers(); stop = true
await Promise.race([Promise.all(loops), sleep(20_000)]); await screen
clearInterval(guard)
const T1 = Date.now()
const cpuOut = cpu.stop(), pss1 = pssSnap(), logOut = pgLogSince(mark)
const stored = Number(psql(`select count(*) from public.gm_r72_answers where run_id='${rid}'`))
const finalState = psql(`select state from public.gm_r72_runs where id='${rid}'`)

// ---------- סיכום ----------
console.log(`\n## תוצאה\n- מצב סופי: ${finalState}${hostErr ? `, שגיאת מנחה: ${hostErr}` : ''}${stopWhy ? `, **${stopWhy}**` : ''}`)
console.log(`- תשובות: נשלחו ${answersSent}, התקבלו ${answersOk}, נשמרו במסד ${stored}, נדחו ${JSON.stringify(answersRejected)}`)
console.log(`- משך: כניסה ${((T_JOINED - T0) / 1000).toFixed(0)} שניות, החידון כולו ${((T1 - T0) / 1000).toFixed(0)} שניות`)
const pushDelay = arrivals.filter(([v]) => actStart.has(v)).map(([v, at]) => at - actStart.get(v))
const perVersion = new Map(); for (const [v] of arrivals) perVersion.set(v, (perVersion.get(v) ?? 0) + 1)
console.log(`- הודעות בערוץ החי: ${arrivals.length} (${perVersion.size} גרסאות, ממוצע ${(arrivals.length / Math.max(1, perVersion.size)).toFixed(0)} שחקנים לגרסה)`)
if (pushDelay.length) console.log(`- מהלחיצה של המנחה (תחילת הבקשה) עד שהמצב החדש הגיע לשחקן בערוץ החי: p50 ${pct(pushDelay, 50)}, p95 ${pct(pushDelay, 95)}, p99 ${pct(pushDelay, 99)} מ"ש (${pushDelay.length} הודעות)`)
const per = players.map((p) => callsBy.get(p.i) ?? 0)
console.log(`- קריאות לשחקן (כולל קוד וכניסה): ממוצע ${(per.reduce((a, b) => a + b, 0) / N).toFixed(1)}, בערוץ חי ${(per.slice(0, rtOk).reduce((a, b) => a + b, 0) / Math.max(1, rtOk)).toFixed(1)}, בבדיקה חוזרת ${(per.slice(rtWanted).reduce((a, b) => a + b, 0) / Math.max(1, N - rtWanted)).toFixed(1)}`)
console.log(`- יומן המסד בזמן הריצה: ${logOut ? `${logOut.errors} שגיאות, 40001/Version ${logOut.s40001}, deadlock ${logOut.deadlock}. דוגמאות: ${logOut.sample.join(' ; ')}` : 'לא נקרא'}`)
clientTable('חידון', (k) => /live|auth|admin-live/.test(k))
const gl = await gatewayLog(T0, T1)
console.log(`\nיומן השער: הותאמו ${gl.matched} מתוך ${gl.wanted} קריאות שלי; באותו זמן היו ביומן עוד ${gl.other} קריאות של אחרים (סוכנים אחרים על אותה מערכת).`)
gatewayTable('חידון', gl.mine)
printPss(pssDiff(pss0, pss1)); printCpu(cpuOut)
console.log(`\nJSON ${JSON.stringify({ N, QS, RT: rtOk, NET, stored, answersOk, answersSent, finalState, stopWhy, campaign: c.cid, run: rid })}`)
process.exit(0)
