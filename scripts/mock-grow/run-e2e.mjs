#!/usr/bin/env node
// Every purchase path, end to end, against the LOCAL stack (scripts/stack) and a LOCAL Grow/Make stand-in (mock.mjs):
//   browser-less owner -> our own copy of grow-make-billing (Deno, own port, the shared stack's functions untouched)
//   -> Make checkout scenario (mock, HTTPS through a local CONNECT proxy, because the function only calls https:// on port 443)
//   -> Grow createPaymentProcess (mock) -> payer pays (mock) -> Grow server-to-server callback (form data, per Grow's docs)
//   -> Make verified-payment scenario (mock: fresh getPaymentProcessInfo lookup, HMAC-signed message) -> grow-make-billing
//   -> campaign-api activate-paid on the shared stack.
// No real Grow, no real Make, no real key, no money. The signing/bridge secrets are random per run and live only in memory and in
// the Deno process environment. Data: one test user and a few campaigns named "P10 e2e ..." in the local stack DB.
//
//   node scripts/mock-grow/run-e2e.mjs          (needs the local stack: https://localhost and psql on 127.0.0.1:54397)
// Exit code 0 = every expectation held (known gaps are printed as EXPECTED FAILURE and do not fail the run).
import http from 'node:http'
import https from 'node:https'
import net from 'node:net'
import { spawn, execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, readFileSync, cpSync, existsSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { randomBytes, randomUUID } from 'node:crypto'
import { GROW_PATH, createGrow, fromForm, toForm, signedVerifiedPayment, agorot, shekels } from './mock.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const STACK = process.env.GM_STACK_DIR ?? '/tmp/gm-stack'
const HOST = 'gmlocal0000000000000.supabase.co', GW = `https://${HOST}`, ORIGIN = 'https://localhost'
const DB = ['-X', '-q', '-At', '-h', '127.0.0.1', '-p', process.env.GM_STACK_PG_PORT ?? '54397', '-U', 'postgres', '-d', 'gm_chain']
const P = { grow: 54460, make: 54461, proxy: 54462, fn: 54463 }
const MAKE_HOST = 'make-mock.gm.test'
const DENO = process.env.DENO ?? '/opt/gmtools/deno'

if (!existsSync(join(STACK, 'env')) || !existsSync(join(STACK, 'ca.pem'))) { console.log('SKIP: the local stack is not running (no ' + STACK + '/env)'); process.exit(0) }
// Node reads NODE_EXTRA_CA_CERTS only at start: run again with the stack's CA, and with the local hosts off the shell's proxy.
if (process.env.NODE_EXTRA_CA_CERTS !== join(STACK, 'ca.pem')) {
  const r = (await import('node:child_process')).spawnSync(process.execPath, process.argv.slice(1), { stdio: 'inherit', env: { ...process.env, NODE_EXTRA_CA_CERTS: join(STACK, 'ca.pem'), NO_PROXY: '*', no_proxy: '*' } })
  process.exit(r.status ?? 1)
}
const sql = (q) => execFileSync('psql', [...DB, '-c', q], { encoding: 'utf8' }).trim()

// ---- certificates for the Make stand-in (own throwaway CA, deleted at the end)
const dir = mkdtempSync(join(tmpdir(), 'gm-p10-'))
const o = (args) => execFileSync('openssl', args, { stdio: 'ignore' })
o(['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', join(dir, 'ca.key'), '-out', join(dir, 'ca.pem'), '-days', '2', '-subj', '/CN=p10 mock CA', '-addext', 'basicConstraints=critical,CA:TRUE'])
o(['req', '-newkey', 'rsa:2048', '-nodes', '-keyout', join(dir, 'key.pem'), '-out', join(dir, 'leaf.csr'), '-subj', `/CN=${MAKE_HOST}`])
writeFileSync(join(dir, 'leaf.ext'), `subjectAltName=DNS:${MAKE_HOST}\nbasicConstraints=CA:FALSE\n`)
o(['x509', '-req', '-in', join(dir, 'leaf.csr'), '-CA', join(dir, 'ca.pem'), '-CAkey', join(dir, 'ca.key'), '-CAcreateserial', '-days', '2', '-extfile', join(dir, 'leaf.ext'), '-out', join(dir, 'cert.pem')])
writeFileSync(join(dir, 'bundle.pem'), readFileSync(join(dir, 'ca.pem'), 'utf8') + readFileSync(join(STACK, 'ca.pem'), 'utf8'))

const SIGNING = randomBytes(32).toString('hex'), BRIDGE = randomBytes(32).toString('hex')
const grow = createGrow()
const log = []
const dbg = (...a) => { if (process.env.P10_DEBUG) console.log('  ·', new Date().toISOString().slice(11, 23), ...a) }
const body = (req) => new Promise((res) => { const c = []; req.on('data', (d) => c.push(d)); req.on('end', () => res(Buffer.concat(c).toString())) })
const send = (r, code, obj) => { r.writeHead(code, { 'content-type': 'application/json' }); r.end(JSON.stringify(obj)) }

// ---- Make stand-in
const make = {
  links: new Map(),       // order_id -> answer (Make "MUST serialize and deduplicate on order_id")
  callbacks: [],          // every Grow callback body that reached the notify scenario
  async deliver(form, { tsShift = 0 } = {}) { // the verified-payment scenario
    const cb = fromForm(form)
    make.callbacks.push(form)
    // fresh lookup at Grow: the callback itself is untrusted
    const info = grow.handle('getPaymentProcessInfo', { processId: cb.data?.processId, processToken: cb.data?.processToken, pageCode: 'mock-page' })
    const t = info.status === 1 && info.data.transactions.find((x) => x.transactionId === cb.data.transactionId)
    if (!t || t.statusCode !== '2') return { status: 0, note: 'not paid at Grow: nothing sent' }
    const msg = signedVerifiedPayment(SIGNING, { order_id: info.data.customField.cField1, link_id: `${info.data.processId}_${info.data.processToken}`, transaction_id: t.transactionId, amount_agorot: agorot(t.sum) }, Math.floor(Date.now() / 1000) + tsShift)
    dbg('deliver ->', msg.raw.slice(0, 120))
    const res = await fetch(`http://127.0.0.1:${P.fn}/`, { method: 'POST', headers: msg.headers, body: msg.raw })
    dbg('deliver <-', res.status)
    const out = { status: res.status, body: await res.json().catch(() => null) }
    if (res.status === 200) grow.handle('approveTransaction', { transactionId: t.transactionId, transactionToken: t.transactionToken, pageCode: 'mock-page' })
    log.push(['verified-payment', out.status, out.body?.code ?? out.body?.state])
    return out
  },
}
const makeTls = https.createServer({ key: readFileSync(join(dir, 'key.pem')), cert: readFileSync(join(dir, 'cert.pem')) }, async (req, r) => {
  if (req.method !== 'POST' || req.url !== '/checkout') return send(r, 404, {})
  if (req.headers['x-make-apikey'] !== BRIDGE) return send(r, 401, {})
  const b = JSON.parse(await body(req))
  if (b.action === 'check') { // Grow's payment-link lookup, in its payment-link shape
    const i = grow.handle('getPaymentProcessInfo', { processId: b.process_id, processToken: b.process_token })
    return i.status === 1 ? send(r, 200, { order_id: b.order_id, info: { paymentLinkProcessId: i.data.processId, paymentLinkTransactions: [{ customField: i.data.customField, transactions: i.data.transactions }] } }) : send(r, 502, {})
  }
  if (b.action === 'approve') { grow.handle('approveTransaction', { transactionId: b.transaction_id, transactionToken: b.transaction_token }); return send(r, 200, { order_id: b.order_id }) }
  dbg('make checkout', b.order_id)
  if (make.links.has(b.order_id)) return send(r, 200, make.links.get(b.order_id))
  const res = grow.handle('createPaymentProcess', fromForm(toForm({ pageCode: 'mock-page', userId: 'mock-user', sum: shekels(b.amount_agorot), description: `GiveMitz ${b.plan_code}`,
    successUrl: b.success_url, cancelUrl: `${ORIGIN}/#/pay/${b.order_id}?cancel=1`, notifyUrl: `http://127.0.0.1:${P.grow}/make/notify`,
    cField1: b.order_id, pageField: { fullName: b.buyer_name, phone: b.buyer_phone } }).toString()))
  if (res.status !== 1) return send(r, 502, { error: res.err })
  const answer = { order_id: b.order_id, link_id: `${res.data.processId}_${res.data.processToken}`, checkout_url: res.data.url }
  make.links.set(b.order_id, answer)
  send(r, 200, answer)
})
// ---- Grow stand-in (HTTP, form data) + the Make notify URL
const growHttp = http.createServer(async (req, r) => {
  const raw = await body(req)
  if (req.url === '/make/notify') return send(r, 200, await make.deliver(raw))
  if (req.url?.startsWith(GROW_PATH)) return send(r, 200, grow.handle(req.url.slice(GROW_PATH.length), fromForm(raw)))
  send(r, 404, {})
})
// ---- CONNECT proxy: only the Make host, to the local TLS stand-in
const proxy = http.createServer((q, r) => { r.writeHead(405); r.end() })
proxy.on('connect', (req, sock) => {
  if (req.url !== `${MAKE_HOST}:443`) { sock.end('HTTP/1.1 403 Forbidden\r\n\r\n'); return }
  const up = net.connect(P.make, '127.0.0.1', () => { sock.write('HTTP/1.1 200 Connection Established\r\n\r\n'); up.pipe(sock); sock.pipe(up) })
  up.on('error', () => sock.destroy()); sock.on('error', () => up.destroy())
})
await Promise.all([[makeTls, P.make], [growHttp, P.grow], [proxy, P.proxy]].map(([s, p]) => new Promise((res) => s.listen(p, '127.0.0.1', res))))

// ---- our own copy of grow-make-billing
cpSync(join(ROOT, 'backend/unified/supabase/functions'), join(dir, 'functions'), { recursive: true })
cpSync(join(STACK, 'deno'), join(dir, 'deno'), { recursive: true })
const stackEnv = Object.fromEntries(readFileSync(join(STACK, 'env'), 'utf8').split('\n').filter(Boolean).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]))
const fn = spawn(DENO, ['run', '-A', '--no-check', '--no-lock', `--import-map=${join(STACK, 'imports.json')}`, join(dir, 'functions/grow-make-billing/index.ts')], {
  env: { PATH: process.env.PATH, HOME: process.env.HOME, ...stackEnv, DENO_DIR: join(dir, 'deno'), DENO_CERT: join(dir, 'bundle.pem'), DENO_SERVE_ADDRESS: `tcp:127.0.0.1:${P.fn}`,
    GIVEMITZ_GROW_MAKE_MODE: 'sandbox', GIVEMITZ_GROW_MAKE_SIGNING_SECRET: SIGNING, GIVEMITZ_MAKE_CHECKOUT_SECRET: BRIDGE,
    GIVEMITZ_MAKE_CHECKOUT_WEBHOOK: `https://${MAKE_HOST}/checkout`, GIVEMITZ_MAKE_WEBHOOK_HOSTS: MAKE_HOST, GIVEMITZ_GROW_CHECKOUT_HOSTS: 'sandbox.meshulam.co.il',
    HTTPS_PROXY: `http://127.0.0.1:${P.proxy}`, https_proxy: `http://127.0.0.1:${P.proxy}`, HTTP_PROXY: '', http_proxy: '', NO_PROXY: `${HOST},127.0.0.1,localhost`, no_proxy: `${HOST},127.0.0.1,localhost` },
  stdio: ['ignore', 'pipe', 'pipe'],
})
process.on('exit', () => { try { fn.kill() } catch { /* gone */ } try { rmSync(dir, { recursive: true, force: true }) } catch { /* gone */ } })
let fnOut = ''; fn.stdout.on('data', (d) => { fnOut += d }); fn.stderr.on('data', (d) => { fnOut += d })
for (let i = 0; i < 100 && !/Listening/.test(fnOut); i++) await new Promise((r) => setTimeout(r, 200))
if (!/Listening/.test(fnOut)) { console.log('function did not start:\n' + fnOut); process.exit(1) }

// ---- owner and helpers
const email = `p10-${randomUUID().slice(0, 8)}@example.invalid`
const su = await (await fetch(`${GW}/auth/v1/signup`, { method: 'POST', headers: { apikey: 'sb_publishable_local', 'content-type': 'application/json' }, body: JSON.stringify({ email, password: randomBytes(12).toString('hex') }) })).json()
const token = su.access_token, owner = su.user?.id
if (!token) { console.log('signup failed', su); process.exit(1) }
const billing = async (b) => { const r = await fetch(`http://127.0.0.1:${P.fn}/`, { method: 'POST', headers: { origin: ORIGIN, authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(b) }); return { status: r.status, body: await r.json().catch(() => null) } }
const gwFn = async (name, b) => { const r = await fetch(`${GW}/functions/v1/${name}`, { method: 'POST', headers: { origin: ORIGIN, apikey: 'sb_publishable_local', authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(b) }); return { status: r.status, body: await r.json().catch(() => null) } }
const campaign = (name) => sql(`select public.gm_create_campaign_s39('${owner}',jsonb_build_object('name','P10 e2e ${name}','org_kind','youth','competition','none','duration_hours',72,'start_mode','now','tasks',jsonb_build_array(jsonb_build_object('kind','custom','title','משימה','points',1,'repeat','unlimited'))))`)
const checkout = (cid, plan = 'regular', upgrade = false) => billing({ action: 'create-checkout', campaign_id: cid, request_id: randomUUID(), plan_code: plan, upgrade, buyer_name: 'בודק תשלום', buyer_phone: '0500000000' })
const linkOf = (orderId) => make.links.get(orderId)?.link_id.split('_')[0] // Grow's own process id
const results = []
const check = (name, ok, detail) => { results.push([ok ? 'PASS' : 'FAIL', name, detail]); console.log(`${ok ? 'PASS' : 'FAIL'} ${name} ${detail}`) }
const known = (name, gap, detail) => { results.push(['EXPECTED FAILURE', name, detail]); console.log(`EXPECTED FAILURE ${gap} ${name} ${detail}`) }

try {
  // S1 success -> credit -> activation
  let cid = campaign('s1'), c = await checkout(cid)
  check('S1 checkout link', c.status === 200 && c.body.state === 'PENDING' && c.body.amount_agorot === 24900 && /^https:\/\/sandbox\.meshulam\.co\.il\/far\//.test(c.body.checkout_url), JSON.stringify({ s: c.status, a: c.body?.amount_agorot }))
  const again = await billing({ action: 'create-checkout', campaign_id: cid, request_id: randomUUID(), plan_code: 'regular', upgrade: false, buyer_name: 'בודק תשלום', buyer_phone: '0500000000' })
  check('S1 second click opens the same order', again.body?.order_id === c.body.order_id && again.body?.checkout_url === c.body.checkout_url, again.body?.order_id === c.body.order_id ? 'same order' : JSON.stringify(again.body))
  const s1order = c.body.order_id, s1cid = cid
  let cb = grow.pay(linkOf(s1order), 'paid'); const s1cb = cb; let d = await make.deliver(cb)
  check('S1 paid -> VERIFIED, waits for activation', d.status === 200 && d.body.state === 'VERIFIED' && d.body.activated === false && !!d.body.activate_by, JSON.stringify(d.body))
  let st = await billing({ action: 'payment-status', order_id: s1order })
  check('S1 return page reads VERIFIED', st.body?.order?.state === 'VERIFIED' && st.body.order.activated === false, JSON.stringify(st.body?.order?.state))
  let act = await gwFn('campaign-api', { action: 'activate-paid', campaign_id: s1cid, order_id: s1order })
  check('S1 owner activates -> LIVE', act.status === 200 && sql(`select status from public.campaigns where id='${s1cid}'`) === 'LIVE', `${act.status} ${sql(`select status||' '||coalesce(plan_code,'') from public.campaigns where id='${s1cid}'`)}`)
  const dl = sql(`select entitlement_deadline_at from public.campaign_runs where campaign_id='${s1cid}'`)

  // S1b the real route: Grow's unsigned notification only makes the function ask Grow; "check again" does the same without one
  const notify = (orderId) => fetch(`http://127.0.0.1:${P.fn}/notify`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: toForm({ data: { paymentLinkProcessId: linkOf(orderId), customFields: { cField1: orderId } } }).toString() })
  cid = campaign('s1b'); c = await checkout(cid)
  let n = await notify(c.body.order_id)
  st = await billing({ action: 'payment-status', order_id: c.body.order_id })
  check('S1b notification for an unpaid link changes nothing', n.status === 200 && st.body?.order?.state === 'PENDING', `${n.status} ${st.body?.order?.state}`)
  grow.pay(linkOf(c.body.order_id), 'paid'); await new Promise((r) => setTimeout(r, 5100)); n = await notify(c.body.order_id)
  st = await billing({ action: 'payment-status', order_id: c.body.order_id })
  check('S1b paid at Grow, then notified -> VERIFIED', n.status === 200 && st.body?.order?.state === 'VERIFIED', `${n.status} ${st.body?.order?.state}`)
  cid = campaign('s1c'); c = await checkout(cid); grow.pay(linkOf(c.body.order_id), 'paid')
  st = await billing({ action: 'payment-check', order_id: c.body.order_id })
  check('S1c paid, no notification, "check again" -> VERIFIED', st.body?.order?.state === 'VERIFIED', JSON.stringify(st.body?.order?.state))

  // S3 the same Grow callback twice, after activation
  d = await make.deliver(cb)
  check('S3 same callback again: same answer, nothing new', d.status === 200 && d.body.activated === true && sql(`select count(*) from public.gm_paid_redemptions where order_id='${s1order}'`) === '1' && sql(`select entitlement_deadline_at from public.campaign_runs where campaign_id='${s1cid}'`) === dl, JSON.stringify(d.body))
  act = await gwFn('campaign-api', { action: 'activate-paid', campaign_id: s1cid, order_id: s1order })
  check('S3 second activation adds nothing', sql(`select entitlement_deadline_at from public.campaign_runs where campaign_id='${s1cid}'`) === dl && sql(`select count(*) from public.campaign_runs where campaign_id='${s1cid}'`) === '1', `activate-paid ${act.status}`)

  // S4 double payment: a second transaction on the same Grow process
  const cb2 = grow.pay(linkOf(s1order), 'paid'); d = await make.deliver(cb2)
  check('S4 second payment -> refund case, nothing activated', d.status === 409 && d.body.code === 'PAYMENT_EXCEPTION_RECORDED' && d.body.reason === 'DUPLICATE_PAYMENT' && sql(`select entitlement_deadline_at from public.campaign_runs where campaign_id='${s1cid}'`) === dl, JSON.stringify(d.body))
  d = await make.deliver(cb2)
  check('S4 its callback again: still one refund case', d.status === 409 && sql(`select count(*) from public.gm_r60_payment_exceptions where order_id='${s1order}'`) === '1', `${d.status} rows=${sql(`select count(*) from public.gm_r60_payment_exceptions where order_id='${s1order}'`)}`)

  // S2 declined
  cid = campaign('s2'); c = await checkout(cid)
  cb = grow.pay(linkOf(c.body.order_id), 'declined')
  st = await billing({ action: 'payment-status', order_id: c.body.order_id })
  act = await gwFn('campaign-api', { action: 'activate-paid', campaign_id: cid, order_id: c.body.order_id })
  check('S2 declined card: no callback, order PENDING, activation refused', cb === null && st.body?.order?.state === 'PENDING' && act.status !== 200 && sql(`select status from public.campaigns where id='${cid}'`) === 'DRAFT', `${st.body?.order?.state} activate=${act.status}`)

  // S5 (out of order: the callback before the link is bound) is NOT run here on purpose. gm_accept_grow_payment answers it with
  // SQLSTATE 40001, and PostgREST retries a 40001 in a tight loop (thousands of rollbacks a second) until the link is bound, so on
  // the shared stack it would load everyone's database. It is shown on a private cluster instead (PR text, finding P10-4) and at
  // the SQL level in backend/unified/tests/p10_money_pg17.sql (M5).

  // S6 a captured signed message replayed after the 5-minute window
  d = await make.deliver(s1cb, { tsShift: -301 })
  check('S6 stale signature refused', d.status === 403, `${d.status}`)

  // S7 abandoned order paid late (cancel-pending is allowed after 15 minutes; the test data is moved back 20 minutes)
  cid = campaign('s7'); c = await checkout(cid)
  sql(`update public.payment_orders set created_at=created_at-interval '20 minutes' where id='${c.body.order_id}'`)
  const cancel = await gwFn('commerce-api', { action: 'cancel-pending', order_id: c.body.order_id })
  d = await make.deliver(grow.pay(linkOf(c.body.order_id), 'paid'))
  check('S7 paid after abandoning: refund case, nothing activated', cancel.status === 200 && d.status === 409 && d.body.reason === 'ORDER_NOT_PAYABLE' && sql(`select status from public.campaigns where id='${cid}'`) === 'DRAFT', `cancel=${cancel.status} ${JSON.stringify(d.body)}`)

  // S8 coupon (20%): the price Grow charges is 199.2 shekels; Make turns it back into 19920 agorot
  const code = 'PTEN' + randomBytes(4).toString('hex').toUpperCase()
  sql(`insert into public.gm_r60_coupons(code,basis_points,applies_to,max_redemptions,expires_at,note,created_by) values('${code}',2000,array['regular','extended'],1,now()+interval '1 day','p10 e2e','${owner}')`)
  cid = campaign('s8')
  const cp = await gwFn('commerce-api', { action: 'coupon-apply', campaign_id: cid, code })
  c = await checkout(cid)
  const proc = grow.processes.get(linkOf(c.body.order_id))
  d = await make.deliver(grow.pay(proc.processId, 'paid'))
  check('S8 coupon: discounted order, Grow charges 199.2, accepted', cp.body?.status === 'applied' && c.body.amount_agorot === 19920 && proc.sum === '199.2' && d.status === 200 && d.body.state === 'VERIFIED', `coupon=${cp.status}/${cp.body?.status} amount=${c.body?.amount_agorot} grow_sum=${proc.sum} -> ${d.status}`)

  // S9 refund at Grow (the operator refunds there; GiveMitz has no refund action)
  const t = grow.processes.get(linkOf(s1order)).transactions[0]
  const rf = grow.handle('refundTransaction', { transactionId: t.transactionId, transactionToken: t.transactionToken, refundSum: t.sum, userId: 'mock-user' })
  const after = sql(`select po.state||' '||c.status||' '||c.plan_code from public.payment_orders po join public.campaigns c on c.id=po.campaign_id where po.id='${s1order}'`)
  if (rf.status === 1 && after === 'VERIFIED LIVE regular') known('S9 refund at Grow: the paid plan stays on', 'P10-1', `grow refund=${rf.status}, GiveMitz order/campaign: ${after}`)
  else check('S9 refund', false, after)

  // S10 the campaign is cancelled while its checkout is open, then paid
  cid = campaign('s10'); c = await checkout(cid)
  sql(`select public.gm_cancel_public_campaign('${owner}','${cid}')`)
  d = await make.deliver(grow.pay(linkOf(c.body.order_id), 'paid'))
  const rows = sql(`select count(*) from public.gm_r60_payment_exceptions where order_id='${c.body.order_id}'`)
  if (d.status === 200 && rows === '0') known('S10 paid after the campaign was cancelled: accepted, no refund case', 'P10-2', `answer=${d.status} ${JSON.stringify(d.body)} exceptions=${rows}`)
  else check('S10 cancelled campaign paid', d.status === 409, JSON.stringify(d.body))
} finally {
  fn.kill(); for (const s of [makeTls, growHttp, proxy]) s.close()
  rmSync(dir, { recursive: true, force: true })
}
const fails = results.filter((r) => r[0] === 'FAIL').length
console.log(`\n${results.length} checks: ${results.filter((r) => r[0] === 'PASS').length} passed, ${results.filter((r) => r[0] === 'EXPECTED FAILURE').length} expected failures, ${fails} failed`)
console.log(`Grow callbacks delivered to the Make stand-in: ${make.callbacks.length}; approveTransaction sent for: ${[...grow.processes.values()].reduce((n, p) => n + p.approved.length, 0)}`)
process.exit(fails ? 1 : 0)
