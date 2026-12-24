// עומס על המערכת המקומית המלאה (scripts/stack): שער, פונקציות Deno, PostgREST ו-Postgres. מקומי בלבד.
// כל קריאה עוברת דרך השער כמו מטלפון אמיתי, ונמדדת גם אצל הלקוח וגם ביומן השער (ms לכל קריאה).
// אין כאן סוד: המפתח הציבורי המקומי sb_publishable_local, ומנהלים נרשמים עם סיסמה אקראית שלא נשמרת.
import https from 'node:https'
import http from 'node:http'
import dns from 'node:dns/promises'
import { readFileSync, statSync, openSync, readSync, closeSync, readdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { cpus } from 'node:os'
import { randomUUID, randomBytes } from 'node:crypto'
import { performance } from 'node:perf_hooks'
import { isLocalStackUrl, isLocalHost, pct } from './stats.mjs'
export { pct, randomUUID, randomBytes }

export const HOST = process.env.GM_STACK_HOST ?? 'gmlocal0000000000000.supabase.co'
export const BASE = `https://${HOST}`
export const SITE = 'https://localhost'
const KEY = 'sb_publishable_local'
const PG = { host: process.env.GM_STACK_PGHOST ?? '127.0.0.1', port: process.env.GM_STACK_PGPORT ?? '54397' }

/** מסרבים לכל יעד שאינו המערכת המקומית: שם השער חייב להיות מקומי ולהצביע ל-127.0.0.1, וגם המסד. */
export async function refuseNonLocal() {
  if (!isLocalStackUrl(BASE) || !isLocalStackUrl(SITE)) { console.error(`מסרב: ${BASE} אינו השער המקומי`); process.exit(2) }
  const a = await dns.lookup(HOST).catch(() => null)
  if (!a || a.address !== '127.0.0.1') { console.error(`מסרב: ${HOST} לא מצביע ל-127.0.0.1 (${a?.address ?? 'לא נמצא'})`); process.exit(2) }
  if (!isLocalHost(PG.host)) { console.error(`מסרב: מסד ${PG.host} אינו מקומי`); process.exit(2) }
}

const ca = readFileSync(process.env.GM_STACK_CA ?? '/tmp/gm-stack/ca.pem')
// כל טלפון הוא חיבור משלו; כאן מאגר חיבורים משותף ופתוח, עד maxSockets בבת אחת (כמו מאות טלפונים)
export const agent = new https.Agent({ keepAlive: true, maxSockets: Number(process.env.GM_LOAD_SOCKETS ?? 256), ca })
const httpAgent = new http.Agent({ keepAlive: true, maxSockets: 256 })
const DIRECT = Number(process.env.GM_LOAD_FN_PORT ?? 0)
if (DIRECT && !(DIRECT >= 9200 && DIRECT <= 9299)) { console.error('מסרב: GM_LOAD_FN_PORT חייב להיות עותק מקומי על 9200-9299'); process.exit(2) }

/** מדידה לכל פעולה: זמנים אצל הלקוח וקודי תשובה. */
export const rec = new Map()
export const callsBy = new Map() // מי -> מספר קריאות
export const mine = [] // כל קריאה שלי: פעולה, זמן התחלה (שעון קיר), משך; כדי למצוא אותה ביומן המשותף של השער
function note(label, ms, status, t, fnPath) {
  if (fnPath) mine.push({ label, t, ms })
  let r = rec.get(label); if (!r) rec.set(label, (r = { times: [], codes: {} }))
  r.times.push(ms); r.codes[status] = (r.codes[status] ?? 0) + 1
}
/** בקשה אחת דרך השער. ip: כתובת הרשת שהשער מעביר לפונקציה (cf-connecting-ip), כדי לדמות טלפונים שונים או רשת אחת. */
export function req(method, path, { body, token, ip, label, who } = {}) {
  const url = new URL(path.startsWith('http') ? path : BASE + path)
  if (url.hostname !== HOST && url.hostname !== 'localhost') throw new Error('מסרב: כתובת לא מקומית ' + url)
  const data = body === undefined ? null : Buffer.from(JSON.stringify(body))
  const headers = { apikey: KEY, origin: SITE, ...(data ? { 'content-type': 'application/json', 'content-length': data.length } : {}), ...(token ? { authorization: 'Bearer ' + token } : {}), ...(ip ? { 'x-test-ip': ip } : {}) }
  const name = label ?? body?.action ?? url.pathname.split('/').slice(-1)[0]
  if (who !== undefined) callsBy.set(who, (callsBy.get(who) ?? 0) + 1)
  const fnPath = url.pathname.startsWith('/functions/')
  // ניסוי לפני/אחרי: עותק נוסף של campaign-api שהרמתי בעצמי על פורט 9200-9299 (בלי השער). השער מוסיף cf-connecting-ip, אז כאן מוסיפים אותו.
  const direct = DIRECT && url.pathname === '/functions/v1/campaign-api'
  return new Promise((resolve) => {
    const s = performance.now(), t = Date.now()
    const q = direct
      ? http.request({ host: '127.0.0.1', port: DIRECT, path: url.pathname, method, agent: httpAgent, headers: { host: url.hostname, ...headers, 'cf-connecting-ip': ip ?? '203.0.113.7' } }, onRes)
      : https.request({ host: '127.0.0.1', servername: url.hostname, port: 443, path: url.pathname + url.search, method, agent, headers: { host: url.hostname, ...headers } }, onRes)
    function onRes(res) {
      const c = []; res.on('data', (d) => c.push(d)); res.on('end', () => {
        const ms = performance.now() - s; note(name, ms, res.statusCode, t, fnPath)
        let json = null; try { json = JSON.parse(Buffer.concat(c).toString()) } catch { /* לא JSON */ }
        resolve({ status: res.statusCode, json, ms, retryAfter: res.headers['retry-after'] })
      })
    }
    q.setTimeout(60_000, () => q.destroy(new Error('timeout')))
    q.on('error', (e) => { const ms = performance.now() - s; note(name, ms, 'ERR ' + (e.code ?? e.message)); resolve({ status: 0, json: null, ms, error: String(e.message) }) })
    q.end(data)
  })
}
export const fn = (name, body, opts = {}) => req('POST', `/functions/v1/${name}`, { ...opts, body })
export const api = (body, opts) => fn('campaign-api', body, opts)
export const ok = (r, what, want = [200, 201]) => { if (!want.includes(r.status)) throw new Error(`${what}: ${r.status} ${JSON.stringify(r.json).slice(0, 300)}`); return r.json }
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
export const rand = (a, b) => a + Math.random() * (b - a)
/** כתובת רשת לבדיקות (198.18.0.0/15, שמורה לבדיקות): משתתף i מקבל כתובת משלו. */
export const testIp = (i) => `198.18.${(i >> 8) & 255}.${i & 255}`

/** psql למסד המקומי של המערכת בלבד. */
export function psql(sql) {
  return execFileSync('psql', ['-X', '-q', '-At', '-F', '\t', '-h', PG.host, '-p', PG.port, '-U', 'postgres', '-d', 'gm_chain', '-c', sql], { encoding: 'utf8', maxBuffer: 256 << 20 }).trim()
}

/** מנהל חדש וקמפיין חי עם מכסה גדולה. המכסה מוגדלת ב-SQL רק לריצה שהסקריפט יצר עכשיו (כמו הפעלה בתשלום). */
export async function newCampaign({ limit, groups = 4, tag = 'עומס', approval = 'MANUAL', ip } = {}) {
  const email = `load-${randomUUID().slice(0, 12)}@example.com`
  const owner = ok(await req('POST', '/auth/v1/signup', { body: { email, password: randomUUID() }, label: 'auth-signup', ip }), 'הרשמה').access_token
  const draft = { name: `${tag} ${randomUUID().slice(0, 6)}`, org_kind: 'community', competition: 'group', duration_hours: 72, start_mode: 'now',
    groups: Array.from({ length: groups }, (_, i) => ({ name: 'קבוצה ' + (i + 1), color: ['spark', 'sky', 'sun', 'coral'][i % 4] })),
    tasks: [{ kind: 'good-deed', title: 'מעשה טוב', points: 10, repeat: 'unlimited', approval }] }
  const cid = ok(await api({ action: 'create-campaign', client_request_id: randomUUID(), draft }, { token: owner, ip }), 'יצירה').campaign_id
  ok(await api({ action: 'activate-free', campaign_id: cid }, { token: owner, ip }), 'הפעלה')
  const { campaign } = ok(await api({ action: 'get-admin-campaign', campaign_id: cid }, { token: owner, ip }), 'קמפיין')
  if (limit > 10) {
    psql(`update public.campaign_runs set mode='LIVE', participant_limit=${Number(limit)} where id='${campaign.run_id}' and campaign_id='${cid}'`)
    psql(`update public.campaigns set status='LIVE' where id='${cid}' and status='FREE_ACTIVE'`)
  }
  const { catalog } = ok(await api({ action: 'admin-mission-catalog', campaign_id: cid }, { token: owner, ip }), 'משימות')
  return { owner, cid, run: campaign.run_id, slug: campaign.slug, groups: campaign.groups, mission: catalog.missions[0] }
}
export async function enroll(c, i, { ip, who } = {}) {
  const r = await api({ action: 'enroll-participant', campaign_id: c.cid, run_id: c.run, alias: `שחקן ${i + 1} ${randomUUID().slice(0, 4)}`, group_id: c.groups[i % c.groups.length].id, challenge: 'local-test-token-' + Date.now(), enrollment_key: randomBytes(32).toString('hex') }, { ip, who })
  return r.status === 200 || r.status === 201 ? { i, ip, profile: r.json.profile_id, token: r.json.device_token } : { i, ip, error: r.status, body: r.json }
}
export const snapPath = (slug) => `/storage/v1/object/public/givemitz-public-snapshots/snapshots-v2/${slug}.json`

/** pg_stat_statements: אין איפוס על המסד המשותף. צילום לפני ואחרי והפרש. */
export function pssSnap() {
  const m = new Map()
  for (const l of psql(`select userid||':'||dbid||':'||queryid, calls, total_exec_time, rows, regexp_replace(left(query,140),'\\s+',' ','g') from pg_stat_statements`).split('\n').filter(Boolean)) {
    const [k, c, t, r, q] = l.split('\t'); m.set(k, { c: +c, t: +t, r: +r, q })
  }
  const info = psql(`select dealloc from pg_stat_statements_info`)
  const db = psql(`select xact_commit, xact_rollback, deadlocks, temp_bytes from pg_stat_database where datname='gm_chain'`).split('\t').map(Number)
  const tabs = new Map(psql(`select relname, seq_scan, seq_tup_read, coalesce(idx_scan,0), n_live_tup from pg_stat_user_tables where schemaname='public'`).split('\n').filter(Boolean).map((l) => { const [n, ss, st, is, live] = l.split('\t'); return [n, { ss: +ss, st: +st, is: +is, live: +live }] }))
  return { m, dealloc: +info, db, tabs }
}
export function pssDiff(a, b, top = 15) {
  const rows = []
  for (const [k, x] of b.m) { const y = a.m.get(k) ?? { c: 0, t: 0, r: 0 }; const dc = x.c - y.c; if (dc > 0) rows.push({ q: x.q, dc, dt: x.t - y.t, mean: (x.t - y.t) / dc }) }
  return { total: rows.reduce((s, x) => s + x.dt, 0), calls: rows.reduce((s, x) => s + x.dc, 0), byTotal: [...rows].sort((p, q) => q.dt - p.dt).slice(0, top),
    bySlow: rows.filter((x) => x.dc >= 5).sort((p, q) => q.mean - p.mean).slice(0, 8), evicted: b.dealloc - a.dealloc,
    commits: b.db[0] - a.db[0], rollbacks: b.db[1] - a.db[1], deadlocks: b.db[2] - a.db[2], tempBytes: b.db[3] - a.db[3],
    // סריקות מלאות: טבלאות שבהן נקראו הכי הרבה שורות בסריקה מלאה בזמן הריצה (סימן לאינדקס חסר)
    seq: [...b.tabs].map(([n, x]) => { const y = a.tabs.get(n) ?? { ss: 0, st: 0, is: 0 }; return { n, ss: x.ss - y.ss, st: x.st - y.st, is: x.is - y.is, live: x.live } }).filter((x) => x.st > 0).sort((p, q) => q.st - p.st).slice(0, 8) }
}

/** יומן PostgreSQL: רק הבתים שנוספו מאז נקודת ההתחלה (הקובץ גדול). מחפשים 40001 ונעילות. */
const PGLOG = process.env.GM_STACK_PGLOG ?? '/tmp/gm-load-stack/pg.log'
export const pgLogMark = () => { try { return statSync(PGLOG).size } catch { return -1 } }
export function pgLogSince(mark, max = 64 << 20) {
  if (mark < 0) return null
  const size = statSync(PGLOG).size, n = Math.min(size - mark, max), buf = Buffer.alloc(Math.max(0, n)), fd = openSync(PGLOG, 'r')
  readSync(fd, buf, 0, n, mark); closeSync(fd)
  const t = buf.toString()
  const count = (re) => (t.match(re) ?? []).length
  return { bytes: size - mark, errors: count(/\] ERROR: {2}/g), s40001: count(/ERROR: {2}(could not serialize|Version)/g), deadlock: count(/deadlock detected/g), lockWait: count(/still waiting for/g), sample: [...new Set((t.match(/\] ERROR: {2}[^\n]{0,90}/g) ?? []).map((x) => x.slice(10)))].slice(0, 8) }
}

/** מעבד לפי תהליך (מ-/proc): השער, campaign-api, המפרסם, PostgREST, Postgres, והלקוח הזה. אחוז מליבה אחת. */
const CLK = 100
function procs() {
  const out = {}
  for (const d of readdirSync('/proc')) {
    if (!/^\d+$/.test(d)) continue
    let cmd = ''; try { cmd = readFileSync(`/proc/${d}/cmdline`, 'utf8').replace(/\0/g, ' ') } catch { continue }
    const k = /gateway\.mjs/.test(cmd) ? 'gateway' : /functions\/campaign-api\//.test(cmd) ? 'campaign-api' : /functions\/snapshot-publisher\//.test(cmd) ? 'publisher'
      : /functions\//.test(cmd) && /deno/.test(cmd) ? 'other-functions' : /postgrest/.test(cmd) ? 'postgrest' : /^postgres/.test(cmd) || /bin\/postgres /.test(cmd) ? 'postgres' : +d === process.pid ? 'load-client' : null
    if (!k) continue
    try { const f = readFileSync(`/proc/${d}/stat`, 'utf8').split(') ')[1].split(' '); out[d] = { k, t: +f[11] + +f[12] } } catch { /* נעלם */ }
  }
  return out
}
const machine = () => { const f = readFileSync('/proc/stat', 'utf8').split('\n')[0].split(/\s+/).slice(1).map(Number); return { idle: f[3] + f[4], all: f.reduce((a, b) => a + b, 0) } }
export function cpuSampler(everyMs = 1000) {
  let prev = procs(), pm = machine(); const series = []
  const iv = setInterval(() => {
    const cur = procs(), cm = machine(), by = {}
    for (const [pid, x] of Object.entries(cur)) by[x.k] = (by[x.k] ?? 0) + (x.t - (prev[pid]?.t ?? x.t)) / CLK / (everyMs / 1000) * 100
    by.machineBusy = (1 - (cm.idle - pm.idle) / Math.max(1, cm.all - pm.all)) * 100
    // כל השאר: סוכנים אחרים על אותה מכונה (vitest, tsc), הקרנל וכו'. באחוז מליבה אחת, כמו התהליכים
    by.others = Math.max(0, by.machineBusy * cpus().length - Object.entries(by).filter(([k]) => k !== 'machineBusy').reduce((a, [, v]) => a + v, 0))
    series.push(by); prev = cur; pm = cm
  }, everyMs)
  return { stop() { clearInterval(iv); const keys = [...new Set(series.flatMap(Object.keys))]; return Object.fromEntries(keys.map((k) => { const v = series.map((s) => s[k] ?? 0); return [k, { avg: v.reduce((a, b) => a + b, 0) / Math.max(1, v.length), max: Math.max(0, ...v) }] })) } }
}

/** יומן השער (/__log, משותף, בלי clear): רק הקריאות שלי. כל קריאה שלי מותאמת לשורה עם אותה פעולה שהתחילה בתוך זמן הקריאה. */
export async function gatewayLog(t0, t1) {
  const r = await req('GET', SITE + '/__log', { label: '__log' }); rec.delete('__log')
  const all = (Array.isArray(r.json) ? r.json : []).filter((x) => x.t >= t0 - 1000 && x.t <= t1 + 1000 && String(x.p).startsWith('/functions/'))
  const by = new Map(); for (const x of all) { const k = x.action || '-'; if (!by.has(k)) by.set(k, []); by.get(k).push(x) }
  for (const v of by.values()) v.sort((a, b) => a.t - b.t)
  const out = []; let other = 0
  for (const m of mine) {
    if (m.t < t0) continue // הכנה לפני החלון
    const v = by.get(m.label); if (!v) continue
    let lo = 0, hi = v.length; while (lo < hi) { const mid = (lo + hi) >> 1; if (v[mid].t < m.t - 5) lo = mid + 1; else hi = mid }
    for (let i = lo; i < v.length && v[i].t <= m.t + m.ms + 5; i++) if (!v[i].used) { v[i].used = true; out.push(v[i]); break }
  }
  for (const v of by.values()) for (const x of v) if (!x.used) other++
  return { mine: out, matched: out.length, wanted: mine.filter((m) => m.t >= t0).length, other, all }
}

/** טבלאות סיכום (מ"ש). */
const f1 = (x) => (x == null ? '-' : x < 10 ? x.toFixed(1) : Math.round(x).toLocaleString('en-US'))
export function clientTable(title, filter = () => true) {
  console.log(`\n### ${title} (נמדד אצל הלקוח, כולל תור במכונה)\n| פעולה | קריאות | p50 | p95 | p99 | מקסימום | קודים |\n|---|---|---|---|---|---|---|`)
  for (const [k, r] of [...rec].filter(([k]) => filter(k)).sort((a, b) => b[1].times.length - a[1].times.length))
    console.log(`| ${k} | ${r.times.length} | ${f1(pct(r.times, 50))} | ${f1(pct(r.times, 95))} | ${f1(pct(r.times, 99))} | ${f1(Math.max(...r.times))} | ${Object.entries(r.codes).map(([c, n]) => `${c}×${n}`).join(' ')} |`)
}
export function gatewayTable(title, rows) {
  const by = new Map()
  for (const x of rows) { const k = String(x.p).startsWith('/functions/') ? `${x.p.split('/')[3]}:${x.action || '-'}` : String(x.p); let a = by.get(k); if (!a) by.set(k, (a = { t: [], bad: 0 })); a.t.push(x.ms); if (x.s >= 400) a.bad++ }
  console.log(`\n### ${title} (יומן השער: זמן השרת לכל קריאה)\n| נתיב:פעולה | קריאות | p50 | p95 | p99 | מקסימום | 4xx/5xx |\n|---|---|---|---|---|---|---|`)
  for (const [k, a] of [...by].sort((p, q) => q[1].t.length - p[1].t.length).slice(0, 30)) console.log(`| ${k} | ${a.t.length} | ${f1(pct(a.t, 50))} | ${f1(pct(a.t, 95))} | ${f1(pct(a.t, 99))} | ${f1(Math.max(...a.t))} | ${a.bad} |`)
}
export function printPss(d) {
  console.log(`\n### pg_stat_statements (הפרש לפני/אחרי, מסד משותף)\nסך הכול ${d.calls.toLocaleString('en-US')} הרצות, ${Math.round(d.total).toLocaleString('en-US')} מ"ש. commits ${d.commits}, rollbacks ${d.rollbacks}, deadlocks ${d.deadlocks}, temp ${d.tempBytes} בתים, רשומות שנדחקו מהטבלה ${d.evicted}.`)
  console.log(`| הרצות | מ"ש סה"כ | ממוצע | שאילתה |\n|---|---|---|---|`)
  for (const x of d.byTotal) console.log(`| ${x.dc} | ${Math.round(x.dt)} | ${x.mean.toFixed(2)} | \`${x.q.replace(/[|`]/g, '/')}\` |`)
  console.log(`\nסריקות מלאות בזמן הריצה (שורות שנקראו בסריקה מלאה, לפי טבלה):\n| טבלה | סריקות מלאות | שורות שנקראו | סריקות אינדקס | שורות בטבלה |\n|---|---|---|---|---|`)
  for (const x of d.seq) console.log(`| ${x.n} | ${x.ss} | ${x.st} | ${x.is} | ${x.live} |`)
  console.log(`\nהאיטיות ביותר בממוצע (לפחות 5 הרצות):\n| הרצות | ממוצע מ"ש | שאילתה |\n|---|---|---|`)
  for (const x of d.bySlow) console.log(`| ${x.dc} | ${x.mean.toFixed(2)} | \`${x.q.replace(/[|`]/g, '/')}\` |`)
}
export function printCpu(c) {
  console.log(`\n### מעבד (אחוז מליבה אחת; 400% = כל 4 הליבות)\n| תהליך | ממוצע | שיא |\n|---|---|---|`)
  for (const [k, v] of Object.entries(c).sort((a, b) => b[1].avg - a[1].avg)) console.log(`| ${k === 'machineBusy' ? 'המכונה כולה (% עסוק מ-4 ליבות)' : k === 'others' ? 'תהליכים אחרים (סוכנים אחרים, קרנל)' : k} | ${Math.round(v.avg)} | ${Math.round(v.max)} |`)
}
