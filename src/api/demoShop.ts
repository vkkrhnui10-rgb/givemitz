/**
 * ws-shop: the DEMO reward shop, owner and participant side, in this browser only. It follows the server's rules
 * (R30/R31/R65): optimistic versions, stock never below what is reserved, at most 50 prizes, a per-participant cap,
 * one order per request id (a retry is a replay), buying only while the campaign runs, resolve only a reservation,
 * cancel returns the points. Spending never touches the ranking: "earned" is the profile's approved demo points.
 *
 * What is NOT real, and is labelled on every screen that shows it: the sample prizes, three sample orders from
 * made-up names, and a starting balance (DEMO_SHOP_BONUS) so the demo can be tried before earning points.
 */
import { demoAdapter } from './demoAdapter'
import { RejectedError, UncertainError } from './contracts'
import type { ShopReceipt, ShopView } from './modules'
import { isShopCategory, type ShopCategory } from './shopCategories'
import { shopItemInputError, type OwnerShopApi, type OwnerShopCatalog, type OwnerShopItem, type OwnerShopOrder } from './ownerShop'

/** Labelled starting balance of the demo participant (never in a live campaign). */
export const DEMO_SHOP_BONUS = 150
const DELAY = 120

type DItem = Omit<OwnerShopItem, 'available' | 'imageUrl'>
type DOrder = OwnerShopOrder & { itemId: string; profileId: string | null; requestId: string; sample?: true }
interface DemoShop { v: 2; enabled: boolean; version: number; items: DItem[]; orders: DOrder[]; media: Record<string, string> }

const keyOf = (cid: string) => `givemitz:demo:shop:v2:${cid}`
const reqKeyOf = (cid: string, pid: string, item: string, v: number) => `givemitz:demo:shopreq:${cid}:${pid}:${item}:${v}`
const pause = () => new Promise((r) => setTimeout(r, DELAY))
const read = (cid: string): DemoShop | null => { try { const v = localStorage.getItem(keyOf(cid)); const x = v ? (JSON.parse(v) as DemoShop) : null; return x?.v === 2 ? x : null } catch { return null } }
const write = (cid: string, s: DemoShop) => { try { localStorage.setItem(keyOf(cid), JSON.stringify(s)) } catch { throw new RejectedError('IMAGE_TOO_LARGE', 'אין מקום בדפדפן לשמור עוד. נסו תמונה קטנה יותר.') } }

const SAMPLE: { name: string; description: string; points: number; stock: number; perProfileLimit: number | null; category: ShopCategory }[] = [
  { name: 'גלידה בפעולה', description: 'קופון לגלידה אחת בפעולה הקרובה', points: 40, stock: 30, perProfileLimit: 2, category: 'treat' },
  { name: 'משחק קלפים קבוצתי', description: 'משחק קופסה קטן לשבת עם החברים', points: 120, stock: 6, perProfileLimit: 1, category: 'game' },
  { name: 'ספר קריאה לבחירה', description: 'בוחרים ספר מהמדף של הסניף', points: 180, stock: 4, perProfileLimit: 1, category: 'book' },
  { name: 'בקבוק שתייה ממותג', description: 'בקבוק רב פעמי עם הלוגו של הקמפיין', points: 90, stock: 12, perProfileLimit: 1, category: 'gear' },
  { name: 'ערב סרט בסניף', description: 'כרטיס כניסה לערב הסרט של סוף החודש', points: 250, stock: 2, perProfileLimit: 1, category: 'experience' },
  { name: 'הפתעה מהמדריכים', description: 'מתנה קטנה שהמדריכים בחרו', points: 60, stock: 0, perProfileLimit: null, category: 'gift' },
]
const SAMPLE_PEOPLE = ['נועה', 'איתי', 'שירה']

function seed(): DemoShop {
  const items: DItem[] = SAMPLE.map((x) => ({ ...x, id: crypto.randomUUID(), active: true, version: 1, imageRequestId: null }))
  const ago = (h: number) => new Date(Date.now() - h * 36e5).toISOString()
  const o = (i: number, who: string, state: DOrder['state'], h: number): DOrder => ({ id: crypto.randomUUID(), alias: who, itemName: items[i].name, points: items[i].points, state, at: ago(h), itemId: items[i].id, profileId: null, requestId: crypto.randomUUID(), sample: true })
  return { v: 2, enabled: true, version: 1, items, orders: [o(0, SAMPLE_PEOPLE[0], 'RESERVED', 2), o(3, SAMPLE_PEOPLE[1], 'RESERVED', 5), o(0, SAMPLE_PEOPLE[2], 'FULFILLED', 30)], media: {} }
}

async function campaign(cid: string) {
  const c = await demoAdapter.campaigns.get(cid)
  if (!c) throw new RejectedError('INVALID_ID')
  return c
}
// Concurrent first reads (catalog + orders on one screen) must seed ONCE, or each would see other sample ids.
const seeding = new Map<string, Promise<void>>()
async function shopOf(cid: string): Promise<DemoShop> {
  const cur = read(cid)
  if (cur) return cur
  let p = seeding.get(cid)
  if (!p) {
    p = campaign(cid).then(() => { if (!read(cid)) write(cid, seed()) }).finally(() => seeding.delete(cid))
    seeding.set(cid, p)
  }
  await p
  return read(cid) ?? seed()
}

const taken = (s: DemoShop, itemId: string, profileId?: string) => s.orders.filter((o) => o.itemId === itemId && o.state !== 'CANCELLED' && (profileId === undefined || o.profileId === profileId)).length
const itemView = (s: DemoShop, i: DItem): OwnerShopItem => ({ ...i, available: Math.max(0, i.stock - taken(s, i.id)), ...(i.imageRequestId && s.media[i.imageRequestId] ? { imageUrl: s.media[i.imageRequestId] } : {}) })
const catalogView = (s: DemoShop): OwnerShopCatalog => ({ enabled: s.enabled, version: s.version, categories: true, items: s.items.map((i) => itemView(s, i)) })

async function wallet(cid: string, pid: string, s: DemoShop): Promise<ShopView['wallet']> {
  const earned = (await demoAdapter.reports.forProfile(cid, pid)).filter((r) => r.status === 'approved').reduce((n, r) => n + r.points, 0)
  const spent = s.orders.filter((o) => o.profileId === pid && o.state !== 'CANCELLED').reduce((n, o) => n + o.points, 0)
  const pool = earned + (cid === 'demo' ? DEMO_SHOP_BONUS : 0) // a campaign the visitor made starts from zero, like a real one
  return { earned, spent, available: Math.max(0, pool - spent), deficit: Math.max(0, spent - pool) }
}

/** Downscale a picture for the demo store (it lives in this browser's storage). */
export async function demoPicture(file: File): Promise<string> {
  if (!/^image\/(png|jpeg|webp)$/.test(file.type) || file.size < 1 || file.size > 12 * 1024 * 1024) throw new RejectedError('INVALID_IMAGE')
  if (typeof createImageBitmap === 'function') {
    try {
      const b = await createImageBitmap(file)
      const k = Math.min(1, 480 / Math.max(b.width, b.height))
      const cv = document.createElement('canvas'); cv.width = Math.max(1, Math.round(b.width * k)); cv.height = Math.max(1, Math.round(b.height * k))
      const ctx = cv.getContext('2d')
      if (ctx) { ctx.drawImage(b, 0, 0, cv.width, cv.height); b.close(); const url = cv.toDataURL('image/jpeg', 0.82); if (url.startsWith('data:image/')) return url }
    } catch { /* fall back to the file itself */ }
  }
  if (file.size > 300 * 1024) throw new RejectedError('IMAGE_TOO_LARGE')
  return await new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => rej(new RejectedError('INVALID_IMAGE')); r.readAsDataURL(file) })
}

export const demoOwnerShop: Required<OwnerShopApi> = {
  async shopCatalog(cid) { await pause(); return catalogView(await shopOf(cid)) },
  async shopToggle(cid, enabled, version) {
    const s = await shopOf(cid)
    if (s.version !== version) throw new RejectedError('VERSION_CONFLICT')
    const next = { ...s, enabled, version: s.version + 1 }
    write(cid, next)
    return catalogView(next)
  },
  async shopSaveItem(cid, item) {
    const err = shopItemInputError(item)
    if (err) throw new RejectedError('INVALID_SHOP_ITEM', err)
    const s = await shopOf(cid)
    const cur = s.items.find((i) => i.id === item.id)
    if (!cur && (item.version !== 0 || s.items.length >= 50)) throw new RejectedError('CONFLICT')
    if (cur && (cur.version !== item.version || item.stock < taken(s, item.id))) throw new RejectedError('VERSION_CONFLICT')
    const imageRequestId = item.imageRequestId === undefined ? cur?.imageRequestId ?? null : item.imageRequestId
    if (imageRequestId && !s.media[imageRequestId]) throw new RejectedError('INVALID_IMAGE')
    const category = item.category === undefined ? cur?.category ?? null : item.category
    const v: DItem = { id: item.id, name: item.name.trim(), description: item.description, points: item.points, stock: item.stock, active: item.active, perProfileLimit: item.perProfileLimit, version: (cur?.version ?? 0) + 1, imageRequestId, category: isShopCategory(category) ? category : null }
    const next = { ...s, items: cur ? s.items.map((i) => (i.id === item.id ? v : i)) : [...s.items, v] }
    write(cid, next)
    return next.items.map((i) => itemView(next, i))
  },
  async shopOrders(cid) {
    await pause()
    const s = await shopOf(cid)
    return { orders: s.orders.map(({ id, alias, itemName, points, state, at, itemId }) => ({ id, alias, itemName, points, state, at, itemId })), nextCursor: null }
  },
  async shopResolve(cid, orderId, state) {
    const s = await shopOf(cid)
    const o = s.orders.find((x) => x.id === orderId)
    if (!o) throw new RejectedError('INVALID_ID')
    if (o.state === state) return { orderId, state }
    if (o.state !== 'RESERVED') throw new RejectedError('CONFLICT')
    write(cid, { ...s, orders: s.orders.map((x) => (x.id === orderId ? { ...x, state } : x)) })
    return { orderId, state }
  },
  async shopUploadImage(cid, file) {
    const url = await demoPicture(file)
    const s = await shopOf(cid)
    const requestId = crypto.randomUUID()
    // keep the pictures still in use plus the newest few (this browser's storage is small)
    const used = new Set(s.items.map((i) => i.imageRequestId).filter(Boolean) as string[])
    const keep = Object.entries(s.media).filter(([k], n, all) => used.has(k) || n >= all.length - 6)
    write(cid, { ...s, media: { ...Object.fromEntries(keep), [requestId]: url } })
    return { requestId, url }
  },
}

/** Participant side (same view shape as the live adapter). */
export async function demoShopView(cid: string, pid: string): Promise<ShopView> {
  await pause()
  const [c, s] = await Promise.all([campaign(cid), shopOf(cid)])
  const items = s.enabled ? s.items.filter((i) => i.active).map((i) => { const v = itemView(s, i); return { id: v.id, name: v.name, description: v.description, points: v.points, available: v.available, version: v.version, stock: v.stock, perProfileLimit: v.perProfileLimit, category: v.category ?? null, ...(v.imageUrl ? { imageUrl: v.imageUrl } : {}) } }) : []
  const orders = s.orders.filter((o) => o.profileId === pid).sort((a, b) => b.at.localeCompare(a.at)).map(({ id, itemId, itemName, points, state, at }) => ({ id, itemId, itemName, points, state, at }))
  return { enabled: s.enabled, canBuy: s.enabled && c.state === 'active', wallet: await wallet(cid, pid, s), items, orders, demoBonus: cid === 'demo' ? DEMO_SHOP_BONUS : 0 }
}

export async function demoShopBuy(cid: string, pid: string, item: { id: string; version: number }): Promise<ShopReceipt> {
  // Same retry rule as live: one request id per (profile, item, version) until the answer arrives.
  const rk = reqKeyOf(cid, pid, item.id, item.version)
  const requestId = localStorage.getItem(rk) ?? crypto.randomUUID()
  localStorage.setItem(rk, requestId)
  await pause()
  if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new UncertainError('OFFLINE')
  const [c, s] = await Promise.all([campaign(cid), shopOf(cid)])
  const who = (await demoAdapter.participants(cid)).find((p) => p.profileId === pid)
  if (!who) throw new RejectedError('INVALID_ID')
  const again = s.orders.find((o) => o.profileId === pid && o.requestId === requestId)
  if (again) { localStorage.removeItem(rk); return { orderId: again.id, points: again.points, replayed: true, wallet: await wallet(cid, pid, s) } }
  // Same answer as campaign-api for every refused buy (400 INVALID_INPUT): the screen re-reads the view to say why.
  if (!s.enabled || c.state !== 'active') throw new RejectedError('INVALID_INPUT')
  const i = s.items.find((x) => x.id === item.id)
  if (!i || !i.active || i.version !== item.version) throw new RejectedError('INVALID_INPUT')
  if (taken(s, i.id) >= i.stock) throw new RejectedError('INVALID_INPUT')
  if (i.perProfileLimit !== null && taken(s, i.id, pid) >= i.perProfileLimit) throw new RejectedError('INVALID_INPUT')
  if ((await wallet(cid, pid, s)).available < i.points) throw new RejectedError('INVALID_INPUT')
  const o: DOrder = { id: crypto.randomUUID(), alias: who.name, itemName: i.name, points: i.points, state: 'RESERVED', at: new Date().toISOString(), itemId: i.id, profileId: pid, requestId }
  const next = { ...s, orders: [...s.orders, o] }
  write(cid, next)
  localStorage.removeItem(rk)
  return { orderId: o.id, points: o.points, replayed: false, wallet: await wallet(cid, pid, next) }
}
