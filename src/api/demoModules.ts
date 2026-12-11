/**
 * DEMO modules: a local simulation of the R54 rules so the demo can be tried. Everything stays in this browser and
 * the UI labels it as demo. The quiz key is kept apart from the campaign object (as the server keeps it apart from
 * every public read); the answer goes through the same demo report path, then the demo "grader" decides it.
 */
import { demoAdapter } from './demoAdapter'
import { RejectedError } from './contracts'
import type { ModulesApi, QuizKey } from './modules'
import { flashInputError, quizInputError } from './modules'
import { shopItemInputError, type OwnerShopApi, type OwnerShopCatalog, type OwnerShopItem, type OwnerShopOrder } from './ownerShop'

type Keys = Record<string, { options: string[]; correct: string; version: number; answered: boolean }>
const keyOf = (cid: string) => `givemitz:demo:quizkey:${cid}`
const ansOf = (cid: string) => `givemitz:demo:quizans:${cid}`
const read = <T,>(k: string, f: T): T => { try { const v = localStorage.getItem(k); return v ? (JSON.parse(v) as T) : f } catch { return f } }
const write = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)) } catch { /* ignore */ } }

async function campaign(cid: string) {
  const c = await demoAdapter.campaigns.get(cid)
  if (!c) throw new RejectedError('INVALID_ID')
  return c
}

function keyView(k: Keys[string] | undefined, version: number): QuizKey {
  return k ? { configured: true, options: k.options, correct: k.correct, version: k.version, locked: k.answered } : { configured: false, options: [], correct: null, version, locked: false }
}

/**
 * DEMO reward shop (owner side, D5): a local store with the server's rules (optimistic versions, stock never below
 * what is reserved, at most 50 items, resolve only a RESERVED order). Two sample orders are seeded the first time so
 * fulfil/cancel can be tried; the screen labels all of it as demo. Nothing here touches points or ranking.
 */
type DemoShop = { enabled: boolean; version: number; items: Omit<OwnerShopItem, 'available'>[]; orders: (OwnerShopOrder & { itemId: string })[] }
const shopOf = (cid: string) => `givemitz:demo:shop:${cid}`
async function demoShop(cid: string): Promise<DemoShop> {
  const cur = read<DemoShop | null>(shopOf(cid), null)
  if (cur) return cur
  await campaign(cid)
  const people = (await demoAdapter.participants(cid)).slice(0, 2)
  const sample = { id: crypto.randomUUID(), name: 'גלידה בפעולה', description: 'קופון לגלידה אחת בפעולה הקרובה', points: 50, stock: 20, active: true, version: 1, perProfileLimit: 1 }
  const at = new Date(Date.now() - 36e5).toISOString()
  const s: DemoShop = { enabled: false, version: 0, items: people.length ? [sample] : [], orders: people.map((p) => ({ id: crypto.randomUUID(), alias: p.name, itemName: sample.name, points: sample.points, state: 'RESERVED' as const, at, itemId: sample.id })) }
  write(shopOf(cid), s)
  return s
}
const reserved = (s: DemoShop, itemId: string) => s.orders.filter((o) => o.itemId === itemId && o.state !== 'CANCELLED').length
const itemsView = (s: DemoShop): OwnerShopItem[] => s.items.map((i) => ({ ...i, available: Math.max(0, i.stock - reserved(s, i.id)) }))
const catalogView = (s: DemoShop): OwnerShopCatalog => ({ enabled: s.enabled, version: s.version, items: itemsView(s) })

const demoOwnerShop: OwnerShopApi = {
  async shopCatalog(cid) { return catalogView(await demoShop(cid)) },
  async shopToggle(cid, enabled, version) {
    const s = await demoShop(cid)
    if (s.version !== version) throw new RejectedError('VERSION_CONFLICT')
    const next = { ...s, enabled, version: s.version + 1 }
    write(shopOf(cid), next)
    return catalogView(next)
  },
  async shopSaveItem(cid, item) {
    const err = shopItemInputError(item)
    if (err) throw new RejectedError('INVALID_SHOP_ITEM', err)
    const s = await demoShop(cid)
    if (s.version === 0) throw new RejectedError('SHOP_NOT_SET_UP')
    const cur = s.items.find((i) => i.id === item.id)
    if (!cur && (item.version !== 0 || s.items.length >= 50)) throw new RejectedError('CONFLICT')
    if (cur && (cur.version !== item.version || item.stock < reserved(s, item.id))) throw new RejectedError('VERSION_CONFLICT')
    const v = { id: item.id, name: item.name.trim(), description: item.description, points: item.points, stock: item.stock, active: item.active, perProfileLimit: item.perProfileLimit, version: (cur?.version ?? 0) + 1 }
    const next = { ...s, items: cur ? s.items.map((i) => (i.id === item.id ? v : i)) : [...s.items, v] }
    write(shopOf(cid), next)
    return itemsView(next)
  },
  async shopOrders(cid) {
    const s = await demoShop(cid)
    return { orders: s.orders.map(({ itemId: _drop, ...o }) => o), nextCursor: null }
  },
  async shopResolve(cid, orderId, state) {
    const s = await demoShop(cid)
    const o = s.orders.find((x) => x.id === orderId)
    if (!o) throw new RejectedError('INVALID_ID')
    if (o.state !== 'RESERVED') throw new RejectedError('CONFLICT')
    write(shopOf(cid), { ...s, orders: s.orders.map((x) => (x.id === orderId ? { ...x, state } : x)) })
    return { orderId, state }
  },
}

export const demoModules: ModulesApi & OwnerShopApi = {
  ...demoOwnerShop,
  mode: 'demo',
  async setDailyChallenge(cid, on) {
    const before = (await demoAdapter.features.list(cid)).find((f) => f.id === 'daily-challenge')?.enabled === true
    const f = await demoAdapter.features.set(cid, 'daily-challenge', on)
    return { on: f.enabled, changed: before !== f.enabled }
  },
  async flashWindow(cid, taskId, w) {
    const c = await campaign(cid)
    const t = c.tasks.find((x) => x.id === taskId)
    if (!t) throw new RejectedError('INVALID_ID')
    if (w.endsAt) { const e = flashInputError(w.startsAt, w.endsAt); if (e) throw new RejectedError('INVALID_FLASH_WINDOW', e) }
    const next = w.endsAt ? { ...t, scheduledFrom: w.startsAt ?? new Date().toISOString(), availableUntil: new Date(w.endsAt).toISOString() } : { ...t, scheduledFrom: undefined, availableUntil: undefined }
    const changed = next.scheduledFrom !== t.scheduledFrom || next.availableUntil !== t.availableUntil
    if (changed) await demoAdapter.campaigns.update(cid, { tasks: c.tasks.map((x) => (x.id === taskId ? next : x)) })
    return { scheduledFrom: next.scheduledFrom ?? null, availableUntil: next.availableUntil ?? null, changed }
  },
  async quizRead(cid, taskId) {
    const keys = read<Keys>(keyOf(cid), {})
    return keyView(keys[taskId], 1)
  },
  async quizSave(cid, taskId, v) {
    const err = quizInputError(v.options, v.correct)
    if (err) throw new RejectedError('INVALID_QUIZ', err)
    const keys = read<Keys>(keyOf(cid), {})
    const cur = keys[taskId]
    if (cur?.answered) throw new RejectedError('QUIZ_LOCKED')
    if ((cur?.version ?? 1) !== v.version) throw new RejectedError('VERSION_CONFLICT')
    const c = await campaign(cid)
    const options = v.options.map((o) => o.trim())
    keys[taskId] = { options, correct: v.correct.trim(), version: (cur?.version ?? 1) + 1, answered: false }
    write(keyOf(cid), keys)
    // Same shape the server gives a quiz task: one answer, graded (never auto-counted without a grade).
    await demoAdapter.campaigns.update(cid, { tasks: c.tasks.map((t) => (t.id === taskId ? { ...t, quiz: true, quizOptions: options, repeat: 'once', dailyLimit: undefined, approval: 'manual' } : t)) })
    return keyView(keys[taskId], keys[taskId].version)
  },
  async quizClear(cid, taskId, version) {
    const keys = read<Keys>(keyOf(cid), {})
    const cur = keys[taskId]
    if (cur?.answered) throw new RejectedError('QUIZ_LOCKED')
    if (cur && cur.version !== version) throw new RejectedError('VERSION_CONFLICT')
    delete keys[taskId]
    write(keyOf(cid), keys)
    const c = await campaign(cid)
    await demoAdapter.campaigns.update(cid, { tasks: c.tasks.map((t) => (t.id === taskId ? { ...t, quiz: undefined, quizOptions: undefined } : t)) })
    return keyView(undefined, (cur?.version ?? 1) + 1)
  },
  async answerQuiz(cid, profileId, taskId, answer) {
    const keys = read<Keys>(keyOf(cid), {})
    const k = keys[taskId]
    if (!k) throw new RejectedError('CAMPAIGN_NOT_ACTIVE')
    const answers = read<Record<string, boolean>>(ansOf(cid), {})
    const slot = `${profileId}:${taskId}`
    if (slot in answers) throw new RejectedError('DAILY_LIMIT_REACHED')
    const c = await campaign(cid)
    const task = c.tasks.find((t) => t.id === taskId)
    const who = (await demoAdapter.participants(cid)).find((p) => p.profileId === profileId)
    if (!task || !who) throw new RejectedError('INVALID_ID')
    const correct = k.options.includes(answer) && answer === k.correct
    const r = await demoAdapter.reports.submit({ id: crypto.randomUUID(), campaignId: cid, taskId, profileId, profileName: who.name, groupId: who.groupId, createdAt: Date.now(), points: task.points })
    await demoAdapter.reports.decide(cid, [r.id], correct ? 'approved' : 'rejected', correct ? undefined : 'תשובה שגויה')
    answers[slot] = correct
    write(ansOf(cid), answers)
    keys[taskId] = { ...k, answered: true }
    write(keyOf(cid), keys)
    return { correct, status: correct ? 'approved' : 'rejected', points: correct ? task.points : 0, replayed: false }
  },
  quizAnswered(cid, profileId, taskId) {
    const a = read<Record<string, boolean>>(ansOf(cid), {})
    const slot = `${profileId}:${taskId}`
    return slot in a ? { correct: a[slot] } : null
  },
}
