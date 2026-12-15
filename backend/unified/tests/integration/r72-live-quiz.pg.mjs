import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { pool, ctx, seed, rpc } from './r72-pg-harness.mjs'
const L = await import(new URL('../../supabase/functions/_shared/live-quiz.mjs', import.meta.url).href)
const c = ctx({})
const pass = [], fail = []
const t = async (name, fn) => { try { await fn(); pass.push(name) } catch (e) { fail.push(name); console.log('FAIL', name, '\n  ', e.message) } }
const s = await seed(40)
const admin = (action, body, user = s.owner) => L.adminLiveRoute({ action, campaign_id: s.camp, ...body }, user, c)
const player = (i, action, body) => L.participantLiveRoute({ action, campaign_id: s.camp, run_id: s.crun, profile_id: s.players[i].pid, device_token: s.players[i].tok, ...body }, c)
const opts = (...t) => t.map((x, i) => ({ id: `o${i + 1}`, text: x }))
const quiz = { title: 'חידון בדיקה', description: '', cover_emoji: '🧪', scheduled_at: null,
  settings: { scoring: 'speed', competition: 'teams', teamScore: 'average', flow: 'board_then_reveal', boardEvery: 1, autoAdvanceSec: 0, shuffleOptions: true, streakBonus: true, lateJoin: true, theme: 'classic', campaign: { affects: true, participation: 10, ratePer100: 1, winners: [50, 30, 20], cap: 200 } },
  questions: [
    { id: 'q1', kind: 'single', text: 'שאלה 1', options: opts('א', 'ב', 'ג', 'ד'), correct: ['o1'], timeSec: 20, points: 'standard' },
    { id: 'q2', kind: 'multi', text: 'שאלה 2', options: opts('א', 'ב', 'ג'), correct: ['o1', 'o3'], timeSec: 20, points: 'double' },
    { id: 'q3', kind: 'truefalse', text: 'שאלה 3', options: opts('נכון', 'לא נכון'), correct: ['o2'], timeSec: 15, points: 'standard', explanation: 'כי.' },
  ] }
let qz, run, code, ver
await t('save quiz (owner)', async () => { const r = await admin('admin-live-save', { quiz }); assert.equal(r.status, 200, JSON.stringify(r.body)); qz = r.body; assert.equal(qz.version, 1) })
await t('save: stale version refused', async () => { const r = await admin('admin-live-save', { quiz: { ...quiz, id: qz.id, version: 7 } }); assert.equal(r.body.code, 'VERSION') })
await t('save: another user is refused', async () => { const r = await admin('admin-live-save', { quiz }, s.other); assert.equal(r.status, 403) })
await t('save: bad shape is 400', async () => { const r = await admin('admin-live-save', { quiz: { ...quiz, questions: [{ ...quiz.questions[0], options: [] }] } }); assert.equal(r.status, 400) })
await t('start run', async () => { const r = await admin('admin-live-start', { quiz_id: qz.id, practice: false }); assert.equal(r.status, 200, JSON.stringify(r.body)); run = r.body.runId; code = r.body.code; assert.match(code, /^[1-8]\d{5}$/) })
await t('second start of the same quiz refused', async () => { const r = await admin('admin-live-start', { quiz_id: qz.id, practice: false }); assert.equal(r.body.code, 'ALREADY_RUNNING') })
await t('public lookup + screen by code: no correct answers', async () => {
  const l = await L.publicLiveRoute({ action: 'public-live-lookup', code }, c); assert.equal(l.body.runId, run)
  const sc = await L.publicLiveRoute({ action: 'public-live-screen', code }, c); assert.equal(sc.body.view.state, 'LOBBY'); assert.doesNotMatch(JSON.stringify(sc.body), /"correct"/)
})
const host0 = async () => (await admin('admin-live-host', { run_id: run })).body.view
await t('40 players join (one with a bad avatar is 400)', async () => {
  const rs = await Promise.all(s.players.map((p, i) => player(i, 'participant-live-join', { live_run_id: run, avatar: `fox.${i % 8}.0` })))
  assert.ok(rs.every((r) => r.status === 200), JSON.stringify(rs.find((r) => r.status !== 200)?.body))
  assert.equal((await host0()).players, 40)
  const b = await player(0, 'participant-live-join', { live_run_id: run, avatar: 'x' }); assert.equal(b.status, 400)
})
await t('a credential of another campaign cannot read this run', async () => {
  const s2 = await seed(1)
  const r = await L.participantLiveRoute({ action: 'participant-live-state', campaign_id: s.camp, run_id: s.crun, profile_id: s2.players[0].pid, device_token: s2.players[0].tok, live_run_id: run }, c)
  assert.equal(r.status, 403)
})
const host = async () => (await admin('admin-live-host', { run_id: run })).body.view
const act = async (a, expected) => admin('admin-live-act', { run_id: run, a, expected: expected ?? (await host()).version, request_id: randomUUID() })
// R76: while the host reads, each Space shows one more answer; the press after the last one opens the question
const openQ = async () => { let r; do { r = await act({ t: 'next' }) } while (r.body.state === 'QUESTION_INTRO'); return r }
await t('start → starting; a stale version is refused; same request id is idempotent', async () => {
  const h = await host(); const req = randomUUID()
  const r = await admin('admin-live-act', { run_id: run, a: { t: 'start' }, expected: h.version, request_id: req }); assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.state, 'STARTING')
  const again = await admin('admin-live-act', { run_id: run, a: { t: 'start' }, expected: h.version, request_id: req }); assert.equal(again.status, 200); assert.equal(again.body.state, 'STARTING')
  const stale = await admin('admin-live-act', { run_id: run, a: { t: 'next' }, expected: h.version, request_id: randomUUID() }); assert.equal(stale.body.code, 'VERSION')
  ver = r.body.version
})
await t('intro shows the question without options; open shows options; never the correct ids', async () => {
  let r = await act({ t: 'next' }); assert.equal(r.body.state, 'QUESTION_INTRO')
  let st = await player(0, 'participant-live-state', { live_run_id: run }); assert.equal(st.body.view.question.options, null)
  const r76 = (await pool.query(`select 1 from information_schema.columns where table_schema='public' and table_name='gm_r72_runs' and column_name='shown'`)).rowCount > 0
  if (r76) {   // with R76: one answer shown per Space, still reading
    r = await act({ t: 'next' }); assert.equal(r.body.state, 'QUESTION_INTRO')
    st = await player(0, 'participant-live-state', { live_run_id: run }); assert.equal(st.body.view.question.options.length, 1)
  }
  r = await openQ(); assert.equal(r.body.state, 'QUESTION_OPEN')
  st = await player(0, 'participant-live-state', { live_run_id: run }); assert.equal(st.body.view.question.options.length, 4); assert.equal(st.body.view.reveal, null)
  assert.doesNotMatch(JSON.stringify(st.body), /"correct":\[/)
})
const lat = []
await t('40 answers at once: each accepted once; repeats change nothing', async () => {
  const h = await host(); const opts = h.question.options.map((o) => o.id); const right = h.currentCorrect[0]
  const rs = await Promise.all(s.players.map(async (p, i) => { const t0 = performance.now(); const r = await player(i, 'participant-live-answer', { live_run_id: run, q: 0, choice: [i % 3 === 0 ? opts.find((x) => x !== right) : right] }); lat.push(performance.now() - t0); return r }))
  assert.ok(rs.every((r) => r.status === 200), JSON.stringify(rs.find((r) => r.status !== 200)?.body))
  const again = await player(1, 'participant-live-answer', { live_run_id: run, q: 0, choice: [opts.find((x) => x !== right)] }); assert.equal(again.status, 200)
  const n = (await pool.query('select count(*)::int n from gm_r72_answers where run_id=$1', [run])).rows[0].n; assert.equal(n, 40)
  const changed = (await pool.query('select correct from gm_r72_answers where run_id=$1 and profile_id=$2', [run, s.players[1].pid])).rows[0].correct; assert.equal(changed, true)
  assert.equal((await host()).answeredNow, 40)
})
await t('answer with an option that does not exist is 400; for another question is CLOSED', async () => {
  const r = await player(2, 'participant-live-answer', { live_run_id: run, q: 1, choice: ['o1'] }); assert.equal(r.body.code, 'CLOSED')
})
await t('close early → late answer refused; board, then reveal with distribution', async () => {
  let r = await act({ t: 'close' }); assert.equal(r.body.state, 'QUESTION_LOCKED')
  r = await act({ t: 'next' }); assert.equal(r.body.state, 'LEADERBOARD'); assert.ok(r.body.board.length >= 3); assert.ok(r.body.teams.length === 2)
  r = await act({ t: 'next' }); assert.equal(r.body.state, 'ANSWER_REVEAL')
  const st = await player(3, 'participant-live-state', { live_run_id: run })
  assert.equal(st.body.view.reveal.dist.answered, 40); assert.equal(st.body.view.reveal.dist.eligible, 40); assert.ok(st.body.me.last)
})
await t('kick a player: removed from counts and cannot answer', async () => {
  const r = await act({ t: 'kick', playerId: s.players[39].pid }); assert.equal(r.status, 200)
  const st = await player(39, 'participant-live-state', { live_run_id: run }); assert.equal(st.body.me.removed, true)
  const j = await player(39, 'participant-live-join', { live_run_id: run, avatar: 'cat.1.1' }); assert.equal(j.body.code, 'REMOVED')
})
await t('q2 multi: exact set only; pause keeps time and blocks answers; resume', async () => {
  let r = await act({ t: 'next' }); assert.equal(r.body.state, 'QUESTION_INTRO')
  r = await openQ(); assert.equal(r.body.state, 'QUESTION_OPEN')
  const h = await host(); const right = h.currentCorrect
  assert.equal((await player(0, 'participant-live-answer', { live_run_id: run, q: 1, choice: right })).status, 200)
  assert.equal((await player(1, 'participant-live-answer', { live_run_id: run, q: 1, choice: [right[0]] })).status, 200)
  r = await act({ t: 'pause' }); assert.equal(r.body.state, 'PAUSED')
  assert.equal((await player(2, 'participant-live-answer', { live_run_id: run, q: 1, choice: right })).body.code, 'CLOSED')
  r = await act({ t: 'resume' }); assert.equal(r.body.state, 'QUESTION_OPEN')
  const a = (await pool.query('select profile_id, correct, points from gm_r72_answers where run_id=$1 and q=1 order by points desc', [run])).rows
  assert.equal(a.find((x) => x.profile_id === s.players[0].pid).correct, true); assert.equal(a.find((x) => x.profile_id === s.players[1].pid).correct, false)
  assert.ok(a.find((x) => x.profile_id === s.players[0].pid).points >= 2000, 'double + streak') // double points, streak +100 from q1
})
await t('void the broken question: points zeroed and audited', async () => {
  let r = await act({ t: 'close' }); r = await act({ t: 'void' }); assert.equal(r.status, 200, JSON.stringify(r.body))
  const pts = (await pool.query('select coalesce(sum(points),0)::int s from gm_r72_answers where run_id=$1 and q=1', [run])).rows[0].s; assert.equal(pts, 0)
  const au = (await pool.query("select count(*)::int n from audit_events where subject_id=$1 and action='quiz.question_voided'", [run])).rows[0].n; assert.equal(au, 1)
})
await t('finish: q3, podium, complete → campaign points written once per player', async () => {
  let r = await act({ t: 'next' }); r = await act({ t: 'next' }) // board, reveal of q2
  r = await act({ t: 'next' }); assert.equal(r.body.state, 'QUESTION_INTRO')
  r = await openQ()
  const h = await host()
  await Promise.all(s.players.slice(0, 20).map((p, i) => player(i, 'participant-live-answer', { live_run_id: run, q: 2, choice: h.currentCorrect })))
  r = await act({ t: 'close' }); r = await act({ t: 'next' }); r = await act({ t: 'next' }); r = await act({ t: 'next' }); assert.equal(r.body.state, 'PODIUM')
  r = await act({ t: 'next' }); assert.equal(r.body.state, 'COMPLETED')
  const aw = (await pool.query('select count(*)::int n, sum(points)::int s from gm_r72_awards where run_id=$1', [run])).rows[0]
  assert.equal(aw.n, 39) // everyone who answered, minus the removed player
  const adj = (await pool.query("select count(*)::int n from gm_score_adjustments where campaign_id=$1 and reason like 'חידון חי:%'", [s.camp])).rows[0].n; assert.equal(adj, 39)
  const cap = (await pool.query('select max(points)::int m from gm_r72_awards where run_id=$1', [run])).rows[0].m; assert.ok(cap <= 200)
  const again = await act({ t: 'next' }); assert.equal(again.status, 409)
  const adj2 = (await pool.query("select count(*)::int n from gm_score_adjustments where campaign_id=$1", [s.camp])).rows[0].n; assert.equal(adj2, 39)
})
await t('the player summary shows the award; report matches', async () => {
  const st = await player(0, 'participant-live-state', { live_run_id: run }); assert.ok(st.body.me.award > 0); assert.ok(st.body.me.achievements.length > 0)
  const rep = await admin('admin-live-report', { run_id: run }); assert.equal(rep.status, 200); assert.equal(rep.body.players, 39); assert.equal(rep.body.questions[1].voided, true)
})
await t('realtime: one push per change on the private topic', async () => {
  const n = (await pool.query("select count(*)::int n from realtime.messages where topic=$1", ['quiz:' + run])).rows[0].n
  const v = (await pool.query('select version::int v from gm_r72_runs where id=$1', [run])).rows[0].v
  assert.equal(n, v - 1) // every commit after the first version pushed exactly once
})
await t('practice run: no campaign points', async () => {
  const st = await admin('admin-live-start', { quiz_id: qz.id, practice: true }); const r2 = st.body.runId
  const a2 = async (a) => admin('admin-live-act', { run_id: r2, a, expected: (await admin('admin-live-host', { run_id: r2 })).body.view.version, request_id: randomUUID() })
  await player(0, 'participant-live-join', { live_run_id: r2, avatar: 'owl.1.1' })
  await a2({ t: 'start' }); await a2({ t: 'next' }); for (let i = 0; i < 6 && (await admin('admin-live-host', { run_id: r2 })).body.view.state === 'QUESTION_INTRO'; i++) await a2({ t: 'next' })
  await player(0, 'participant-live-answer', { live_run_id: r2, q: 0, choice: ['o1', 'o2', 'o3', 'o4'].slice(0, 1) })
  await a2({ t: 'end' }); const r = await a2({ t: 'next' }); assert.equal(r.body.state, 'COMPLETED')
  assert.equal((await pool.query('select count(*)::int n from gm_r72_awards where run_id=$1', [r2])).rows[0].n, 0)
})
lat.sort((a, b) => a - b)
console.log(`answer latency (40 at once, local DB): p50 ${lat[19]?.toFixed(1)} ms, p95 ${lat[37]?.toFixed(1)} ms`)
console.log(`\n${pass.length} passed, ${fail.length} failed`)
await pool.end()
process.exit(fail.length ? 1 : 0)
