/**
 * שער מקומי שמתנהג כמו פרויקט Supabase, לבדיקות מקצה לקצה עם קוד השרת האמיתי שלנו (scripts/stack/README.md).
 * מה אמיתי: Postgres עם כל המיגרציות, PostgREST (אותה שכבה שיש ב-Supabase), וכל ה-Edge Functions בתוך Deno.
 * מה מוחלף כאן, בהתנהגות שנמדדה מול השרת האמיתי: Auth, Storage, Realtime, ואימות ה-Turnstile. מקומי בלבד, בלי שום סוד אמיתי.
 */
import https from 'node:https'
import http from 'node:http'
import { createHmac, createHash, randomUUID } from 'node:crypto'
import { readFileSync, existsSync } from 'node:fs'
import { extname, join, normalize } from 'node:path'
import pg from 'pg'

const DIR = process.env.GM_STACK_DIR, HOST = process.env.GM_STACK_HOST, SITE = process.env.GM_STACK_SITE_DIR
const JWT = process.env.GM_STACK_JWT, PGRST = Number(process.env.GM_STACK_PGRST), FN = JSON.parse(process.env.GM_STACK_FUNCTIONS)
const db = new pg.Pool({ max: 4 })
const b64 = (x) => Buffer.from(x).toString('base64url')
const sign = (c) => { const h = b64(JSON.stringify({ alg: 'HS256', typ: 'JWT' })) + '.' + b64(JSON.stringify(c)); return h + '.' + createHmac('sha256', JWT).update(h).digest('base64url') }
export const verify = (t) => { const p = String(t).split('.'); if (p.length !== 3) return null; if (createHmac('sha256', JWT).update(p[0] + '.' + p[1]).digest('base64url') !== p[2]) return null; const c = JSON.parse(Buffer.from(p[1], 'base64url')); return c.exp && c.exp * 1000 < Date.now() ? null : c }
const ANON = sign({ role: 'anon', iss: 'supabase', iat: 1, exp: 4e9 })
const log = []
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': '*' }
const body = (q) => new Promise((ok) => { const c = []; q.on('data', (d) => c.push(d)); q.on('end', () => ok(Buffer.concat(c))) })
const json = (r, s, o, h = {}) => { r.writeHead(s, { ...CORS, 'content-type': 'application/json', ...h }); r.end(JSON.stringify(o)) }

/* ---------- Auth (GoTrue: סיסמה, רענון, משתמש) ---------- */
const refresh = new Map()
const factors = new Map() // אימות דו-שלבי: אותם נתיבים ואותן תשובות, והקוד המקומי היחיד שמתקבל הוא 246810
const userOut = (u) => ({ id: u.id, aud: 'authenticated', role: 'authenticated', email: u.email, email_confirmed_at: u.email_confirmed_at, confirmed_at: u.email_confirmed_at, user_metadata: u.raw_user_meta_data ?? {}, app_metadata: { provider: 'email', providers: ['email'], ...(u.raw_app_meta_data ?? {}) }, identities: [], factors: factors.get(u.id) ?? [], created_at: u.created_at, updated_at: u.created_at })
const session = (u, sid = randomUUID(), amr) => {
  const now = Math.floor(Date.now() / 1000), rt = randomUUID()
  refresh.set(rt, { u, sid })
  return { access_token: sign({ iss: `https://${HOST}/auth/v1`, sub: u.id, aud: 'authenticated', exp: now + 3600, iat: now, email: u.email, role: 'authenticated', aal: u.aal ?? 'aal1', amr: amr ?? [{ method: 'password', timestamp: now }], session_id: sid, is_anonymous: false, user_metadata: u.raw_user_meta_data ?? {}, app_metadata: { provider: 'email' } }), token_type: 'bearer', expires_in: 3600, expires_at: now + 3600, refresh_token: rt, user: userOut(u) }
}
const pw = new Map()
async function auth(q, r, u) {
  const b = JSON.parse((await body(q)).toString() || '{}'), p = u.pathname.replace('/auth/v1', '')
  if (p === '/signup') {
    const email = String(b.email).toLowerCase()
    if ((await db.query('select 1 from auth.users where email=$1', [email])).rowCount) return json(r, 422, { code: 422, error_code: 'user_already_exists', msg: 'User already registered' })
    const row = (await db.query(`insert into auth.users(email,email_confirmed_at,raw_user_meta_data) values($1,now(),$2) returning *`, [email, b.data ?? {}])).rows[0]
    pw.set(email, b.password); return json(r, 200, session(row))
  }
  if (p === '/token') {
    if (u.searchParams.get('grant_type') === 'refresh_token') { const s = refresh.get(b.refresh_token); return s ? json(r, 200, session(s.u, s.sid)) : json(r, 400, { code: 400, error_code: 'refresh_token_not_found', msg: 'Invalid Refresh Token' }) }
    const email = String(b.email).toLowerCase(), row = (await db.query('select * from auth.users where email=$1', [email])).rows[0]
    if (!row || pw.get(email) !== b.password) return json(r, 400, { code: 400, error_code: 'invalid_credentials', msg: 'Invalid login credentials' })
    return json(r, 200, session(row))
  }
  const c = verify((q.headers.authorization ?? '').replace(/^Bearer /i, ''))
  if (p === '/user') { const row = c?.sub && (await db.query('select * from auth.users where id=$1', [c.sub])).rows[0]; return row ? json(r, 200, userOut(row)) : json(r, 403, { code: 403, error_code: 'bad_jwt', msg: 'invalid JWT' }) }
  const fac = /^\/factors(?:\/([0-9a-f-]{36})(\/challenge|\/verify)?)?$/.exec(p)
  if (fac && c?.sub) {
    const mine = factors.get(c.sub) ?? [], f = mine.find((x) => x.id === fac[1])
    if (!fac[1] && q.method === 'POST') { const id = randomUUID(); factors.set(c.sub, [...mine, { id, factor_type: 'totp', status: 'unverified', friendly_name: b.friendly_name, created_at: new Date().toISOString(), updated_at: new Date().toISOString() }]); return json(r, 200, { id, type: 'totp', friendly_name: b.friendly_name, totp: { qr_code: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9"><path d="M0 0h9v9H0z"/></svg>', secret: 'LOCALTESTONLY', uri: 'otpauth://totp/local' } }) }
    if (!f) return json(r, 404, { code: 404, error_code: 'mfa_factor_not_found', msg: 'Factor not found' })
    if (q.method === 'DELETE') { factors.set(c.sub, mine.filter((x) => x !== f)); return json(r, 200, { id: f.id }) }
    if (fac[2] === '/challenge') return json(r, 200, { id: randomUUID(), type: 'totp', expires_at: Math.floor(Date.now() / 1000) + 300 })
    if (b.code !== '246810') return json(r, 422, { code: 422, error_code: 'mfa_verification_failed', msg: 'Invalid TOTP code entered' })
    f.status = 'verified'
    const row = (await db.query('select * from auth.users where id=$1', [c.sub])).rows[0], now = Math.floor(Date.now() / 1000)
    return json(r, 200, session({ ...row, aal: 'aal2' }, c.session_id, [...(c.amr ?? []).filter((a) => a.method !== 'totp'), { method: 'totp', timestamp: now }]))
  }
  if (p === '/logout') { r.writeHead(204, CORS); return r.end() }
  const del = /^\/admin\/users\/([0-9a-f-]{36})$/.exec(p)
  if (del && q.method === 'DELETE' && c?.role === 'service_role') { await db.query('delete from auth.users where id=$1', [del[1]]); return json(r, 200, {}) }
  json(r, 404, { code: 404, msg: 'not found' })
}

/* ---------- Storage (קובץ שאין: 400 עם statusCode 404 בגוף, כמו בשרת האמיתי) ---------- */
const files = new Map()
async function storage(q, r, u) {
  const p = decodeURIComponent(u.pathname.replace('/storage/v1/object/', ''))
  if (p.startsWith('public/')) {
    const f = files.get(p.slice(7))
    if (!f) return json(r, 400, { statusCode: '404', error: 'not_found', message: 'Object not found', code: 'NoSuchKey' })
    if (q.headers['if-none-match'] === f.etag) { r.writeHead(304, { ...CORS, etag: f.etag, 'cache-control': f.cache }); return r.end() }
    r.writeHead(200, { ...CORS, 'content-type': f.type, 'cache-control': f.cache, etag: f.etag }); return r.end(f.data)
  }
  const c = verify((q.headers.authorization ?? '').replace(/^Bearer /i, ''))
  if (c?.role !== 'service_role') return json(r, 400, { statusCode: '403', error: 'Unauthorized', message: 'new row violates row-level security policy' })
  const data = await body(q)
  if (p.startsWith('list/')) { const { prefix = '' } = JSON.parse(data), bk = p.slice(5); return json(r, 200, [...files.keys()].filter((k) => k.startsWith(`${bk}/${prefix}`)).map((k) => ({ name: k.slice(bk.length + 1 + prefix.length).replace(/^\//, ''), id: k }))) }
  if (q.method === 'DELETE') { const { prefixes = [] } = JSON.parse(data); const gone = prefixes.filter((x) => files.delete(`${p}/${x}`)); return json(r, 200, gone.map((name) => ({ name }))) }
  if (q.method === 'GET') { const f = files.get(p.replace(/^authenticated\//, '')); if (!f) return json(r, 400, { statusCode: '404', error: 'not_found', message: 'Object not found' }); r.writeHead(200, { ...CORS, 'content-type': f.type }); return r.end(f.data) }
  let raw = data, type = q.headers['content-type'] ?? 'application/octet-stream', cache = q.headers['cache-control'] ?? 'max-age=3600'
  if (/^multipart\/form-data/.test(type)) { // supabase-js שולח Blob בתוך טופס
    const form = await new Response(data, { headers: { 'content-type': type } }).formData()
    for (const [k, v] of form) { if (k === 'cacheControl') cache = `max-age=${v}`; if (typeof v !== 'string') { raw = Buffer.from(await v.arrayBuffer()); type = v.type } }
  }
  if (files.has(p) && q.method === 'POST' && q.headers['x-upsert'] !== 'true') return json(r, 400, { statusCode: '409', error: 'Duplicate', message: 'The resource already exists' })
  files.set(p, { data: raw, type, cache: /^\d+$/.test(cache) ? `max-age=${cache}` : cache, etag: `"${createHash('md5').update(raw).digest('hex')}"` })
  json(r, 200, { Key: p, Id: randomUUID() })
}

/* ---------- Realtime: ערוץ broadcast פרטי מעל WebSocket, עם אותן הרשאות של R90 ---------- */
const socks = new Set()
function frame(s) { const d = Buffer.from(s), n = d.length; const h = n < 126 ? Buffer.from([129, n]) : n < 65536 ? Buffer.from([129, 126, n >> 8, n & 255]) : Buffer.concat([Buffer.from([129, 127]), (() => { const b = Buffer.alloc(8); b.writeBigUInt64BE(BigInt(n)); return b })()]); return Buffer.concat([h, d]) }
function mayJoin(topic, token, sending) {
  const c = verify(token); if (!c || c.role !== 'gm_quiz_rt' || c.aud !== 'gm-quiz') return false
  const t = topic.replace(/^realtime:/, '')
  if (t === `quiz:${c.quiz_run}`) return !sending
  if (t === `quizrx:${c.quiz_run}`) return sending ? c.quiz_role === 'player' : true
  return false
}
function upgrade(q, sock) {
  const u = new URL(q.url, 'https://x')
  if (!u.pathname.startsWith('/realtime/v1')) return sock.destroy()
  const v2 = u.searchParams.get('vsn') === '2.0.0'
  sock.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + createHash('sha1').update(q.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64') + '\r\n\r\n')
  const me = { topics: new Map(), out: (topic, event, payload, ref = null, jref = null) => { if (!sock.destroyed) sock.write(frame(JSON.stringify(v2 ? [jref, ref, topic, event, payload] : { topic, event, payload, ref, join_ref: jref }))) } }
  socks.add(me); let buf = Buffer.alloc(0)
  const bye = () => socks.delete(me); sock.on('close', bye); sock.on('error', bye)
  sock.on('data', (d) => {
    buf = Buffer.concat([buf, d])
    for (;;) {
      if (buf.length < 2) return
      const op = buf[0] & 15; let n = buf[1] & 127, o = 2
      if (n === 126) { if (buf.length < 4) return; n = buf.readUInt16BE(2); o = 4 } else if (n === 127) { if (buf.length < 10) return; n = Number(buf.readBigUInt64BE(2)); o = 10 }
      if (buf.length < o + 4 + n) return
      const mask = buf.subarray(o, o + 4), data = Buffer.from(buf.subarray(o + 4, o + 4 + n)); for (let i = 0; i < n; i++) data[i] ^= mask[i & 3]
      buf = buf.subarray(o + 4 + n)
      if (op === 8) { sock.end(); return } if (op === 9) { sock.write(Buffer.from([138, 0])); continue } if (op !== 1) continue
      const m = JSON.parse(data.toString()), [jref, ref, topic, event, payload] = Array.isArray(m) ? m : [m.join_ref, m.ref, m.topic, m.event, m.payload]
      if (event === 'heartbeat') me.out(topic, 'phx_reply', { status: 'ok', response: {} }, ref, jref)
      else if (event === 'phx_join') {
        const token = payload.access_token ?? u.searchParams.get('apikey')
        if (!mayJoin(topic, token, false) && !mayJoin(topic, token, true)) { log.push({ rt: 'refused', topic }); me.out(topic, 'phx_reply', { status: 'error', response: { reason: 'Unauthorized' } }, ref, jref); continue }
        me.topics.set(topic, { token, jref }); me.out(topic, 'phx_reply', { status: 'ok', response: { postgres_changes: [] } }, ref, jref)
      } else if (event === 'access_token') { const t = me.topics.get(topic); if (t) t.token = payload.access_token }
      else if (event === 'phx_leave') { me.topics.delete(topic); me.out(topic, 'phx_reply', { status: 'ok', response: {} }, ref, jref) }
      else if (event === 'broadcast') { const t = me.topics.get(topic); if (t && mayJoin(topic, t.token, true)) for (const s of socks) if (s !== me && s.topics.has(topic) && verify(s.topics.get(topic).token)?.quiz_role !== 'player') s.out(topic, 'broadcast', payload, null, s.topics.get(topic).jref) }
    }
  })
}
const push = new pg.Client(); await push.connect(); await push.query('listen gm_realtime')
push.on('notification', async ({ payload }) => { // ההודעה נשמרת בטבלה, כי NOTIFY מוגבל ל-8KB
  const m = (await db.query('delete from realtime.outbox where id=$1 returning *', [payload])).rows[0]
  if (m) for (const s of socks) { const t = s.topics.get('realtime:' + m.topic); if (t) s.out('realtime:' + m.topic, 'broadcast', { event: m.event, type: 'broadcast', payload: m.payload }, null, t.jref) }
})

/* ---------- העברה הלאה ---------- */
async function proxy(q, r, port, path, headers = {}) {
  const data = await body(q), t0 = Date.now(); let action = ''
  try { action = JSON.parse(data).action ?? '' } catch { /* לא JSON */ }
  const p = http.request({ host: '127.0.0.1', port, path, method: q.method, headers: { ...q.headers, host: HOST, ...headers, 'content-length': data.length } }, (a) => {
    r.writeHead(a.statusCode, a.headers); const c = []
    a.on('data', (d) => { c.push(d); r.write(d) }); a.on('end', () => { r.end(); if (q.method !== 'OPTIONS') log.push({ t: t0, ms: Date.now() - t0, p: path.split('?')[0], action, s: a.statusCode, ...(a.statusCode >= 400 ? { err: Buffer.concat(c).toString().slice(0, 300), req: data.toString().slice(0, 400) } : {}) }) })
  })
  p.on('error', (e) => json(r, 502, { error: String(e) })); p.end(data)
}
const TYPES = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.woff2': 'font/woff2', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webmanifest': 'application/manifest+json', '.mp3': 'audio/mpeg' }
function site(q, r, u) { // כמו Cloudflare Pages: קובץ שאין מקבל את index.html
  let f = join(SITE, normalize(u.pathname)); if (u.pathname === '/' || !existsSync(f) || !extname(f)) f = join(SITE, 'index.html')
  r.writeHead(200, { 'content-type': TYPES[extname(f)] ?? 'application/octet-stream', 'cache-control': u.pathname.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache' }); r.end(readFileSync(f))
}
const WIDGET = `window.turnstile={render(el,o){const id='w'+Math.random();setTimeout(()=>o.callback&&o.callback('local-test-token-'+Date.now()),150);return id},reset(){},remove(){},getResponse(){return'local-test-token'},ready(f){f()}};const cb=new URL(document.currentScript?.src||location.href).searchParams.get('onload');if(cb&&window[cb])window[cb]()`
const handle = async (q, r) => {
  const u = new URL(q.url, 'https://x'), host = (q.headers.host ?? '').split(':')[0]
  if (host === 'challenges.cloudflare.com') { if (u.pathname.endsWith('siteverify')) { await body(q); return json(r, 200, { success: true, hostname: 'localhost' }) } r.writeHead(200, { 'content-type': 'text/javascript' }); return r.end(WIDGET) }
  if (u.pathname === '/__log') { const out = JSON.stringify(log); if (u.searchParams.has('clear')) log.length = 0; r.writeHead(200, { 'content-type': 'application/json' }); return r.end(out) }
  if (host !== HOST) return site(q, r, u)
  const fn = /^\/functions\/v1\/([a-z-]+)/.exec(u.pathname)
  if (fn) return FN[fn[1]] ? proxy(q, r, FN[fn[1]], q.url, { 'cf-connecting-ip': q.headers['x-test-ip'] ?? '203.0.113.7' }) : json(r, 404, { code: 'NOT_FOUND', message: 'Requested function was not found' })
  if (q.method === 'OPTIONS') { r.writeHead(204, CORS); return r.end() }
  if (u.pathname.startsWith('/auth/v1')) return auth(q, r, u)
  if (u.pathname.startsWith('/storage/v1/object/')) return storage(q, r, u)
  if (u.pathname.startsWith('/rest/v1/')) { const a = q.headers.authorization ?? '', jwt = /^Bearer sb_/.test(a) || !a ? `Bearer ${ANON}` : a; return proxy(q, r, PGRST, q.url.replace('/rest/v1', ''), { authorization: jwt }) }
  json(r, 404, { error: 'not here' })
}
const safe = (q, r) => handle(q, r).catch((e) => { console.error(q.url, e); if (!r.headersSent) json(r, 500, { error: String(e) }) })
const tls = https.createServer({ key: readFileSync(DIR + '/key.pem'), cert: readFileSync(DIR + '/cert.pem') }, safe)
tls.on('upgrade', upgrade); tls.listen(443, '127.0.0.1', () => console.log('gateway ready'))

/* ---------- השעון: כמו ה-Worker של Cloudflare, רק מהיר יותר, ומשימות ה-cron ---------- */
const every = Number(process.env.GM_STACK_PUBLISH_MS ?? 1500)
let busy = false
setInterval(async () => { if (busy) return; busy = true; try { await fetch(`http://127.0.0.1:${FN['snapshot-publisher']}/`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-givemitz-job-secret': process.env.GM_STACK_JOB_SECRET }, body: '{}' }).then(async (x) => { if (!x.ok) log.push({ p: 'publisher', s: x.status, err: (await x.text()).slice(0, 300) }) }) } catch { /* עולה עדיין */ } busy = false }, every)
setInterval(() => db.query('select public.gm_r58_tick(50)').catch((e) => log.push({ p: 'tick', s: 500, err: String(e) })), 5000)
process.on('SIGTERM', () => process.exit(0))
