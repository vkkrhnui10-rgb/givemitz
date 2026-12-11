/**
 * D5: owner screen for the reward shop. The live adapter against a fake campaign-workspace (no network), the
 * dashboard screen gated by capabilities.reward_shop (on/off) and the labelled local demo. jsdom only: the screen was
 * NOT looked at in a browser at 320–1440px.
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import type { Campaign, Task } from '../src/domain/app'
import { withModules, DEMO_CAPS, type ModuleCaps } from '../src/domain/modules'
import { createLiveModules } from '../src/api/live/modules'
// This build "accepted" the feature (VITE_GM_ACCEPTED), without switching the app to live mode.
vi.mock('../src/config/accepted', () => ({ liveAccepted: () => true }))
import { routedModules } from '../src/api/routedModules'
import { ownerShopOf, shopItemInputError } from '../src/api/ownerShop'
import { RejectedError, UnavailableError } from '../src/api/contracts'

const CID = '00000000-0000-4000-8000-0000000000c1'
const IT = '00000000-0000-4000-8000-0000000000e1'
const OR = '00000000-0000-4000-8000-0000000000f1'
const RUN = '00000000-0000-4000-8000-0000000000d1'
const PID = '00000000-0000-4000-8000-0000000000b1'
const NEW = '00000000-0000-4000-8000-0000000000e2'

const srvItem = (p: Record<string, unknown> = {}) => ({ id: IT, name: 'גלידה', description: 'קופון', points: 50, stock: 5, available: 4, active: true, version: 2, per_profile_limit: 1, image_request_id: null, ...p })
const srvCat = (p: Record<string, unknown> = {}) => ({ campaign_id: CID, enabled: false, version: 3, items: [srvItem()], ...p })
const srvOrder = (p: Record<string, unknown> = {}) => ({ id: OR, run_id: RUN, profile_id: PID, alias: 'דני', item_id: IT, item_name: 'גלידה', points: 50, state: 'RESERVED', created_at: '2026-12-11T10:00:00.000Z', ...p })

function live(owner: (kind: string, cid: string, action: string, body: any) => Promise<any>) {
  // The owner shop is served by campaign-workspace only: a call on the campaign-api owner path is a bug.
  const deps = { workspace: vi.fn(owner), owner: vi.fn(async (_k: string, _c: string, action: string) => { throw new Error('shop call sent to campaign-api: ' + action) }), missionVersion: vi.fn(), invalidate: vi.fn(), transport: vi.fn(), findProfile: vi.fn(), local: localStorage }
  return { deps, m: createLiveModules(deps as any) }
}

describe('live owner shop (fake campaign-workspace)', () => {
  it('the owner shop is hidden on a live campaign unless this build accepted reward-shop', async () => {
    const { ownerShopFor } = await import('../src/pages/dashboard/parts/RewardShop')
    const c = withModules(liveCamp(), { caps: CAPS } as any)
    expect(ownerShopFor(c, false)).toBeNull()
  })
  it('catalog is a read; toggle/save/resolve are confirmed writes with the server shapes', async () => {
    const { deps, m } = live(async (_k, _c, action, body) => {
      if (action === 'shop-catalog') return srvCat()
      if (action === 'shop-toggle') return srvCat({ enabled: body.enabled, version: 4 })
      if (action === 'shop-save-item') return { campaign_id: CID, items: [srvItem({ name: body.name, version: 3 })] }
      if (action === 'shop-orders') return { campaign_id: CID, orders: [srvOrder()], next_cursor: null }
      if (action === 'shop-resolve') return { campaign_id: CID, order_id: body.order_id, state: body.state }
      throw new Error(action)
    })
    expect(ownerShopOf(m)).not.toBeNull()
    const cat = await m.shopCatalog(CID)
    expect(cat).toEqual({ enabled: false, version: 3, items: [{ id: IT, name: 'גלידה', description: 'קופון', points: 50, stock: 5, available: 4, active: true, version: 2, perProfileLimit: 1, imageRequestId: null }] })
    expect(deps.workspace).toHaveBeenLastCalledWith('read', CID, 'shop-catalog', {})
    expect((await m.shopToggle(CID, true, 3)).enabled).toBe(true)
    expect(deps.workspace).toHaveBeenLastCalledWith('write', CID, 'shop-toggle', { enabled: true, version: 3, confirmed: true })
    expect(deps.invalidate).toHaveBeenCalledWith(CID)
    const items = await m.shopSaveItem(CID, { id: IT, name: ' ארטיק ', description: '', points: 40, stock: 6, active: true, perProfileLimit: null, version: 2 })
    expect(items[0]).toMatchObject({ name: 'ארטיק', version: 3 })
    expect(deps.workspace).toHaveBeenLastCalledWith('write', CID, 'shop-save-item', { id: IT, name: 'ארטיק', description: '', points: 40, stock: 6, active: true, version: 2, per_profile_limit: null, confirmed: true })
    expect(await m.shopOrders(CID)).toEqual({ orders: [{ id: OR, alias: 'דני', itemName: 'גלידה', points: 50, state: 'RESERVED', at: '2026-12-11T10:00:00.000Z', itemId: IT }], nextCursor: null })
    expect(deps.workspace).toHaveBeenLastCalledWith('read', CID, 'shop-orders', { after_id: null, limit: 50 })
    expect(await m.shopResolve(CID, OR, 'FULFILLED')).toEqual({ orderId: OR, state: 'FULFILLED' })
    expect(deps.workspace).toHaveBeenLastCalledWith('write', CID, 'shop-resolve', { order_id: OR, state: 'FULFILLED', confirmed: true })
  })
  it('the routed live entry passes the owner shop calls through (R1); a modules object without them → not connected', async () => {
    const { deps, m } = live(async (_k, _c, action) => { if (action === 'shop-catalog') return srvCat(); throw new Error(action) })
    const routed = routedModules(Promise.resolve({ modules: m }), () => localStorage)
    expect(ownerShopOf(routed)).not.toBeNull()
    expect((await routed.shopCatalog(CID)).version).toBe(3)
    expect(deps.workspace).toHaveBeenLastCalledWith('read', CID, 'shop-catalog', {})
    const { shopCatalog: _a, shopToggle: _b, shopSaveItem: _c, shopOrders: _d, shopResolve: _e, ...bare } = m
    await expect(routedModules(Promise.resolve({ modules: bare }), () => localStorage).shopCatalog(CID)).rejects.toBeInstanceOf(UnavailableError)
    await expect(routedModules(Promise.resolve({}), () => localStorage).shopOrders(CID)).rejects.toBeInstanceOf(UnavailableError)
  })
  it('env gate off (409 DISABLED) or R30 missing → "not connected", never success; bad input never sent', async () => {
    const off = live(async () => { throw new RejectedError('DISABLED') })
    await expect(off.m.shopCatalog(CID)).rejects.toBeInstanceOf(UnavailableError)
    const locked = live(async () => { throw new RejectedError('MODULE_LOCKED') })
    await expect(locked.m.shopToggle(CID, true, 0)).rejects.toBeInstanceOf(UnavailableError)
    const { deps, m } = live(async () => srvCat())
    await expect(m.shopSaveItem(CID, { id: IT, name: '<b>', description: '', points: 1, stock: 1, active: true, perProfileLimit: null, version: 0 })).rejects.toMatchObject({ code: 'INVALID_SHOP_ITEM' })
    await expect(m.shopSaveItem(CID, { id: 'nope', name: 'x', description: '', points: 1, stock: 1, active: true, perProfileLimit: null, version: 0 })).rejects.toMatchObject({ code: 'INVALID_ID' })
    expect(deps.workspace).not.toHaveBeenCalled()
    // a server reply that breaks the contract (orders on another campaign) is not shown
    const bad = live(async () => ({ campaign_id: NEW, orders: [], next_cursor: null }))
    await expect(bad.m.shopOrders(CID)).rejects.toBeTruthy()
  })
  it('item rules match the server limits', () => {
    const ok = { name: 'פרס', description: '', points: 1, stock: 0, perProfileLimit: null }
    expect(shopItemInputError(ok)).toBeNull()
    expect(shopItemInputError({ ...ok, name: ' ' })).toBeTruthy()
    expect(shopItemInputError({ ...ok, points: 0 })).toBeTruthy()
    expect(shopItemInputError({ ...ok, stock: 10001 })).toBeTruthy()
    expect(shopItemInputError({ ...ok, perProfileLimit: 101 })).toBeTruthy()
    expect(shopItemInputError({ ...ok, description: 'a\nb' })).toBeTruthy()
  })
})

// ---------- dashboard screen ----------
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
const card = (title: string) => [...document.querySelectorAll('.ft')].find((x) => x.querySelector('h3')?.textContent === title)!
const task = (p: Partial<Task> = {}): Task => ({ id: '00000000-0000-4000-8000-0000000000a1', kind: 'custom', title: 'משימה', points: 10, repeat: 'daily', approval: 'manual', active: true, ...p })
const liveCamp = (extra: Partial<Campaign> = {}): Campaign => ({
  id: CID, slug: 'live-camp', name: 'קמפיין חי', orgKind: 'youth', template: 'branch', description: '', taskKinds: [], tasks: [task()], groups: [], competition: 'none',
  startsAt: new Date(Date.now() - 864e5).toISOString(), durationHours: 72, state: 'active', entitlement: { plan: 'free', maxParticipants: 0, hours: 72 },
  createdAt: '', demo: false, source: 'owner', privacy: 'hidden', ...extra,
} as Campaign)
const CAPS: ModuleCaps = { ...DEMO_CAPS, rewardShop: true }

async function dash(c: Campaign) {
  const { Ctx } = await import('../src/pages/dashboard/ctx')
  const { ToastProvider } = await import('../src/components/ui/kit')
  const { FeaturesTab } = await import('../src/pages/dashboard/tabs/Features')
  const as = <T,>(data: T) => ({ data, loading: false, error: null, reload: () => {}, set: () => {} }) as any
  const state = { c }
  const ctx = { get c() { return state.c }, setC: (x: Campaign) => { state.c = x }, save: async () => {}, reports: as([]), snap: as(null), people: as([]), upgrade: () => {}, share: () => {}, go: vi.fn() } as any
  await mount(<ToastProvider><Ctx.Provider value={ctx}>{<FeaturesTab />}</Ctx.Provider></ToastProvider>)
  await tick(300)
  return { state }
}
async function axeSerious() {
  document.title = 'GiveMitz'
  const axe = (await import('axe-core')).default
  const r = await axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] }, rules: { 'color-contrast': { enabled: false } } })
  return [...r.violations, ...r.incomplete.filter((v) => v.id === 'aria-prohibited-attr')].filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' | ')}`)
}

beforeAll(() => {
  ;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true
  ;(globalThis as any).IntersectionObserver ??= class { observe() {} unobserve() {} disconnect() {} takeRecords() { return [] } }
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  window.matchMedia = ((q: string) => ({ matches: /reduce/.test(q), media: q, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent() { return false } })) as any
  window.scrollTo = (() => {}) as any
  document.documentElement.lang = 'he'
  document.documentElement.dir = 'rtl'
})
afterEach(async () => { act(() => root?.unmount()); root = null; const { api } = await import('../src/api'); delete (api as any).modules; localStorage.clear() })

function fakeShop() {
  let cat = { enabled: false, version: 0, items: [] as any[] }
  return {
    mode: 'live', quizAnswered: () => null,
    shopCatalog: vi.fn(async () => cat),
    shopToggle: vi.fn(async (_c: string, enabled: boolean, version: number) => { cat = { ...cat, enabled, version: version + 1 }; return cat }),
    shopSaveItem: vi.fn(async (_c: string, i: any) => { cat = { ...cat, items: [{ ...i, available: i.stock, version: i.version + 1 }] }; return cat.items }),
    shopOrders: vi.fn(async () => ({ orders: [{ id: OR, alias: 'דני', itemName: 'גלידה', points: 50, state: 'RESERVED', at: '2026-12-11T10:00:00.000Z' }], nextCursor: null })),
    shopResolve: vi.fn(async (_c: string, orderId: string, state: string) => ({ orderId, state })),
  }
}
const setInput = (label: string, value: string) => {
  const l = [...document.querySelectorAll('label')].find((x) => x.textContent?.includes(label))!
  const el = document.getElementById(l.htmlFor) as HTMLInputElement
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
  set.call(el, value)
  el.dispatchEvent(new Event('input', { bubbles: true }))
}

describe('dashboard: reward shop owner screen', () => {
  it('capability off → "בקרוב", no manage button, no shop call', async () => {
    const shop = fakeShop()
    const { api } = await import('../src/api')
    ;(api as any).modules = shop
    await dash(liveCamp())
    expect(card('חנות פרסים').textContent).toContain('בקרוב')
    expect(button('ניהול החנות')).toBeUndefined()
    expect(shop.shopCatalog).not.toHaveBeenCalled()
  })
  it('capability on but the adapter has no owner calls → status only, says it is not connected', async () => {
    const { api } = await import('../src/api')
    ;(api as any).modules = { mode: 'live', quizAnswered: () => null }
    await dash(withModules(liveCamp(), { caps: CAPS, rewardShop: false }))
    expect(card('חנות פרסים').textContent).toContain('סגורה')
    expect(card('חנות פרסים').textContent).toContain('עוד לא מחובר')
    expect(button('ניהול החנות')).toBeUndefined()
  })
  it('capability on: open the shop, add an item (shop row created closed first), fulfil an order; ranking note shown', async () => {
    const shop = fakeShop()
    const { api } = await import('../src/api')
    ;(api as any).modules = shop
    const { state } = await dash(withModules(liveCamp(), { caps: CAPS, rewardShop: false }))
    expect(card('חנות פרסים').textContent).toContain('לא מורידה')
    await act(async () => { button('ניהול החנות')!.click() })
    await tick(100)
    expect(shop.shopCatalog).toHaveBeenCalledWith(CID)
    expect(text()).toContain('לא מורידה את המשתתף')
    expect(text()).not.toContain('הדגמה')
    // add an item
    await act(async () => { button('פרס חדש')!.click() })
    await tick()
    await act(async () => { setInput('שם הפרס', 'גלידה') })
    await act(async () => { button('הוספה')!.click() })
    await tick(100)
    expect(shop.shopToggle).toHaveBeenCalledWith(CID, false, 0)
    expect(shop.shopSaveItem).toHaveBeenCalledWith(CID, expect.objectContaining({ name: 'גלידה', points: 50, stock: 10, version: 0, perProfileLimit: null, active: true }))
    expect(text()).toContain('נשארו 10 מתוך 10')
    // open the shop
    const sw = document.querySelector<HTMLElement>('[aria-label="חנות פתוחה למשתתפים"]')!
    await act(async () => { sw.click() })
    await tick(100)
    expect(shop.shopToggle).toHaveBeenLastCalledWith(CID, true, 1)
    expect((state.c as any).modules.rewardShop).toBe(true)
    // fulfil the order (deliveries tab)
    await act(async () => { button('למסירה')!.click() })
    await act(async () => { button('סימון ההזמנה של דני')!.click() })
    await tick(100)
    expect(shop.shopResolve).toHaveBeenCalledWith(CID, OR, 'FULFILLED')
    expect(text()).toContain('אין מה למסור')
    await act(async () => { button('היסטוריה')!.click() })
    expect(text()).toContain('נמסרה')
    expect(await axeSerious()).toEqual([])
  }, 20000)
  it('cancel needs a second confirmation click', async () => {
    const shop = fakeShop()
    const { api } = await import('../src/api')
    ;(api as any).modules = shop
    await dash(withModules(liveCamp(), { caps: CAPS, rewardShop: true }))
    await act(async () => { button('ניהול החנות')!.click() })
    await tick(100)
    await act(async () => { button('למסירה')!.click() })
    await act(async () => { button('ביטול ההזמנה של דני')!.click() })
    await tick()
    expect(shop.shopResolve).not.toHaveBeenCalled()
    expect(text()).toContain('50 נקודות יחזרו לדני')
    await act(async () => { button('כן, לבטל')!.click() })
    await tick(100)
    expect(shop.shopResolve).toHaveBeenCalledWith(CID, OR, 'CANCELLED')
  }, 20000)
})

describe('demo reward shop (local, labelled)', () => {
  it('demo store keeps the server rules; the screen says it is a demo', async () => {
    const { api } = await import('../src/api')
    const { demoModules } = await import('../src/api/demoModules')
    await api.auth.signInWithGoogle()
    await api.profiles.register('demo', { id: 'ps1', name: 'נועה', color: 'sky', restoreCode: 'AAA111' })
    // ws-shop: the demo store opens with labelled sample prizes and sample orders (version 1)
    const c0 = await demoModules.shopCatalog('demo')
    expect(c0).toMatchObject({ enabled: true, version: 1, categories: true })
    expect(c0.items.length).toBe(6)
    await expect(demoModules.shopToggle('demo', false, 0)).rejects.toMatchObject({ code: 'VERSION_CONFLICT' })
    const c1 = await demoModules.shopToggle('demo', true, 1)
    expect(c1).toMatchObject({ enabled: true, version: 2 })
    const { orders } = await demoModules.shopOrders('demo')
    const reserved = orders.find((o) => o.state === 'RESERVED')!
    const item = c1.items.find((i) => i.id === reserved.itemId)!
    // stock can never go below what is reserved
    await expect(demoModules.shopSaveItem('demo', { ...item, stock: 0, version: item.version })).rejects.toMatchObject({ code: 'VERSION_CONFLICT' })
    await demoModules.shopResolve('demo', reserved.id, 'CANCELLED')
    await expect(demoModules.shopResolve('demo', reserved.id, 'FULFILLED')).rejects.toMatchObject({ code: 'CONFLICT' })
    // category kept when omitted, cleared with null; an unknown key refused
    const it0 = (await demoModules.shopCatalog('demo')).items[0]
    const [saved] = (await demoModules.shopSaveItem('demo', { ...it0, version: it0.version, category: undefined })).filter((i) => i.id === it0.id)
    expect(saved.category).toBe(it0.category)
    await expect(demoModules.shopSaveItem('demo', { ...saved, category: 'cash' as any })).rejects.toMatchObject({ code: 'INVALID_SHOP_ITEM' })
    const c = (await api.campaigns.get('demo'))!
    await dash(c)
    expect(card('חנות פרסים').textContent).toContain('הדגמה')
    await act(async () => { button('ניהול החנות')!.click() })
    await tick(200)
    expect(text()).toContain('הדגמה: הפרסים וההזמנות לדוגמה')
    expect(text()).toContain('החנות פתוחה')
  }, 20000)
})
