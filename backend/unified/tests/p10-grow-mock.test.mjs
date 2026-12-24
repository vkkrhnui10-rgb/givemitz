// Task 5, part 10: the LOCAL Grow/Make stand-in (scripts/mock-grow/mock.mjs) must speak Grow's documented shapes, or the end-to-end
// run (scripts/mock-grow/run-e2e.mjs, needs the local stack) proves nothing. These checks need no stack and no network.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { createGrow, fromForm, toForm, signedVerifiedPayment, agorot, shekels } from '../../../scripts/mock-grow/mock.mjs'

const base = { pageCode: 'mock-page', userId: 'mock-user', sum: '249', successUrl: 'https://x.example/ok', cancelUrl: 'https://x.example/no', description: 'GiveMitz regular',
  pageField: { fullName: 'בודק', phone: '0500000000' }, cField1: '00000000-0000-4000-8000-000000000001', notifyUrl: 'http://127.0.0.1:1/notify' }

test('createPaymentProcess: form fields in, {status, err, data:{processId, processToken, url}} out; missing required field -> err 54', () => {
  const g = createGrow()
  const ok = g.handle('createPaymentProcess', fromForm(toForm(base).toString()))
  assert.equal(ok.status, 1); assert.equal(ok.err, '')
  assert.match(ok.data.processId, /^\d{6}$/); assert.match(ok.data.processToken, /^[0-9a-f]{32}$/); assert.match(ok.data.url, /^https:\/\/sandbox\.meshulam\.co\.il\/far\//)
  const { pageField, ...noName } = base
  const bad = g.handle('createPaymentProcess', fromForm(toForm({ ...noName, pageField: { phone: pageField.phone } }).toString()))
  assert.deepEqual([bad.status, bad.err.id, bad.data], [0, 54, ''])
  assert.match(bad.err.message, /pageField\[fullName\]/)
})

test('server-to-server callback is form data with the documented data[...] fields, statusCode 2 for a paid transaction', () => {
  const g = createGrow(); const p = g.handle('createPaymentProcess', fromForm(toForm(base).toString())).data
  assert.equal(g.pay(p.processId, 'declined'), null)
  const form = g.pay(p.processId, 'paid')
  assert.ok(!form.trim().startsWith('{'), 'not JSON')
  const cb = fromForm(form)
  assert.equal(cb.status, '1'); assert.equal(cb.err, '')
  for (const k of ['asmachta', 'cardSuffix', 'status', 'statusCode', 'sum', 'transactionId', 'transactionToken', 'processId', 'processToken', 'paymentDate', 'fullName', 'payerPhone'])
    assert.ok(k in cb.data, `data[${k}]`)
  assert.deepEqual([cb.data.status, cb.data.statusCode, cb.data.sum, cb.data.processId], ['שולם', '2', '249', p.processId])
  assert.equal(cb.data.customFields.cField1, base.cField1)
  const info = g.handle('getPaymentProcessInfo', { processId: p.processId, processToken: p.processToken, pageCode: 'mock-page' })
  assert.equal(info.data.transactions[0].transactionId, cb.data.transactionId)
  assert.equal(g.handle('getPaymentProcessInfo', { processId: p.processId, processToken: 'wrong' }).err.id, 716)
  assert.equal(g.handle('approveTransaction', { transactionId: cb.data.transactionId }).status, 1)
  assert.equal(g.handle('refundTransaction', { transactionId: cb.data.transactionId, transactionToken: cb.data.transactionToken, refundSum: '249', userId: 'mock-user' }).status, 1)
  assert.equal(g.handle('refundTransaction', { transactionId: cb.data.transactionId, transactionToken: cb.data.transactionToken, refundSum: '250', userId: 'mock-user' }).status, 0)
})

test('shekels <-> agorot without float drift (a 20% coupon makes 199.2)', () => {
  for (const [s, a] of [['249', 24900], ['349', 34900], ['100', 10000], ['199.2', 19920], ['199.20', 19920], ['0.01', 1], ['279.3', 27930]]) assert.equal(agorot(s), a, s)
  for (const a of [24900, 19920, 1, 27930, 10000]) assert.equal(agorot(shekels(a)), a)
  assert.ok(Number.isNaN(agorot('1e3'))); assert.ok(Number.isNaN(agorot('-5'))); assert.ok(Number.isNaN(agorot('12.345')))
})

test('the Make message is signed the way grow-make-billing verifies it: HMAC-SHA256(secret, ts + "." + raw)', () => {
  const secret = 'x'.repeat(64), ts = 1767225600
  const m = signedVerifiedPayment(secret, { order_id: base.cField1, link_id: '123456', transaction_id: '987654321', amount_agorot: 24900 }, ts)
  assert.equal(m.headers['x-givemitz-timestamp'], String(ts))
  assert.equal(m.headers['x-givemitz-signature'], createHmac('sha256', secret).update(`${ts}.${m.raw}`).digest('hex'))
  const b = JSON.parse(m.raw)
  assert.deepEqual([b.action, b.environment, b.status, b.currency, b.amount_agorot], ['verified-payment', 'sandbox', 'PAID', 'ILS', 24900])
})

// P10-4 (expected failure until fixed on the server): PostgREST retries any SQLSTATE 40001 raised in an RPC, in a loop, until it
// stops happening (Supabase: https://supabase.com/docs/guides/troubleshooting/high-cpu-and-infinite-transaction-retries-when-using-custom-error-codes-in-rpc-functions-77326b).
// Seen on the local stack (PostgREST 14.1): gm_accept_grow_payment's "Checkout binding pending" held the call for as long as the
// link stayed unbound, at about 2,500-11,000 rollbacks a second. A version conflict or "chapters taken" never stops happening by
// itself, so those calls hang. Raise these with a code of our own (P0xxx) and map it to a retry/conflict answer in the edge function.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
// Fixed by R109, which changes every function that did it (r109_test.sql checks the database itself). Here: no newer file brings it back.
test('no server function raises SQLSTATE 40001 for a conflict that a retry cannot fix (P10-4)', () => {
  const sb = fileURLToPath(new URL('../supabase/', import.meta.url))
  const hits = []
  for (const d of ['candidates']) for (const f of readdirSync(join(sb, d)).filter((x) => Number(/^r(\d+)_.*\.sql$/.exec(x)?.[1] ?? 0) > 109))
    for (const m of readFileSync(join(sb, d, f), 'utf8').matchAll(/RAISE EXCEPTION '([^']*)' USING errcode *= *'40001'/gi)) hits.push(`${f}: ${m[1]}`)
  assert.deepEqual(hits, [])
})
