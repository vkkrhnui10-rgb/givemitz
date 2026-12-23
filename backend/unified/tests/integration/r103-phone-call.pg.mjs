// A whole quiz by phone call: the real host routes, the real phone line code and the real SQL (R72, R103). Disposable Postgres only (README here).
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { pool, ctx, seed, rpc } from './r72-pg-harness.mjs'
const L = await import(new URL('../../supabase/functions/_shared/live-quiz.mjs', import.meta.url).href)
const P = await import(new URL('../../supabase/functions/_shared/quiz-phone.mjs', import.meta.url).href)
const KEY = 'k'.repeat(40), ENV = { GIVEMITZ_PHONE_ENABLED: 'true', GIVEMITZ_PHONE_KEY: KEY, GIVEMITZ_PHONE_NUMBER: '077-1234567' }
const c = ctx(ENV), s = await seed(1)
await pool.query(`update public.campaigns set strategy='competition' where id=$1`, [s.camp])
const admin = async (action, body = {}) => { const r = await L.adminLiveRoute({ action, campaign_id: s.camp, ...body }, s.owner, c); assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body }
const opts = (...t) => t.map((x, i) => ({ id: `o${i + 1}`, text: x }))
const settings = { scoring: 'accuracy', competition: 'solo', teamScore: 'average', flow: 'reveal_then_board', boardEvery: 1, autoAdvanceSec: 0, shuffleOptions: false, streakBonus: false, lateJoin: true, theme: 'classic', campaign: { affects: true, participation: 10, ratePer100: 1, winners: [50], cap: 500 } }
const z = await admin('admin-live-save', { quiz: { title: 'חידון חנוכה', description: '', cover_emoji: '🕎', scheduled_at: null, settings, questions: [
  { id: 'q1', kind: 'single', text: 'כמה נרות בסך-הכול?', options: opts('8', '36', '44'), correct: ['o3'], timeSec: 60, points: 'standard' },
  { id: 'q2', kind: 'multi', text: 'מה אוכלים?', options: opts('סופגנייה', 'מצה', 'לביבה'), correct: ['o1', 'o3'], timeSec: 60, points: 'standard' }] } })
const { runId: run, code } = await admin('admin-live-start', { quiz_id: z.id, practice: false })

/** A caller: remembers every key pressed, exactly as the phone company does. press(keys) answers the current request. */
function caller(number, key = KEY) {
  const sent = [['key', key], ['ApiPhone', number], ['ApiCallId', randomUUID()]]
  let heard = '', ask = null
  const go = async () => {
    const r = await P.phoneRequest(new URLSearchParams(sent), { env: (k) => ENV[k], rpc })
    heard = r.text
    const m = /^read=(.+)=([a-z0-9_]+),,(\d+),(\d+),(\d+),No,yes,,,([1-6]*),1,(Ok)?,(N)?,,no$/.exec(r.text)
    ask = m ? { name: m[2], max: Number(m[3]), keys: m[6], optional: !!m[7] } : null
    return r
  }
  return { go, press: async (keys) => { assert.ok(ask, `nothing to answer: ${heard}`); sent.push([ask.name, keys ?? 'N']); return go() }, get heard() { return heard }, get ask() { return ask } }
}
const has = (x, ...w) => { for (const t of w) assert.ok(x.heard.includes(t), `expected "${t}" in: ${x.heard}`) }
const act = async (a) => { const v = (await admin('admin-live-host', { run_id: run })).view; return admin('admin-live-act', { run_id: run, a, expected: v.version, request_id: randomUUID() }) }
const until = async (state) => { let v; do v = await act({ t: 'next' }); while (v.state !== state); return v }

const reveal = async () => { if ((await admin('admin-live-host', { run_id: run })).view.state !== 'ANSWER_REVEAL') await until('ANSWER_REVEAL') }

assert.equal((await caller('0501111111', 'x'.repeat(40)).go()).status, 403, 'a wrong key')
const a = caller('050-1111111'), b = caller('0502222222')
await a.go(); has(a, 'קוד המשחק')
await a.press('999999'); has(a, 'לא מצאתי')
await a.press(code); has(a, 'אי אפשר להשתתף בשיחת טלפון') // off until the owner turns it on
assert.equal((await admin('admin-live-list')).phone.enabled, false)
assert.deepEqual((await admin('admin-live-phone', { enabled: true })).phone, { number: '077-1234567', enabled: true, callers: 0 })
await a.go(); has(a, 'לכיתה א הקישו 1', 'לכיתה ב הקישו 2')
await a.press('1'); has(a, 'נכנסת לחידון', 'מתקשר 1', 'ממתינים'); assert.ok(a.ask.optional)
await a.press(); assert.ok(!a.heard.includes('נכנסת'), a.heard); assert.ok(!a.heard.includes('על הקו'), 'heard once: ' + a.heard)
await b.go(); await b.press(code); await b.press('2'); has(b, 'מתקשר 2')
await act({ t: 'start' })
await until('QUESTION_INTRO'); await a.press(); has(a, 'שאלה 1 מתוך 2', 'כמה נרות בסך הכול')
await until('QUESTION_OPEN'); await a.press(); has(a, '8 הקישו 1', '44 הקישו 3'); assert.equal(a.ask.name, 'a0'); assert.equal(a.ask.keys, '123'); assert.ok(!a.heard.includes('שאלה 1'), 'the question itself is read once')
await a.press('3'); has(a, 'קיבלנו את התשובה')
await b.press(); has(b, 'שאלה 1'); await b.press(); assert.equal(b.ask.name, 'a0', 'no key: asked again'); await b.press('1'); has(b, 'קיבלנו')
await act({ t: 'close' }); await reveal(); await a.press(); has(a, 'נכון מאוד', 'נקודות'); await b.press(); has(b, 'לא הפעם', '44')
await until('LEADERBOARD'); await a.press(); has(a, 'המקום שלך הוא 1'); await b.press(); has(b, 'המקום שלך הוא 2')
await until('QUESTION_OPEN'); await a.press(); has(a, 'שאלה 2', 'סולמית'); assert.equal(a.ask.max, 3)
await a.press('31'); has(a, 'קיבלנו')
await act({ t: 'close' }); await reveal(); await a.press(); has(a, 'נכון מאוד'); await b.press(); has(b, 'לא התקבלה תשובה', 'סופגנייה', 'לביבה')
await until('PODIUM'); await a.press(); has(a, 'מכריזים')
await until('COMPLETED'); await a.press(); has(a, 'סיימת במקום 1', 'נוספו לקמפיין', 'go_to_folder=hangup')
const pts = (await pool.query(`select p.alias, sum(d.delta)::int n from public.gm_score_adjustments d join public.participant_profiles p on p.id=d.profile_id where d.campaign_id=$1 group by 1 order by 1`, [s.camp])).rows
assert.equal(pts.length, 2); assert.ok(pts[0].n > pts[1].n, JSON.stringify(pts))
const d = caller('0503333333'); await d.go(); await d.press(code); await d.press('1'); has(d, 'כבר הסתיים')
const anon = caller(''); await anon.go(); has(anon, 'מספר מזוהה', 'hangup')
assert.equal((await pool.query(`select count(*)::int n from public.gm_r103_callers where phone_key ~ '050'`)).rows[0].n, 0)
console.log('R103 phone call: PASS', pts)
await pool.end()
