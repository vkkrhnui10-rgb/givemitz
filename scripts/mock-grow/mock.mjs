// A LOCAL stand-in for Grow (Meshulam) and for the two Make scenarios that sit between Grow and grow-make-billing.
// Nothing here talks to the real Grow or Make, holds a real key or moves money. Shapes follow Grow's public docs
// (read 23.12.2026):
//  - createPaymentProcess: https://developers.grow.business/reference/create-payment-process
//    (POST form data; required pageCode, userId, sum, successUrl, cancelUrl, description, pageField[fullName], pageField[phone];
//     cField1..cField9 come back on the callback; notifyUrl is where the server-to-server callback goes)
//  - its answer: https://developers.grow.business/reference/regular-payment-response
//    ({status:1, err:'', data:{processId, processToken, url}}; failure {status:0, err:{id, message}, data:''})
//  - the server-to-server callback: https://developers.grow.business/reference/server-response
//    (POST "the same way as you would send the data to the CreatePaymentProcess method and NOT as JSON"; fields err, status,
//     data[...]: asmachta, sum (shekels, string), status "שולם" / statusCode "2", transactionId, transactionToken, processId,
//     processToken, customFields[cField1]...; the merchant must call approveTransaction, and "the transaction will be processed even
//     if the ApproveTransaction request is not executed or fails")
//  - getPaymentProcessInfo answer: https://developers.grow.business/reference/response-get-payment-info (data.transactions[])
//  - refundTransaction: https://developers.grow.business/reference/refund-transaction (transactionId, transactionToken, refundSum,
//     userId; no callback is documented for a refund)
//  - flow: https://developers.grow.business/reference/the-process (callback, then approveTransaction; the browser return carries
//     no transaction details)
// The docs do not say whether a callback can repeat or arrive late; the test driver makes both happen on purpose.
import { createHmac, randomBytes } from 'node:crypto'

export const GROW_PATH = '/api/light/server/1.0/'
const REQUIRED = ['pageCode', 'userId', 'sum', 'successUrl', 'cancelUrl', 'description', 'pageField[fullName]', 'pageField[phone]']

/** Flatten an object into the bracketed form fields Grow uses (data[customFields][cField1]=...). */
export function toForm(obj, prefix = '', out = new URLSearchParams()) {
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}[${k}]` : k
    if (v && typeof v === 'object') toForm(v, key, out)
    else out.append(key, v == null ? '' : String(v))
  }
  return out
}
/** Read bracketed form fields back into an object. */
export function fromForm(body) {
  const out = {}
  for (const [k, v] of new URLSearchParams(body)) {
    const path = k.replace(/\]/g, '').split('[')
    let o = out
    for (let i = 0; i < path.length - 1; i++) o = o[path[i]] ??= {}
    o[path.at(-1)] = v
  }
  return out
}

const hex = (n) => randomBytes(n).toString('hex')
const digits = (n) => String(Math.floor(10 ** (n - 1) + Math.random() * 9 * 10 ** (n - 1)))

/** In-memory Grow. pay() makes a transaction and returns the callback body it would send (form string). */
export function createGrow({ pageCode = 'mock-page', userId = 'mock-user', checkoutHost = 'sandbox.meshulam.co.il' } = {}) {
  const processes = new Map()
  const grow = {
    processes,
    handle(method, form) {
      if (method === 'createPaymentProcess') {
        const missing = REQUIRED.filter((k) => !form[k.replace(/\[.*/, '')] || (k.includes('[') && !form.pageField?.[k.slice(10, -1)]))
        if (missing.length) return { status: 0, err: { id: 54, message: `missing required fields: ${missing.join(', ')}` }, data: '' }
        if (form.pageCode !== pageCode || form.userId !== userId) return { status: 0, err: { id: 1, message: 'unknown business' }, data: '' }
        const sum = Number(form.sum)
        if (!Number.isFinite(sum) || sum <= 0) return { status: 0, err: { id: 2, message: 'invalid sum' }, data: '' }
        const p = { processId: digits(6), processToken: hex(16), sum: form.sum, description: form.description, fullName: form.pageField.fullName, phone: form.pageField.phone,
          customFields: Object.fromEntries(Object.entries(form).filter(([k]) => /^cField[1-9]$/.test(k))), notifyUrl: form.notifyUrl || null, transactions: [], approved: [], refunds: [] }
        processes.set(p.processId, p)
        return { status: 1, err: '', data: { processId: p.processId, processToken: p.processToken, url: `https://${checkoutHost}/far/${p.processToken}` } }
      }
      const p = processes.get(String(form.processId ?? form.paymentLinkProcessId ?? ''))
      if (method === 'getPaymentProcessInfo') {
        if (!p || (form.processToken ?? form.paymentLinkProcessToken) !== p.processToken) return { status: 0, err: { id: 716, message: 'פרמטר קוד עסקה או תוקן אינו תקין' }, data: '' }
        return { status: 1, err: '', data: { processId: p.processId, processToken: p.processToken, customField: p.customFields, transactions: p.transactions } }
      }
      if (method === 'approveTransaction') {
        const t = [...processes.values()].flatMap((x) => x.transactions).find((x) => x.transactionId === String(form.transactionId))
        if (!t) return { status: 0, err: { id: 716, message: 'פרמטר קוד עסקה או תוקן אינו תקין' }, data: '' }
        for (const x of processes.values()) if (x.transactions.includes(t)) x.approved.push(t.transactionId)
        return { status: 1, err: '', data: {} }
      }
      if (method === 'refundTransaction') {
        const owner = [...processes.values()].find((x) => x.transactions.some((t) => t.transactionId === String(form.transactionId) && t.transactionToken === form.transactionToken))
        if (!owner || form.userId !== userId) return { status: 0, err: { id: 716, message: 'פרמטר קוד עסקה או תוקן אינו תקין' }, data: '' }
        const t = owner.transactions.find((x) => x.transactionId === String(form.transactionId))
        if (!(Number(form.refundSum) > 0) || Number(form.refundSum) > Number(t.sum)) return { status: 0, err: { id: 3, message: 'invalid refund sum' }, data: '' }
        owner.refunds.push({ transactionId: t.transactionId, refundSum: form.refundSum })
        return { status: 1, err: '', data: {} }
      }
      return { status: 0, err: { id: 404, message: 'unknown method' }, data: '' }
    },
    /** The payer finishes the page. 'paid' adds a transaction (statusCode 2); 'declined' adds none (Grow sends the payer back). */
    pay(processId, outcome = 'paid', { sum } = {}) {
      const p = processes.get(String(processId))
      if (!p) throw new Error('no such process')
      if (outcome !== 'paid') return null
      const t = { asmachta: digits(7), cardSuffix: '1177', cardType: 'Local', cardTypeCode: '1', cardBrand: 'Mastercard', cardBrandCode: '2', cardExp: '0130',
        firstPaymentSum: '0', periodicalPaymentSum: '0', status: 'שולם', statusCode: '2', transactionTypeId: '6', paymentType: '2', sum: String(sum ?? p.sum),
        paymentsNum: '0', allPaymentsNum: '1', paymentDate: new Date().toLocaleDateString('en-GB', { timeZone: 'Asia/Jerusalem', day: 'numeric', month: 'numeric', year: '2-digit' }),
        description: p.description, fullName: p.fullName, payerPhone: p.phone, payerEmail: '', transactionId: digits(9), transactionToken: hex(16) }
      p.transactions.push(t)
      return toForm({ err: '', status: '1', data: { ...t, processId: p.processId, processToken: p.processToken, payerBankAccountDetails: '', customFields: p.customFields } }).toString()
    },
  }
  return grow
}

/** The signed message grow-make-billing expects from the Make "verified payment" scenario (signature: HMAC-SHA256 of ts + '.' + raw). */
export function signedVerifiedPayment(secret, fields, ts = Math.floor(Date.now() / 1000)) {
  const raw = JSON.stringify({ action: 'verified-payment', environment: 'sandbox', status: 'PAID', currency: 'ILS', ...fields })
  const signature = createHmac('sha256', secret).update(`${ts}.${raw}`).digest('hex')
  return { raw, headers: { 'content-type': 'application/json', 'x-givemitz-timestamp': String(ts), 'x-givemitz-signature': signature } }
}

/** Shekels as Grow writes them ("249", "199.2") → agorot, without float drift. */
export function agorot(sum) {
  const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(String(sum).trim())
  if (!m) return NaN
  return Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0'))
}
export const shekels = (a) => (a % 100 ? (a / 100).toFixed(2).replace(/0$/, '') : String(a / 100))
