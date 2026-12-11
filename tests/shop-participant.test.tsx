/**
 * ws-shop: the participant reward shop (jsdom). Live: the real live modules adapter over a fake campaign-api transport
 * with the vendored R30/R31/R65 validators (no network). Demo: the real labelled demo store. Covers affordability,
 * sold out, per-participant limit, refused buy explained from a fresh view, a lost answer retried with the SAME request
 * id (no double order), reduced motion, the personal-area slot, gating, and axe (contrast needs a browser).
 * Not looked at in a real browser here; see backend/unified/evidence/unified/p2_shop.md for what was and was not checked.
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Campaign, Task } from '../src/domain/app'
import { createLiveModules } from '../src/api/live/modules'
import { shopReqKey } from '../src/api/moduleKeys'
import { explainRefusal, itemStatus, statusText, csvCell, ordersCsv } from '../src/features/shop/shopLogic'

const CID = '00000000-0000-4000-8000-0000000000c1'
const RUN = '00000000-0000-4000-8000-0000000000d1'
const PID = '00000000-0000-4000-8000-0000000000b1'
const I1 = '00000000-0000-4000-8000-0000000000e1'
const I2 = '00000000-0000-4000-8000-0000000000e2'
const I3 = '00000000-0000-4000-8000-0000000000e3'
const O1 = '00000000-0000-4000-8000-0000000000f1'

let root: Root | null = null
const tick = (ms = 50) => act(() => new Promise((r) => setTimeout(r, ms)))
async function mount(node: React.ReactNode) {
  act(() => root?.unmount())
  document.body.innerHTML = ''
  const host = document.createElement('div'); document.body.append(host)
  root = createRoot(host)
  await act(async () => { root!.render(node) })
  await tick()
}
const text = () => document.body.textContent ?? ''
const button = (label: string) => [...document.querySelectorAll('button')].find((b) => (b.textContent ?? '').includes(label) || b.getAttribute('aria-label')?.includes(label))
const cardOf = (name: string) => [...document.querySelectorAll('.shop__card')].find((x) => x.querySelector('.shop__name')?.textContent === name) as HTMLElement
const click = async (b: HTMLElement | undefined, ms = 80) => { expect(b).toBeTruthy(); await act(async () => { b!.click() }); await tick(ms) }
/** Wait (up to 4 s) until the page shows something: the demo store answers after its small simulated delays. */
async function until(ok: () => unknown) { for (let n = 0; n < 80 && !ok(); n++) await tick(50); expect(ok()).toBeTruthy() }
let reduce = false
async function axeSerious() {
  document.title = 'GiveMitz'
  const axe = (await import('axe-core')).default
  const r = await axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] }, rules: { 'color-contrast': { enabled: false } } })
  return r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' | ')}`)
}

beforeAll(() => {
  ;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true
  ;(globalThis as any).IntersectionObserver ??= class { observe() {} unobserve() {} disconnect() {} takeRecords() { return [] } }
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  window.matchMedia = ((q: string) => ({ matches: reduce && /reduce/.test(q), media: q, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent() { return false } })) as any
  window.scrollTo = (() => {}) as any
  document.documentElement.lang = 'he'
  document.documentElement.dir = 'rtl'
})
beforeEach(() => { reduce = false })
afterEach(async () => { act(() => root?.unmount()); root = null; const { api } = await import('../src/api'); delete (api as any).modules; localStorage.clear() })

// ---------- live fake server ----------
const task = (): Task => ({ id: '00000000-0000-4000-8000-0000000000a1', kind: 'custom', title: 'משימה', points: 10, repeat: 'daily', approval: 'manual', active: true })
const liveCamp = (): Campaign => ({
  id: CID, slug: 'live-camp', name: 'קמפיין חי', orgKind: 'youth', template: 'branch', description: '', taskKinds: [], tasks: [task()], groups: [], competition: 'none',
  startsAt: new Date(Date.now() - 864e5).toISOString(), durationHours: 72, state: 'active', entitlement: { plan: 'free', maxParticipants: 0, hours: 72 },
  createdAt: '', demo: false, source: 'public', privacy: 'hidden', modules: { rewardShop: true },
} as unknown as Campaign)
const srvItem = (p: Record<string, unknown>) => ({ id: I1, name: 'גלידה', description: 'קופון', points: 50, stock: 5, available: 5, active: true, version: 2, per_profile_limit: null, category: 'treat', ...p })
type Srv = { wallet: { earned: number; spent: number; available: number; deficit: number }; items: any[]; orders: any[]; can_buy?: boolean }
const view = (s: Srv) => ({ campaign_id: CID, run_id: RUN, profile_id: PID, enabled: true, can_buy: s.can_buy ?? true, wallet: s.wallet, items: s.items, orders: s.orders })
const receipt = (b: any, replayed: boolean, wallet: Srv['wallet']) => ({ campaign_id: CID, run_id: RUN, profile_id: PID, item_id: b.item_id, request_id: b.request_id, order_id: O1, points: 50, state: 'RESERVED', replayed, wallet })

function liveShop(srv: Srv, onBuy: (b: any, n: number) => { status: number; data: any } | 'drop') {
  const bodies: any[] = []
  let n = 0
  const transport = vi.fn(async (b: any) => {
    bodies.push(b)
    if (b.action === 'participant-shop-view') return { status: 200, data: view(srv) }
    const r = onBuy(b, ++n)
    if (r === 'drop') throw new TypeError('Failed to fetch')
    return r
  })
  const deps = { owner: vi.fn(), workspace: vi.fn(), missionVersion: vi.fn(), invalidate: vi.fn(), transport, findProfile: vi.fn(() => ({ runId: RUN, profileId: PID, deviceToken: 'a'.repeat(64) })), local: localStorage }
  return { m: createLiveModules(deps as any), bodies, transport }
}
async function sheet(c: Campaign, m?: any) {
  const { api } = await import('../src/api')
  if (m) (api as any).modules = m
  const { ShopSheet } = await import('../src/features/shop/ParticipantShop')
  const { ToastProvider } = await import('../src/components/ui/kit')
  await mount(<ToastProvider><ShopSheet c={c} profileId={PID} open onClose={() => {}} /></ToastProvider>)
  await tick(120)
}

describe('live participant shop (fake campaign-api)', () => {
  it('wallet vs ranking, affordability, sold out, limit; the server view is the only source', async () => {
    const srv: Srv = { wallet: { earned: 130, spent: 100, available: 30, deficit: 0 }, items: [srvItem({}), srvItem({ id: I2, name: 'ספר', points: 20, available: 0, category: 'book' }), srvItem({ id: I3, name: 'כובע', points: 10, per_profile_limit: 1, category: 'gear' })], orders: [{ order_id: O1, item_id: I3, item_name: 'כובע', points: 10, state: 'FULFILLED', request_id: '00000000-0000-4000-8000-000000000101', created_at: new Date().toISOString() }] }
    const { m } = liveShop(srv, () => ({ status: 500, data: {} }))
    await sheet(liveCamp(), m)
    const w = document.querySelector('.shop__wallet')!
    expect(w.querySelector('.shop__wallet-v')!.textContent).toBe('30')
    expect(w.textContent).toContain('הניקוד שלך בדירוג130')
    expect(w.textContent).toContain('לא מוריד אותך בדירוג')
    // 50 > 30: missing 20, progress toward it
    const ice = cardOf('גלידה')
    expect(ice.textContent).toContain('חסרות לך 20 נקודות')
    expect(ice.querySelector('[role="progressbar"]')!.getAttribute('aria-valuenow')).toBe('30')
    expect(ice.querySelector<HTMLButtonElement>('.ui-btn')!.disabled).toBe(true)
    // sold out
    const book = cardOf('ספר')
    expect(book.classList.contains('is-out')).toBe(true)
    expect(book.querySelector('.shop__flag')!.textContent).toBe('נגמר')
    expect(book.querySelector<HTMLButtonElement>('.ui-btn')!.disabled).toBe(true)
    // per-participant limit reached (1, already delivered)
    expect(cardOf('כובע').textContent).toContain('כבר מימשת את הפרס הזה')
    expect(cardOf('כובע').querySelector<HTMLButtonElement>('.ui-btn')!.disabled).toBe(true)
    // categories filter (three categories present)
    await click([...document.querySelectorAll<HTMLButtonElement>('.shop__cats button')].find((b) => b.textContent === 'ספרים'))
    expect(document.querySelectorAll('.shop__card').length).toBe(1)
    // my orders
    await click(button('ההזמנות שלי'))
    expect(document.querySelector('.shop__orders')!.textContent).toContain('נמסר')
    expect(await axeSerious()).toEqual([])
  })

  it('lost answer: "try again" reuses the same request id; the server replays, nothing is ordered twice', async () => {
    const after = { earned: 100, spent: 50, available: 50, deficit: 0 }
    const srv: Srv = { wallet: { earned: 100, spent: 0, available: 100, deficit: 0 }, items: [srvItem({})], orders: [] }
    const { m, bodies } = liveShop(srv, (b, n) => (n === 1 ? 'drop' : { status: 200, data: receipt(b, true, after) }))
    await sheet(liveCamp(), m)
    await click(button('לממש: גלידה'))
    expect(text()).toContain('לממש את "גלידה"?')
    expect(document.querySelector('.shop__sum')!.textContent).toContain('אחרי המימוש50')
    await click(button('כן, לממש'), 150)
    expect(document.querySelector('[role="alert"]')!.textContent).toContain('לא בטוח שההזמנה נקלטה')
    expect(localStorage.getItem(shopReqKey(CID, PID, I1, 2))).toBeTruthy()
    srv.orders = [] // still unknown on the server side for this view
    await click(button('לנסות שוב'), 150)
    const buys = bodies.filter((b) => b.action === 'participant-shop-buy')
    expect(buys).toHaveLength(2)
    expect(buys[0].request_id).toBe(buys[1].request_id)
    expect(text()).toContain('ההזמנה כבר נקלטה קודם')
    expect(document.querySelector('.sr-only[aria-live="polite"]')!.textContent).toContain('כבר נקלטה')
    expect(localStorage.getItem(shopReqKey(CID, PID, I1, 2))).toBeNull()
  })

  it('a refused buy is explained from a fresh view (someone took the last one); a changed price too', async () => {
    const srv: Srv = { wallet: { earned: 100, spent: 0, available: 100, deficit: 0 }, items: [srvItem({ available: 1 })], orders: [] }
    const { m } = liveShop(srv, () => { srv.items = [srvItem({ available: 0 })]; return { status: 400, data: { code: 'INVALID_INPUT' } } })
    await sheet(liveCamp(), m)
    expect(cardOf('גלידה').textContent).toContain('נשאר אחרון!')
    await click(button('לממש: גלידה'))
    await click(button('כן, לממש'), 150)
    expect(document.querySelector('[role="alert"]')!.textContent).toContain('מישהו הקדים אותך')
    expect(button('כן, לממש')!.hasAttribute('disabled')).toBe(true) // the fresh view says sold out: no second try
    // pure rule: a new version with a new price
    const fresh = { enabled: true, canBuy: true, wallet: { earned: 100, spent: 0, available: 100 }, items: [{ id: I1, name: 'גלידה', description: '', points: 70, available: 3, version: 3 }], orders: [] }
    expect(explainRefusal(fresh, { id: I1, version: 2, points: 50 })).toContain('המחיר השתנה ל-70')
    expect(explainRefusal({ ...fresh, canBuy: false }, { id: I1, version: 3, points: 70 })).toContain('לא מקבלת הזמנות')
    expect(explainRefusal({ ...fresh, items: [] }, { id: I1, version: 3, points: 70 })).toContain('כבר לא בחנות')
  })

  it('a lost answer settles once the server view lists its request id (device key removed)', async () => {
    const srv: Srv = { wallet: { earned: 100, spent: 0, available: 100, deficit: 0 }, items: [srvItem({})], orders: [] }
    const { m } = liveShop(srv, () => 'drop')
    await expect(m.shopBuy!(CID, PID, { id: I1, version: 2 })).rejects.toBeTruthy()
    const k = shopReqKey(CID, PID, I1, 2), rid = localStorage.getItem(k)!
    expect(rid).toBeTruthy()
    srv.orders = [{ order_id: O1, item_id: I1, item_name: 'גלידה', points: 50, state: 'RESERVED', request_id: rid, created_at: new Date().toISOString() }]
    const v = await m.shopView!(CID, PID)
    expect(localStorage.getItem(k)).toBeNull()
    expect(v.orders[0]).toMatchObject({ itemId: I1, state: 'RESERVED' })
    expect(v.items[0]).toMatchObject({ category: 'treat', stock: 5, perProfileLimit: null })
  })

  it('deficit after a score correction is explained; a closed shop shows the catalog without buying', async () => {
    const srv: Srv = { wallet: { earned: 40, spent: 60, available: 0, deficit: 20 }, items: [srvItem({ points: 10 })], orders: [], can_buy: false }
    const { m } = liveShop(srv, () => ({ status: 500, data: {} }))
    await sheet(liveCamp(), m)
    expect(text()).toContain('מימשת 20 נקודות יותר')
    expect(text()).toContain('ולממש רק בזמן שהקמפיין פעיל')
    expect(cardOf('גלידה').querySelector<HTMLButtonElement>('.ui-btn')!.disabled).toBe(true)
  })

  it('module locked on the server → a plain "not available" state with retry, no shop controls', async () => {
    const { m } = liveShop({ wallet: { earned: 0, spent: 0, available: 0, deficit: 0 }, items: [], orders: [] }, () => ({ status: 500, data: {} }))
    ;(m as any).shopView = vi.fn(async () => { const { UnavailableError } = await import('../src/api/contracts'); throw new UnavailableError('MODULE_NOT_CONNECTED') })
    await sheet(liveCamp(), m)
    expect(text()).toContain('החנות לא זמינה כרגע')
    expect(button('לנסות שוב')).toBeTruthy()
    expect(document.querySelector('.shop__card')).toBeNull()
  })
})

describe('demo participant shop (labelled local store)', () => {
  async function demoSetup() {
    const { api } = await import('../src/api')
    await api.profiles.register('demo', { id: 'ps1', name: 'נועה', color: 'sky', restoreCode: 'AAA111' } as any)
    return (await api.campaigns.get('demo'))!
  }
  async function demoSheet(c: Campaign) {
    const { ShopSheet } = await import('../src/features/shop/ParticipantShop')
    const { ToastProvider } = await import('../src/components/ui/kit')
    await mount(<ToastProvider><ShopSheet c={c} profileId="ps1" open onClose={() => {}} /></ToastProvider>)
    await until(() => document.querySelector('.shop__wallet'))
  }

  it('full flow: labelled bonus, sold out, too expensive, buy with celebration, my orders, per-participant cap', async () => {
    const c = await demoSetup()
    await demoSheet(c)
    expect(text()).toContain('הדגמה: הפרסים לדוגמה')
    expect(document.querySelector('.shop__wallet-v')!.textContent).toBe('150')
    expect(cardOf('הפתעה מהמדריכים').textContent).toContain('נגמר')
    expect(cardOf('ערב סרט בסניף').textContent).toContain('חסרות לך 100 נקודות')
    await click(button('לממש: גלידה בפעולה'))
    await click(button('כן, לממש'))
    await until(() => text().includes('הפרס שמור לך!'))
    expect(document.querySelectorAll('.shop__cele i').length).toBe(12) // motion allowed here
    expect(text()).toContain('נשארו לך 110 נקודות')
    await tick(120)
    expect(document.activeElement?.textContent).toBe('הפרס שמור לך!') // focus moves to the result heading
    await click(button('להזמנות שלי'))
    await until(() => document.querySelector('.shop__orders')?.textContent?.includes('ממתין למסירה'))
    // second ice cream allowed (cap 2), third not
    await click(button('פרסים ('))
    await click(button('לממש: גלידה בפעולה'))
    await click(button('כן, לממש'))
    await until(() => document.querySelector('.shop__done'))
    await click(button('חזרה לחנות'), 100)
    await until(() => cardOf('גלידה בפעולה')?.textContent?.includes('הגעת למכסה: עד 2 למשתתף'))
    expect(await axeSerious()).toEqual([])
  }, 20000)

  it('reduced motion: the celebration is still (no moving pieces)', async () => {
    reduce = true
    const c = await demoSetup()
    await demoSheet(c)
    await click(button('לממש: גלידה בפעולה'))
    await click(button('כן, לממש'))
    await until(() => document.querySelector('.shop__cele'))
    const cele = document.querySelector('.shop__cele')!
    expect(cele.classList.contains('is-still')).toBe(true)
    expect(cele.querySelectorAll('i').length).toBe(0)
  })

  it('demo replay: the same request id is one order; offline is "not sure", never a second order', async () => {
    const c = await demoSetup()
    const { demoModules } = await import('../src/api/demoModules')
    const v = await demoModules.shopView!(c.id, 'ps1')
    const ice = v.items.find((i) => i.name === 'גלידה בפעולה')!
    const on = Object.getOwnPropertyDescriptor(Navigator.prototype, 'onLine')
    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false })
    await expect(demoModules.shopBuy!(c.id, 'ps1', ice)).rejects.toMatchObject({ name: expect.any(String) })
    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => true })
    const r1 = await demoModules.shopBuy!(c.id, 'ps1', ice)
    expect(r1.replayed).toBe(false)
    const after = await demoModules.shopView!(c.id, 'ps1')
    expect(after.orders.filter((o) => o.itemId === ice.id)).toHaveLength(1)
    expect(after.wallet).toMatchObject({ available: 110, spent: 40, earned: 0 })
    if (on) Object.defineProperty(navigator, 'onLine', on)
    // insufficient points → the same answer as campaign-api (INVALID_INPUT), explained by the screen
    const film = after.items.find((i) => i.name === 'ערב סרט בסניף')!
    await expect(demoModules.shopBuy!(c.id, 'ps1', film)).rejects.toMatchObject({ code: 'INVALID_INPUT' })
    expect(itemStatus(after, film)).toEqual({ kind: 'short', missing: 140 })
  })

  it('personal area slot lists prizes waiting for hand-over (demo labelled) and opens the shop', async () => {
    const c = await demoSetup()
    const { demoModules } = await import('../src/api/demoModules')
    const v = await demoModules.shopView!(c.id, 'ps1')
    await demoModules.shopBuy!(c.id, 'ps1', v.items.find((i) => i.name === 'בקבוק שתייה ממותג')!)
    const { ParticipantSlot } = await import('../src/features/participant/slots')
    await import('../src/features/shop/ParticipantShop') // registers the slot
    const { ToastProvider } = await import('../src/components/ui/kit')
    await mount(<ToastProvider><ParticipantSlot name="pending-prizes" campaign={c} profileId="ps1" /></ToastProvider>)
    await until(() => text().includes('פרסים שמחכים לך'))
    expect(text()).toContain('פרסים שמחכים לך')
    expect(text()).toContain('בקבוק שתייה ממותג')
    expect(text()).toContain('ממתין למסירה')
    await click(button('לחנות'))
    await until(() => document.querySelector('.shop__wallet'))
    expect(document.querySelectorAll('[role="dialog"]').length).toBe(0) // inline, not a second dialog
    await click(button('חזרה לאזור שלי'))
    expect(text()).toContain('פרסים שמחכים לך')
  })
})

describe('gating and helpers', () => {
  it('live: offered only when the server switch is on and the adapter has the participant calls; demo: the demo store', async () => {
    const { shopOffered } = await import('../src/features/shop/ParticipantShop')
    const c = liveCamp()
    expect(shopOffered(c, true)).toBe(false) // no modules API wired
    const { api } = await import('../src/api')
    ;(api as any).modules = { mode: 'live', shopView: vi.fn(), shopBuy: vi.fn() }
    expect(shopOffered(c, true)).toBe(true)
    expect(shopOffered(c, false)).toBe(false)
    expect(shopOffered(c, undefined)).toBe(false)
    const demo = { ...c, id: 'demo', demo: true } as Campaign
    expect(shopOffered(demo, undefined)).toBe(true)
    localStorage.setItem('givemitz:demo:shop:v2:demo', JSON.stringify({ v: 2, enabled: false }))
    expect(shopOffered(demo, undefined)).toBe(false)
  })
  it('status texts and CSV (formula injection neutralised, BOM, newest first)', () => {
    const v = { enabled: true, canBuy: true, wallet: { earned: 1, spent: 0, available: 1 }, items: [], orders: [] }
    expect(statusText(itemStatus(v, { id: I1, name: 'x', description: '', points: 2, available: 1, version: 1 }))).toBe('חסרה לך נקודה אחת')
    expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`)
    expect(csvCell('-2')).toBe(`"'-2"`)
    const csv = ordersCsv([
      { id: 'a', alias: '@דני', itemName: 'גלידה', points: 40, state: 'RESERVED', at: '2026-12-10T10:00:00.000Z' },
      { id: 'b', alias: 'רות', itemName: 'ספר', points: 120, state: 'CANCELLED', at: '2026-12-11T10:00:00.000Z' },
    ])
    expect(csv.startsWith('﻿"תאריך","משתתף","פרס","נקודות","מצב"')).toBe(true)
    const rows = csv.trim().split('\r\n')
    expect(rows[1]).toContain('"רות","ספר","120","בוטל"')
    expect(rows[2]).toContain(`"'@דני"`)
  })
})
