// Local DB load check (disposable Postgres on this machine, pool of 40 like a busy edge): N players join and answer at once.
import { randomUUID, createHash } from 'node:crypto'
import { pool, ctx, rpc } from './r72-pg-harness.mjs'
const L = await import(new URL('../../supabase/functions/_shared/live-quiz.mjs', import.meta.url).href)
const N = Number(process.argv[2] || 500), RUNS = Number(process.argv[3] || 1)
const c = ctx({})
const owner = randomUUID()
await pool.query(`insert into auth.users(id,email,email_confirmed_at) values($1,'l@x.test',now())`, [owner])
const org = (await pool.query(`insert into public.organizations(owner_id) values($1) returning id`, [owner])).rows[0].id
const camp = (await pool.query(`insert into public.campaigns(organization_id,slug,name,org_kind,status) values($1,$2,'Load campaign','school','LIVE') returning id`, [org, 'load-' + randomUUID().slice(0, 8)])).rows[0].id
const crun = (await pool.query(`insert into public.campaign_runs(campaign_id,mode,ends_at,participant_limit) values($1,'LIVE',now()+interval '30 days',100000) returning id`, [camp])).rows[0].id
const toks = Array.from({ length: N * RUNS }, () => createHash('sha256').update(randomUUID()).digest('hex'))
const hashes = toks.map((t) => createHash('sha256').update(t).digest('hex'))
const ids = (await pool.query(`with p as (insert into public.participant_profiles(campaign_id,alias) select $1, 'p'||g from generate_series(1,$2) g returning id) select array_agg(id) a from p`, [camp, N * RUNS])).rows[0].a
await pool.query(`insert into public.profile_credentials(profile_id,token_hash,expires_at) select unnest($1::uuid[]), unnest($2::text[]), now()+interval '1 day'`, [ids, hashes])
await pool.query(`insert into public.participations(run_id,profile_id,campaign_id) select $1, unnest($2::uuid[]), $3`, [crun, ids, camp])
const opts = (n) => Array.from({ length: n }, (_, i) => ({ id: `o${i + 1}`, text: 'ת' + i }))
const quiz = { title: 'עומס', description: '', cover_emoji: '🧪', scheduled_at: null, settings: { scoring: 'speed', competition: 'solo', teamScore: 'average', flow: 'board_then_reveal', boardEvery: 1, autoAdvanceSec: 0, shuffleOptions: false, streakBonus: true, lateJoin: true, theme: 'classic', campaign: { affects: true, participation: 10, ratePer100: 1, winners: [50, 30, 20], cap: 200 } },
  questions: Array.from({ length: 5 }, (_, i) => ({ id: 'q' + i, kind: 'single', text: 'ש' + i, options: opts(4), correct: ['o1'], timeSec: 60, points: 'standard' })) }
// the campaign allows 3 open runs; a second campaign would hold the rest
const pct = (a, p) => a[Math.min(a.length - 1, Math.floor(a.length * p))].toFixed(1)
const timed = async (fn) => { const t = performance.now(); const r = await fn(); return [performance.now() - t, r] }
const all = { join: [], answer: [], state: [], act: [] }
const one = async (k) => {
  const z = (await L.adminLiveRoute({ action: 'admin-live-save', campaign_id: camp, quiz }, owner, c)).body
  const run = (await L.adminLiveRoute({ action: 'admin-live-start', campaign_id: camp, quiz_id: z.id, practice: false }, owner, c)).body.runId
  const mine = ids.slice(k * N, (k + 1) * N), mt = toks.slice(k * N, (k + 1) * N)
  const P = (i, action, b) => L.participantLiveRoute({ action, campaign_id: camp, run_id: crun, profile_id: mine[i], device_token: mt[i], live_run_id: run, ...b }, c)
  const res = await Promise.all(mine.map(async (_, i) => { const [ms, r] = await timed(() => P(i, 'participant-live-join', { avatar: 'fox.1.1' })); all.join.push(ms); return r.status }))
  if (res.some((s) => s !== 200)) throw new Error('join failed')
  const act = async (a) => { const v = (await L.adminLiveRoute({ action: 'admin-live-host', campaign_id: camp, run_id: run }, owner, c)).body.view.version; const [ms, r] = await timed(() => L.adminLiveRoute({ action: 'admin-live-act', campaign_id: camp, run_id: run, a, expected: v, request_id: randomUUID() }, owner, c)); all.act.push(ms); if (r.status !== 200) throw new Error(JSON.stringify(r.body)); return r.body }
  await act({ t: 'start' }); await act({ t: 'next' })
  for (let q = 0; q < 5; q++) {
    // the answers come up one at a time, then the clock starts
    for (let i = 0; i < 10 && (await act({ t: 'next' })).state !== 'QUESTION_OPEN'; i++);
    const ans = await Promise.all(mine.map(async (_, i) => { const [ms, r] = await timed(() => P(i, 'participant-live-answer', { q, choice: [i % 4 ? 'o1' : 'o2'] })); all.answer.push(ms); return r.status }))
    if (ans.some((s) => s !== 200)) throw new Error('answer failed ' + ans.find((s) => s !== 200))
    await act({ t: 'close' }); await act({ t: 'next' }); await act({ t: 'next' })
    // every player reads its own numbers once after the reveal
    await Promise.all(mine.map(async (_, i) => { const [ms] = await timed(() => P(i, 'participant-live-state', {})); all.state.push(ms) }))
    if (q < 4) await act({ t: 'next' })
  }
  await act({ t: 'next' }); const done = await act({ t: 'next' })
  const aw = (await pool.query('select count(*)::int n from gm_r72_awards where run_id=$1', [run])).rows[0].n
  const lost = N * 5 - (await pool.query('select count(*)::int n from gm_r72_answers where run_id=$1', [run])).rows[0].n
  return { state: done.state, awards: aw, lostAnswers: lost }
}
const t0 = performance.now()
const out = await Promise.all(Array.from({ length: RUNS }, (_, k) => one(k)))
for (const k of Object.keys(all)) { const a = all[k].sort((x, y) => x - y); console.log(`${k.padEnd(7)} n=${a.length} p50 ${pct(a, 0.5)} ms  p95 ${pct(a, 0.95)} ms  p99 ${pct(a, 0.99)} ms`) }
console.log(JSON.stringify(out), `total ${((performance.now() - t0) / 1000).toFixed(1)} s`)
await pool.end()
