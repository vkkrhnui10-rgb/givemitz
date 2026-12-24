#!/usr/bin/env node
/**
 * סופר קריאות אמיתיות מול המערכת המקומית (scripts/stack/), כדי לבנות את מודל העלות (docs/COST_MODEL_HE.md).
 * רץ רק מול השער המקומי (gmlocal...supabase.co שמצביע ל-127.0.0.1) ומסרב לכל כתובת אחרת. אין כאן סוד:
 * המנהל נרשם עם אימייל וסיסמה אקראיים שלא נשמרים, והמפתח הציבורי הוא sb_publishable_local.
 *
 *   NO_PROXY='*' NODE_EXTRA_CA_CERTS=/tmp/gm-stack/ca.pem node scripts/cost/journey-calls.mjs [משתתפים=20] [דיווחים=3] [שחקנים=8] [שאלות=5]
 *   GM_COST_PSQL=1   (רשות) גם הפרש pg_stat_statements וגודל השורות במסד, דרך psql ל-127.0.0.1:54397
 *
 * המסע: מנהל נרשם, יוצר קמפיין (3 קבוצות, משימה עם אישור ידני), מפעיל. כל משתתף: צפייה בדף, הצטרפות, דיווחים, כניסה חוזרת
 * לדף כמשתתף רשום, ופתיחת האזור האישי. המנהל פותח את תור האישורים ומאשר. חידון: שמירה, פתיחה, שחקנים נכנסים ועונים.
 * לכל קריאה נרשמים: נתיב, פעולה, סטטוס, בתים שנשלחו ובתים שחזרו. בסוף: יומן השער (/__log) בחלון הזמן של כל קריאה,
 * כדי לספור גם את הקריאות הפנימיות שהפונקציה עשתה למסד.
 */
import { randomUUID, randomBytes } from 'node:crypto'
import { execFileSync } from 'node:child_process'

const HOST = 'gmlocal0000000000000.supabase.co'
const BASE = `https://${HOST}`, SITE = 'https://localhost', KEY = 'sb_publishable_local'
const [N = 20, R = 3, PLAYERS = 8, QS = 5] = process.argv.slice(2).map(Number)
const PSQL = process.env.GM_COST_PSQL === '1'
if (!/^https:\/\/gmlocal0+\.supabase\.co$/.test(BASE)) { console.error('מסרב: רק המערכת המקומית'); process.exit(2) }

const calls = []
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
async function call(kind, path, { body, token, method = 'POST', label } = {}) {
  const url = path.startsWith('http') ? path : BASE + path
  if (new URL(url).hostname !== HOST) throw new Error('מסרב: כתובת לא מקומית ' + url)
  const data = body === undefined ? undefined : JSON.stringify(body)
  const headers = { apikey: KEY, origin: SITE, ...(data ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: 'Bearer ' + token } : {}) }
  const s = Date.now()
  const res = await fetch(url, { method, headers, body: data })
  const buf = Buffer.from(await res.arrayBuffer())
  const e = Date.now()
  const row = { kind, label: label ?? body?.action ?? path.split('/').slice(-1)[0], path: new URL(url).pathname, s, e, status: res.status, reqBytes: data ? Buffer.byteLength(data) : 0, resBytes: buf.length }
  calls.push(row)
  let json = null; try { json = JSON.parse(buf.toString()) } catch { /* לא JSON */ }
  return { status: res.status, json }
}
const fn = (kind, name, body, token, label) => call(kind, `/functions/v1/${name}`, { body, token, label })
const ok = (r, what, want = [200]) => { if (!want.includes(r.status)) throw new Error(`${what}: ${r.status} ${JSON.stringify(r.json).slice(0, 300)}`); return r.json }
const psql = (sql) => execFileSync('psql', ['-X', '-q', '-At', '-h', '127.0.0.1', '-p', '54397', '-U', 'postgres', '-d', 'gm_chain', '-c', sql], { encoding: 'utf8', maxBuffer: 64 << 20 }).trim()

const pssBefore = PSQL ? new Map(psql(`select userid||':'||dbid||':'||queryid||'|'||calls||'|'||total_exec_time from pg_stat_statements`).split('\n').filter(Boolean).map((l) => { const [q, c, t] = l.split('|'); return [q, { c: +c, t: +t }] })) : null
const T0 = Date.now()

// ---------- מנהל ----------
const email = `cost-${randomUUID().slice(0, 8)}@example.com`
const signup = ok(await call('manager', '/auth/v1/signup', { body: { email, password: randomUUID() }, label: 'auth-signup' }), 'הרשמה')
const owner = signup.access_token
const draft = { name: `עלות ${randomUUID().slice(0, 6)}`, org_kind: 'community', competition: 'group', duration_hours: 72, start_mode: 'now',
  groups: [{ name: 'א', color: 'spark' }, { name: 'ב', color: 'sky' }, { name: 'ג', color: 'sun' }],
  tasks: [{ kind: 'good-deed', title: 'מעשה טוב', points: 10, repeat: 'unlimited', approval: 'MANUAL' }] }
const created = ok(await fn('manager', 'campaign-api', { action: 'create-campaign', client_request_id: randomUUID(), draft }, owner), 'יצירה')
const cid = created.campaign_id
ok(await fn('manager', 'campaign-api', { action: 'get-admin-campaign', campaign_id: cid }, owner), 'קמפיין')
ok(await fn('manager', 'campaign-api', { action: 'activate-free', campaign_id: cid }, owner), 'הפעלה')
const { campaign } = ok(await fn('manager', 'campaign-api', { action: 'get-admin-campaign', campaign_id: cid }, owner), 'קמפיין')
const run = campaign.run_id, slug = campaign.slug, groups = campaign.groups
// מסלול בתשלום (80 או 350 משתתפים) לא אפשרי כאן בלי ספק תשלום. עם GM_COST_PSQL=1 ויותר מ-10 משתתפים, מגדילים את המכסה
// של הריצה של הקמפיין הזה בלבד (נתוני בדיקה שהסקריפט יצר עכשיו), כמו שהפעלה בתשלום הייתה עושה.
if (N > 10) { if (!PSQL) { console.error('יותר מ-10 משתתפים דורש GM_COST_PSQL=1 (מכסת קמפיין חינמי היא 10)'); process.exit(2) } psql(`update public.campaign_runs set mode='LIVE', participant_limit=${Math.min(350, Math.max(N, 80))} where id='${run}' and campaign_id='${cid}'`); psql(`update public.campaigns set status='LIVE' where id='${cid}' and status='FREE_ACTIVE'`) }
const { catalog } = ok(await fn('manager', 'campaign-api', { action: 'admin-mission-catalog', campaign_id: cid }, owner), 'משימות')
const mission = catalog.missions[0]
const T_MANAGER = Date.now()

// ---------- צפייה ציבורית: מחכים לקובץ הציבורי הראשון ----------
const snapPath = `/storage/v1/object/public/givemitz-public-snapshots/snapshots-v2/${slug}.json`
async function waitSnap(pred, max = 120_000) {
  const until = Date.now() + max
  while (Date.now() < until) {
    const r = await call('snapshot-wait', snapPath, { method: 'GET' })
    if (r.status === 200 && pred(r.json)) return r.json
    await sleep(1000)
  }
  throw new Error('הקובץ הציבורי לא התעדכן')
}
const snap0 = await waitSnap(() => true)
const published = new Set()
let watching = PSQL
const watcher = (async () => { while (watching) { try { const v = psql(`select coalesce(published_at::text,'') from public.gm_public_snapshot_jobs where campaign_id='${cid}'`); if (v) published.add(v) } catch { /* נמשיך */ } await sleep(400) } })()

// ---------- משתתפים ----------
const people = []
const T_P0 = Date.now()
for (let i = 0; i < N; i++) {
  // צפייה ראשונה בדף: הקובץ הציבורי + חידונים קרובים (src/features/quiz/Teaser.tsx)
  await call('viewer', snapPath, { method: 'GET', label: 'snapshot-v2 GET' })
  ok(await fn('viewer', 'campaign-api', { action: 'public-live-teasers', campaign_id: cid }), 'חידונים')
  // הצטרפות (Turnstile מקומי)
  const en = ok(await fn('participant', 'campaign-api', { action: 'enroll-participant', campaign_id: cid, run_id: run, alias: `משתתף ${i + 1} ${randomUUID().slice(0, 4)}`, group_id: groups[i % groups.length].id, challenge: 'local-test-token-' + Date.now(), enrollment_key: randomBytes(32).toString('hex') }), 'הצטרפות', [200, 201])
  const p = { profile: en.profile_id, token: en.device_token, recovery: en.recovery_key, subs: [] }
  people.push(p)
  for (let k = 0; k < R; k++) {
    const r = ok(await fn('participant', 'campaign-api', { action: 'submit-report-batch', reports: [{ campaign_id: cid, run_id: run, mission_id: mission.id, profile_id: p.profile, device_token: p.token, client_request_id: randomUUID(), quantity: 1, answers: { quantity: 1 } }] }), 'דיווח')
    if (r.results?.[0]?.submission_id) p.subs.push(r.results[0].submission_id)
  }
  // כניסה חוזרת לדף כמשתתף רשום: קובץ ציבורי, חידונים, משימות (useMissionRules), התקדמות (PersonalGoal)
  await call('participant-visit', snapPath, { method: 'GET', label: 'snapshot-v2 GET' })
  ok(await fn('participant-visit', 'campaign-api', { action: 'public-live-teasers', campaign_id: cid }), 'חידונים')
  ok(await fn('participant-visit', 'campaign-api', { action: 'participant-missions', run_id: run, profile_id: p.profile, device_token: p.token }), 'משימות')
  ok(await fn('participant-visit', 'campaign-api', { action: 'participant-progress', run_id: run, profile_id: p.profile, device_token: p.token }), 'התקדמות')
  // אזור אישי: הישגים ומקום אישי (participantKit.ts)
  await fn('personal-area', 'campaign-api', { action: 'participant-achievements', run_id: run, profile_id: p.profile, device_token: p.token })
  await fn('personal-area', 'campaign-api', { action: 'participant-private-rank', run_id: run, profile_id: p.profile, device_token: p.token })
}
// שחזור אחד ממכשיר אחר
const rec = ok(await fn('participant', 'campaign-api', { action: 'recover-profile', campaign_id: cid, recovery_key: people[0].recovery }), 'שחזור')
if (rec.device_token) people[0].token = rec.device_token // השחזור מבטל את המכשיר הקודם
const T_P1 = Date.now()

// ---------- המנהל מאשר ----------
ok(await fn('manager-approve', 'campaign-api', { action: 'admin-submission-queue', campaign_id: cid, status: 'ALL' }, owner), 'תור')
const subs = people.flatMap((p) => p.subs)
for (let i = 0; i < subs.length; i += 20) ok(await fn('manager-approve', 'campaign-api', { action: 'approve-submissions-batch', submission_ids: subs.slice(i, i + 20) }, owner), 'אישור')
const T_APPROVED = Date.now()
const snap1 = await waitSnap((d) => (d.groups ?? []).reduce((a, g) => a + (g.points ?? 0), 0) >= subs.length * 10)
const T_SNAP = Date.now()

// ---------- חידון ----------
const opts = Array.from({ length: 4 }, (_, i) => ({ id: `o${i + 1}`, text: 'תשובה ' + (i + 1) }))
const quiz = { title: 'חידון עלות', description: '', cover_emoji: '🧪', scheduled_at: null,
  settings: { scoring: 'speed', competition: 'solo', teamScore: 'average', flow: 'board_then_reveal', boardEvery: 1, autoAdvanceSec: 0, shuffleOptions: false, streakBonus: true, lateJoin: true, theme: 'classic', campaign: { affects: true, participation: 10, ratePer100: 1, winners: [50, 30, 20], cap: 200 } },
  questions: Array.from({ length: QS }, (_, i) => ({ id: 'q' + i, kind: 'single', text: 'שאלה ' + (i + 1), options: opts, correct: ['o1'], timeSec: 60, points: 'standard' })) }
const T_Q0 = Date.now()
let quizOk = true, quizErr = ''
try {
  const saved = ok(await fn('quiz-host', 'campaign-api', { action: 'admin-live-save', campaign_id: cid, quiz }, owner), 'שמירת חידון')
  const started = ok(await fn('quiz-host', 'campaign-api', { action: 'admin-live-start', campaign_id: cid, quiz_id: saved.id, practice: false }, owner), 'פתיחת חידון')
  const rid = started.runId
  ok(await fn('quiz-screen', 'campaign-api', { action: 'public-live-screen', code: started.code }), 'מסך')
  const players = people.slice(0, PLAYERS)
  const P = (pl, action, extra = {}) => fn('quiz-player', 'campaign-api', { action, campaign_id: cid, run_id: run, profile_id: pl.profile, device_token: pl.token, live_run_id: rid, ...extra })
  for (const pl of players) { ok(await fn('quiz-player', 'campaign-api', { action: 'public-live-lookup', code: started.code }), 'קוד'); ok(await P(pl, 'participant-live-join', { avatar: 'fox.1.1' }), 'כניסה לחידון') }
  let curQ = 0
  const act = async (a) => {
    const hv = ok(await fn('quiz-host', 'campaign-api', { action: 'admin-live-host', campaign_id: cid, run_id: rid }, owner), 'מנחה').view
    const v = hv.version; curQ = hv.question?.index ?? curQ
    const r = await fn('quiz-host', 'campaign-api', { action: 'admin-live-act', campaign_id: cid, run_id: rid, a, expected: v, request_id: randomUUID() }, owner)
    if (a.t === 'close' && r.status === 409) return null // כל השחקנים ענו: השאלה נסגרה מעצמה
    const o = ok(r, 'פעולה ' + a.t)
    curQ = o.view?.question?.index ?? o.question?.index ?? curQ
    return o.state ?? o.view?.state
  }
  let st = await act({ t: 'start' })
  const answered = new Set()
  for (let k = 0; k < QS * 12 && st !== 'COMPLETED'; k++) {
    if (st === 'QUESTION_OPEN' && !answered.has(curQ)) {
      answered.add(curQ)
      for (const pl of players) ok(await P(pl, 'participant-live-answer', { q: curQ, choice: ['o1'] }), 'תשובה')
      for (const pl of players) ok(await P(pl, 'participant-live-state'), 'מצב')
      ok(await fn('quiz-screen', 'campaign-api', { action: 'public-live-screen', code: started.code }), 'מסך')
      st = (await act({ t: 'close' })) ?? st
    } else { if (st === 'QUESTION_INTRO') await sleep(1500); st = await act({ t: 'next' }) }
    if (process.env.GM_COST_DEBUG) console.error('k', k, curQ, st)
  }
  if (answered.size !== QS) { quizOk = false; quizErr = `נענו ${answered.size} מתוך ${QS} שאלות` }
  if (st !== 'COMPLETED') { quizOk = false; quizErr = 'החידון לא הגיע לסיום: ' + st }
} catch (e) { quizOk = false; quizErr = String(e.message) }
const T_Q1 = Date.now()
watching = false; await watcher

// ---------- יומן השער: קריאות פנימיות בחלון של כל קריאה ----------
await sleep(500)
const log = await (await fetch(SITE + '/__log')).json()
const PUBLISHER = /^\/rpc\/(gm_claim_public_revocations|gm_claim_public_snapshots|gm_r67_claim_city_snapshots|gm_complete_public|gm_public_snapshot|gm_r67_|gm_snapshot)|^publisher|^tick/
const mineFn = new Set(calls.filter((c) => c.path.startsWith('/functions/')).map((c) => c.s))
const fnLog = log.filter((r) => r.t >= T0 && String(r.p).startsWith('/functions/v1/'))
const inner = log.filter((r) => r.t >= T0 && !String(r.p).startsWith('/functions/') && !PUBLISHER.test(String(r.p)))
for (const c of calls) c.inner = inner.filter((r) => r.t >= c.s - 2 && r.t <= c.e + 2).length

// ---------- סיכום ----------
const by = (rows, key) => { const m = new Map(); for (const r of rows) { const k = key(r); const x = m.get(k) ?? { n: 0, req: 0, res: 0, ms: 0, inner: 0, bad: 0 }; x.n++; x.req += r.reqBytes; x.res += r.resBytes; x.ms += r.e - r.s; x.inner += r.inner ?? 0; if (r.status >= 400) x.bad++; m.set(k, x) } return m }
const table = (m) => [...m].map(([k, x]) => `| ${k} | ${x.n} | ${Math.round(x.req / x.n)} | ${Math.round(x.res / x.n)} | ${Math.round(x.ms / x.n)} | ${(x.inner / x.n).toFixed(1)} | ${x.bad} |`).join('\n')
const head = '| קריאה | פעמים | בתים נשלחו (ממוצע) | בתים חזרו (ממוצע) | מ"ש (ממוצע) | קריאות פנימיות למסד (ממוצע) | 4xx/5xx |\n|---|---|---|---|---|---|---|'
const real = calls.filter((c) => c.kind !== 'snapshot-wait')
console.log(`# מדידה: ${new Date(T0).toISOString()} עד ${new Date().toISOString()}`)
console.log(`משתתפים ${N}, דיווחים לכל משתתף ${R}, שחקנים בחידון ${PLAYERS}, שאלות ${QS}. קמפיין ${slug}.`)
for (const kind of [...new Set(real.map((c) => c.kind))]) {
  const rows = real.filter((c) => c.kind === kind)
  console.log(`\n## ${kind} (${rows.length} קריאות)\n${head}\n${table(by(rows, (r) => r.label))}`)
}
const fnMine = real.filter((c) => c.path.startsWith('/functions/'))
console.log(`\n## סכומים`)
console.log(`- קריאות לפונקציות (Edge) שלי: ${fnMine.length}. ביומן השער בחלון הריצה: ${fnLog.length} (כולל סוכנים אחרים שרצו במקביל, אם היו).`)
console.log(`- קריאות לקובץ הציבורי (Storage): ${real.filter((c) => c.path.includes('/storage/')).length}, גודל הקובץ: בהתחלה ${Buffer.byteLength(JSON.stringify(snap0))} בתים, אחרי ${subs.length} דיווחים מאושרים ${Buffer.byteLength(JSON.stringify(snap1))} בתים.`)
console.log(`- הזמן מהאישור האחרון עד שהנקודות הופיעו בקובץ הציבורי: ${((T_SNAP - T_APPROVED) / 1000).toFixed(1)} שניות.`)
console.log(`- חידון: ${quizOk ? 'הגיע לסיום' : 'נכשל: ' + quizErr}.`)
console.log(`- תשובות 4xx/5xx: ${real.filter((c) => c.status >= 400).map((c) => `${c.label} ${c.status}`).join(', ') || 'אין'}.`)
if (PSQL) {
  console.log(`- פרסומים של הקובץ הציבורי לקמפיין הזה בזמן הריצה (${((T_Q1 - T_P0) / 1000).toFixed(0)} שניות): ${published.size} ערכים שונים של published_at (כל אחד = 2 העלאות JSON ל-Storage, ועוד קובץ הגדרות כשהן משתנות).`)
  const rows = psql(`with t as (select c.table_name from information_schema.columns c join information_schema.tables x using(table_schema,table_name) where c.table_schema='public' and c.column_name='campaign_id' and x.table_type='BASE TABLE')
    select string_agg(format('select %L t, count(*) n, coalesce(sum(pg_column_size(x.*)),0) b from public.%I x where campaign_id=%L', table_name, table_name, '${cid}'), ' union all ') from t`)
  const sizes = psql(`select t||'|'||n||'|'||b from (${rows}) q where n>0 order by b desc`).split('\n').filter(Boolean).map((l) => l.split('|'))
  console.log(`\n## שורות הקמפיין במסד (בלי אינדקסים)\n| טבלה | שורות | בתים |\n|---|---|---|\n${sizes.map(([t, n, b]) => `| ${t} | ${n} | ${b} |`).join('\n')}\n| **סך הכול** | ${sizes.reduce((a, x) => a + +x[1], 0)} | ${sizes.reduce((a, x) => a + +x[2], 0)} |`)
  const after = psql(`select userid||':'||dbid||':'||queryid||'|'||calls||'|'||total_exec_time||'|'||coalesce(substring(query from 'public"?\\."?([a-z0-9_]+)'),'')||' :: '||regexp_replace(left(query,90),'\\s+',' ','g') from pg_stat_statements`).split('\n').filter(Boolean).map((l) => { const [q, c, t, ...s] = l.split('|'); const b = pssBefore.get(q) ?? { c: 0, t: 0 }; return { q: s.join('|'), dc: +c - b.c, dt: +t - b.t } }).filter((x) => x.dc > 0)
  const top = after.sort((a, b) => b.dt - a.dt).slice(0, 12)
  console.log(`\n## pg_stat_statements בחלון הריצה (מסד משותף: כולל גם עבודה של סוכנים אחרים ושל השעון)\nסך הכול: ${after.reduce((a, x) => a + x.dc, 0)} הרצות, ${after.reduce((a, x) => a + x.dt, 0).toFixed(0)} מ"ש.\n| הרצות | מ"ש סה"כ | שאילתה |\n|---|---|---|\n${top.map((x) => `| ${x.dc} | ${x.dt.toFixed(1)} | \`${x.q.replace(/\|/g, '/').replace(/`/g, "'")}\` |`).join('\n')}`)
}
console.log(`\nJSON ${JSON.stringify({ N, R, PLAYERS, QS, slug, quizOk, snapBytes: [Buffer.byteLength(JSON.stringify(snap0)), Buffer.byteLength(JSON.stringify(snap1))], publishes: published.size, windowSec: (T_Q1 - T_P0) / 1000, perKind: Object.fromEntries([...new Set(real.map((c) => c.kind))].map((k) => [k, Object.fromEntries(by(real.filter((c) => c.kind === k), (r) => r.label))])) })}`)
