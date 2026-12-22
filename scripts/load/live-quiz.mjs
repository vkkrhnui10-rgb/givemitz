// מבחן עומס 3: חידון חי עם 500 שחקנים, דרך הקוד האמיתי של השרת (_shared/live-quiz.mjs, כמו ב-campaign-api) והפונקציות של R72/R76:
// כניסה (שאילתת ההרשאה של השחקן והנפקת טוקן Realtime), תשובה לכל שאלה ברגע אחד, קריאת המצב של השחקן, פעולות המנחה,
// ומסך המקרן לפי קוד. כל השחקנים עונים באותו רגע; החיבור למסד מוגבל ל-POOL חיבורים (ברירת מחדל 40), כמו שרת עמוס.
// שימוש: node scripts/load/live-quiz.mjs [שחקנים=500] [שאלות=5] [POOL=40]
import { localPool, runConcurrent, summary, printTable, topStatements, resetStatements, seedCampaign, sha, uuid, rpcFor } from './lib.mjs'
import { randomBytes } from 'node:crypto'
import { performance } from 'node:perf_hooks'

const N = Number(process.argv[2] ?? 500), Q = Number(process.argv[3] ?? 5), POOL = Number(process.argv[4] ?? 40)
const pool = localPool(POOL)
const L = await import(new URL('../../backend/unified/supabase/functions/_shared/live-quiz.mjs', import.meta.url).href)
// סוד אקראי לריצה הזאת בלבד, כדי שגם הנפקת טוקן ה-Realtime (שקורה בכל כניסה) תימדד. לא נשמר בשום מקום.
const env = { GIVEMITZ_QUIZ_RT_SECRET: randomBytes(32).toString('hex'), SUPABASE_URL: 'http://127.0.0.1:1', GIVEMITZ_PUBLISHABLE_KEY: 'local-load' }
const ctx = { rpc: rpcFor(pool), tokenHash: async (t) => sha(t), respond: (d, st) => ({ status: st, body: d }), env: (k) => env[k], fetch: async () => { throw new Error('אין רשת במבחן') } }

const s = await seedCampaign(pool, { groups: 2 })
const toks = Array.from({ length: N }, () => sha(uuid()))
const ids = (await pool.query(`with p as (insert into public.participant_profiles(campaign_id,alias,group_id) select $1,'שחקן '||g,$3 from generate_series(1,$2) g returning id) select array_agg(id) a from p`, [s.camp, N, s.gids[0]])).rows[0].a
await pool.query(`insert into public.profile_credentials(profile_id,token_hash,expires_at) select unnest($1::uuid[]), unnest($2::text[]), now()+interval '1 day'`, [ids, toks.map(sha)])
await pool.query(`insert into public.participations(run_id,profile_id,campaign_id) select $1, unnest($2::uuid[]), $3`, [s.run, ids, s.camp])

const opts = Array.from({ length: 4 }, (_, i) => ({ id: `o${i + 1}`, text: 'תשובה ' + (i + 1) }))
const quiz = { title: 'חידון עומס', description: '', cover_emoji: '🧪', scheduled_at: null,
  settings: { scoring: 'speed', competition: 'solo', teamScore: 'average', flow: 'board_then_reveal', boardEvery: 1, autoAdvanceSec: 0, shuffleOptions: false, streakBonus: true, lateJoin: true, theme: 'classic', campaign: { affects: true, participation: 10, ratePer100: 1, winners: [50, 30, 20], cap: 200 } },
  questions: Array.from({ length: Q }, (_, i) => ({ id: 'q' + i, kind: 'single', text: 'שאלה ' + (i + 1), options: opts, correct: ['o1'], timeSec: 60, points: 'standard' })) }
const must = (r, what) => { if (r.status !== 200) throw new Error(`${what}: ${r.status} ${JSON.stringify(r.body).slice(0, 120)}`); return r.body }
const saved = must(await L.adminLiveRoute({ action: 'admin-live-save', campaign_id: s.camp, quiz }, s.owner, ctx), 'שמירה')
const started = must(await L.adminLiveRoute({ action: 'admin-live-start', campaign_id: s.camp, quiz_id: saved.id, practice: false }, s.owner, ctx), 'פתיחה')
const run = started.runId
const code = (await pool.query(`select code from public.gm_r72_runs where id=$1`, [run])).rows[0].code
const P = (i, action, b = {}) => L.participantLiveRoute({ action, campaign_id: s.camp, run_id: s.run, profile_id: ids[i], device_token: toks[i], live_run_id: run, ...b }, ctx)
const hostTimes = []
const act = async (a) => {
  const v = must(await L.adminLiveRoute({ action: 'admin-live-host', campaign_id: s.camp, run_id: run }, s.owner, ctx), 'מנחה').view.version
  const t = performance.now(); const r = await L.adminLiveRoute({ action: 'admin-live-act', campaign_id: s.camp, run_id: run, a, expected: v, request_id: uuid() }, s.owner, ctx); hostTimes.push(performance.now() - t)
  const out = must(r, "פעולת מנחה " + a.t); if (process.env.LOAD_DEBUG) console.log(a.t, "->", out.state ?? out.view?.state, out.view?.q ?? out.q ?? ""); return out
}
const all = (fn) => runConcurrent(ids.map((_, i) => async () => { const r = await fn(i); if (r.status !== 200) { const e = new Error(r.body?.code ?? String(r.status)); e.code = r.status; throw e } }), N)
const merge = (acc, r) => { acc.times.push(...r.times); for (const [k, v] of Object.entries(r.errors)) acc.errors[k] = (acc.errors[k] ?? 0) + v; acc.wallMs += r.wallMs; return acc }

await resetStatements(pool)
const rows = []
const join = await all((i) => P(i, 'participant-live-join', { avatar: 'fox.1.1' }))
rows.push(summary(`כניסה + הרשאה + טוקן Realtime (${N} באותו רגע)`, join))
// המנחה מתקדם ב-"next" עד המצב הבא שמעניין (עם R76 כל "next" בהקדמת השאלה חושף תשובה אחת, ואז נפתחת השאלה)
const until = async (want, max = 12) => { let st = null; for (let k = 0; k < max && !want.includes(st); k++) { const o = await act({ t: 'next' }); st = o.state ?? o.view?.state } if (!want.includes(st)) throw new Error('המנחה לא הגיע ל-' + want); return st }
await act({ t: 'start' })
const answers = { times: [], errors: {}, wallMs: 0 }, states = { times: [], errors: {}, wallMs: 0 }, screen = { times: [], errors: {}, wallMs: 0 }
for (let q = 0; q < Q; q++) {
  await until(['QUESTION_OPEN'])
  merge(answers, await all((i) => P(i, 'participant-live-answer', { q, choice: [i % 4 ? 'o1' : 'o2'] })))
  // המקרן ו-20 צופים בודקים את המצב לפי הקוד (כל צופה פעם אחת)
  merge(screen, await runConcurrent(Array.from({ length: 20 }, () => async () => { const r = await L.publicLiveRoute({ action: 'public-live-screen', code }, ctx); if (r.status !== 200) throw new Error(String(r.status)) }), 20))
  await act({ t: 'close' })
  await until(['ANSWER_REVEAL'])
  merge(states, await all((i) => P(i, 'participant-live-state')))
}
const final = await until(['PODIUM', 'COMPLETED'], 20)
const done = { state: final === 'COMPLETED' ? final : await until(['COMPLETED'], 6) }
rows.push(summary(`תשובה (${N} באותו רגע × ${Q} שאלות)`, answers))
rows.push(summary(`מצב השחקן אחרי החשיפה (${N} × ${Q})`, states))
rows.push(summary('מסך המקרן לפי קוד (20 צופים × שאלה)', screen))
rows.push(summary('פעולת מנחה (פתיחה, סגירה, מעבר)', { times: hostTimes, errors: {}, wallMs: 0 }))
const stored = (await pool.query(`select (select count(*) from public.gm_r72_answers where run_id=$1)::int answers, (select count(*) from public.gm_r72_awards where run_id=$1)::int awards`, [run])).rows[0]

console.log(`\n## חידון חי: ${N} שחקנים, ${Q} שאלות, ${POOL} חיבורים למסד\n`)
printTable(rows)
console.log(`\nבמסד: ${stored.answers} תשובות מתוך ${N * Q} (נאבדו ${N * Q - stored.answers}), ${stored.awards} פרסים. מצב סופי: ${done.state ?? done.view?.state ?? '?'}.`)
console.log('\nשאילתות כבדות (pg_stat_statements, לפי זמן כולל):')
for (const q of await topStatements(pool, 10)) console.log(`- ${q.calls} קריאות, ממוצע ${q.mean_ms} מ"ש, מקסימום ${q.max_ms}: ${q.q}`)
if (process.env.LOAD_JSON) (await import('node:fs')).writeFileSync(process.env.LOAD_JSON, JSON.stringify({ N, Q, POOL, rows, stored }, null, 1))
await pool.end()
