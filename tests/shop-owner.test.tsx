/**
 * ws-shop: the owner side of the reward shop (jsdom): catalog with pictures and categories (R65), hide/show, preview as
 * participant, deliveries (נמסר / cancel with a second confirmation), history, CSV, the demo store, truthful gating of
 * the category and picture controls, and the live adapter's request shapes. Not looked at in a real browser here.
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import type { Campaign, Task } from '../src/domain/app'
import { withModules, DEMO_CAPS, type ModuleCaps } from '../src/domain/modules'
import { createLiveModules } from '../src/api/live/modules'
vi.mock('../src/config/accepted', () => ({ liveAccepted: () => true }))

const CID = '00000000-0000-4000-8000-0000000000c1'
const IT = '00000000-0000-4000-8000-0000000000e1'
const MR = '00000000-0000-4000-8000-0000000000aa'
const OR = '00000000-0000-4000-8000-0000000000f1'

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
const click = async (b: HTMLElement | undefined, ms = 80) => { expect(b).toBeTruthy(); await act(async () => { b!.click() }); await tick(ms) }
async function until(ok: () => unknown) { for (let n = 0; n < 80 && !ok(); n++) await tick(50); expect(ok()).toBeTruthy() }
const card = (title: string) => [...document.querySelectorAll('.ft')].find((x) => x.querySelector('h3')?.textContent === title)!
const item = (name: string) => [...document.querySelectorAll('.os__item')].find((x) => x.querySelector('b')?.textContent === name) as HTMLElement
const task = (): Task => ({ id: '00000000-0000-4000-8000-0000000000a1', kind: 'custom', title: 'משימה', points: 10, repeat: 'daily', approval: 'manual', active: true })
const liveCamp = (): Campaign => ({
  id: CID, slug: 'live-camp', name: 'קמפיין חי', orgKind: 'youth', template: 'branch', description: '', taskKinds: [], tasks: [task()], groups: [], competition: 'none',
  startsAt: new Date(Date.now() - 864e5).toISOString(), durationHours: 72, state: 'active', entitlement: { plan: 'free', maxParticipants: 0, hours: 72 },
  createdAt: '', demo: false, source: 'owner', privacy: 'hidden',
} as Campaign)
const CAPS: ModuleCaps = { ...DEMO_CAPS, rewardShop: true }
async function axeSerious() {
  document.title = 'GiveMitz'
  const axe = (await import('axe-core')).default
  const r = await axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] }, rules: { 'color-contrast': { enabled: false } } })
  return r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' | ')}`)
}
async function dash(c: Campaign) {
  const { Ctx } = await import('../src/pages/dashboard/ctx')
  const { ToastProvider } = await import('../src/components/ui/kit')
  const { FeaturesTab } = await import('../src/pages/dashboard/tabs/Features')
  const as = <T,>(data: T) => ({ data, loading: false, error: null, reload: () => {}, set: () => {} }) as any
  const state = { c }
  const ctx = { get c() { return state.c }, setC: (x: Campaign) => { state.c = x }, save: async () => {}, reports: as([]), snap: as(null), people: as([]), upgrade: () => {}, share: () => {}, go: vi.fn() } as any
  await mount(<ToastProvider><Ctx.Provider value={ctx}>{<FeaturesTab />}</Ctx.Provider></ToastProvider>)
  await tick(300)
  await click(button('ניהול החנות'))
  await until(() => document.querySelector('.os__grid, .os__quick'))
  return { state }
}

beforeAll(() => {
  ;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true
  ;(globalThis as any).IntersectionObserver ??= class { observe() {} unobserve() {} disconnect() {} takeRecords() { return [] } }
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  window.matchMedia = ((q: string) => ({ matches: false, media: q, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent() { return false } })) as any
  window.scrollTo = (() => {}) as any
  document.documentElement.lang = 'he'
  document.documentElement.dir = 'rtl'
})
afterEach(async () => { act(() => root?.unmount()); root = null; const { api } = await import('../src/api'); delete (api as any).modules; localStorage.clear() })

describe('owner shop on the demo store (labelled)', () => {
  it('first concurrent reads seed the demo store once (catalog and orders agree on the sample ids)', async () => {
    const { demoModules } = await import('../src/api/demoModules')
    const [cat, ord] = await Promise.all([demoModules.shopCatalog('demo'), demoModules.shopOrders('demo')])
    const ids = new Set(cat.items.map((i) => i.id))
    expect(ord.orders.every((o) => ids.has(o.itemId!))).toBe(true)
    expect((await demoModules.shopCatalog('demo')).items.map((i) => i.id)).toEqual(cat.items.map((i) => i.id))
  })
  it('catalog with categories and drawn art, sold out badge, hide/show, preview as participant, axe', async () => {
    const { api } = await import('../src/api')
    const c = (await api.campaigns.get('demo'))!
    await dash(c)
    expect(text()).toContain('הדגמה: הפרסים וההזמנות לדוגמה')
    expect(document.querySelectorAll('.os__item').length).toBe(6)
    expect(item('ערב סרט בסניף').textContent).toContain('חוויות')
    expect(item('הפתעה מהמדריכים').textContent).toContain('נגמר')
    expect(item('גלידה בפעולה').querySelector('svg[aria-hidden="true"]')).toBeTruthy()
    expect(await axeSerious()).toEqual([])
    // hide → shown as hidden; show again
    await click(button('הסתרה: ספר קריאה לבחירה'), 300)
    expect(item('ספר קריאה לבחירה').textContent).toContain('מוסתר')
    await click(button('הצגה: ספר קריאה לבחירה'), 300)
    expect(item('ספר קריאה לבחירה').textContent).not.toContain('מוסתר')
    // preview as participant, inline, buying off
    await click(button('תצוגה כמשתתף'))
    expect(text()).toContain('תצוגה מקדימה')
    expect(text()).toContain('יתרה לדוגמה')
    const b = [...document.querySelectorAll<HTMLButtonElement>('.shop__card .ui-btn')]
    expect(b.length).toBe(6)
    expect(b.every((x) => x.disabled)).toBe(true)
    expect(await axeSerious()).toEqual([])
    await click(button('חזרה לניהול'))
    expect(document.querySelector('.os__grid')).toBeTruthy()
  }, 20000)

  it('edit: category and an uploaded picture are saved; the thumbnail shows the picture', async () => {
    const { api } = await import('../src/api')
    const c = (await api.campaigns.get('demo'))!
    await dash(c)
    await click(button('עריכה: גלידה בפעולה'))
    const form = document.querySelector('form.os__form')!
    const sel = form.querySelector('select')!
    await act(async () => { sel.value = 'gift'; sel.dispatchEvent(new Event('change', { bubbles: true })) })
    const input = form.querySelector<HTMLInputElement>('input[type="file"]')!
    const png = new File([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3])], 'p.png', { type: 'image/png' })
    Object.defineProperty(input, 'files', { configurable: true, value: [png] })
    await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })) })
    await until(() => form.querySelector('.shop__thumb img'))
    await click(button('שמירה'), 300)
    await until(() => item('גלידה בפעולה')?.querySelector('img'))
    expect(item('גלידה בפעולה').textContent).toContain('מתנות')
    const { demoModules } = await import('../src/api/demoModules')
    const saved = (await demoModules.shopCatalog('demo')).items.find((i) => i.name === 'גלידה בפעולה')!
    expect(saved).toMatchObject({ category: 'gift', imageUrl: expect.stringMatching(/^data:image\//) })
    // remove the picture again
    await click(button('עריכה: גלידה בפעולה'))
    await click(button('בלי תמונה'))
    await click(button('שמירה'), 300)
    await until(() => !item('גלידה בפעולה')?.querySelector('img'))
  }, 20000)

  it('deliveries: fulfil, cancel needs a second click and says the points return; history filter; CSV of all orders', async () => {
    const { api } = await import('../src/api')
    const c = (await api.campaigns.get('demo'))!
    await dash(c)
    await click(button('למסירה (2)'))
    expect(document.querySelectorAll('.os__order').length).toBe(2)
    await click(button('סימון ההזמנה של נועה כנמסרה'), 300)
    expect(document.querySelectorAll('.os__order').length).toBe(1)
    await click(button('ביטול ההזמנה של איתי'))
    expect(text()).toContain('נקודות יחזרו לאיתי')
    await click(button('כן, לבטל'), 400)
    expect(text()).toContain('אין מה למסור')
    await click(button('היסטוריה'))
    expect(document.querySelectorAll('.os__order').length).toBe(3)
    await click(button('בוטלו'))
    expect(document.querySelectorAll('.os__order').length).toBe(1)
    let blob: Blob | null = null
    const create = vi.fn((b: Blob) => { blob = b; return 'blob:x' })
    Object.assign(URL, { createObjectURL: create, revokeObjectURL: vi.fn() })
    HTMLAnchorElement.prototype.click = vi.fn()
    await click(button('קובץ CSV'))
    expect(create).toHaveBeenCalled()
    const csv = await blob!.text()
    expect(csv.split('\r\n')[0]).toContain('"תאריך","משתתף","פרס","נקודות","מצב"')
    expect(csv).toContain('"איתי","בקבוק שתייה ממותג","90","בוטל"')
    expect(csv).toContain('"נועה","גלידה בפעולה","40","נמסר"')
  }, 20000)
})

describe('owner shop on a live campaign (fake adapter): truthful controls', () => {
  function fake(categories: boolean, upload: boolean) {
    let cat: any = { enabled: true, version: 2, items: [{ id: IT, name: 'גלידה', description: '', points: 40, stock: 5, available: 5, active: true, version: 1, perProfileLimit: null, imageRequestId: null, ...(categories ? { category: null } : {}) }], ...(categories ? { categories: true } : {}) }
    return {
      mode: 'live', quizAnswered: () => null,
      shopCatalog: vi.fn(async () => cat),
      shopToggle: vi.fn(async () => cat),
      shopSaveItem: vi.fn(async (_c: string, i: any) => { cat = { ...cat, items: [{ ...cat.items[0], ...i, version: i.version + 1, ...(i.imageRequestId ? { imageUrl: 'https://media.example.invalid/x.png' } : {}) }] }; return cat.items }),
      shopOrders: vi.fn(async () => ({ orders: [], nextCursor: null })),
      shopResolve: vi.fn(),
      ...(upload ? { shopUploadImage: vi.fn(async () => ({ requestId: MR, url: 'https://media.example.invalid/x.png' })) } : {}),
    }
  }
  it('R30/R31 server (no categories flag) and no accepted media: no category select, no upload button', async () => {
    const shop = fake(false, false)
    const { api } = await import('../src/api')
    ;(api as any).modules = shop
    await dash(withModules(liveCamp(), { caps: CAPS, rewardShop: true }))
    await click(button('עריכה: גלידה'))
    expect(document.querySelector('form.os__form select')).toBeNull()
    expect(button('העלאת תמונה')).toBeUndefined()
    expect(text()).toContain('מוצג איור של מתנה')
    await click(button('שמירה'), 200)
    const sent = shop.shopSaveItem.mock.calls[0][1]
    expect('category' in sent).toBe(false)
    expect('imageRequestId' in sent).toBe(false)
  }, 20000)
  it('R65 server + accepted media: category and picture reference are sent; untouched fields are not', async () => {
    const shop = fake(true, true)
    const { api } = await import('../src/api')
    ;(api as any).modules = shop
    await dash(withModules(liveCamp(), { caps: CAPS, rewardShop: true }))
    await click(button('עריכה: גלידה'))
    const form = document.querySelector('form.os__form')!
    const sel = form.querySelector('select')!
    await act(async () => { sel.value = 'treat'; sel.dispatchEvent(new Event('change', { bubbles: true })) })
    const input = form.querySelector<HTMLInputElement>('input[type="file"]')!
    Object.defineProperty(input, 'files', { configurable: true, value: [new File(['x'], 'a.png', { type: 'image/png' })] })
    await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })) })
    await tick(100)
    await click(button('שמירה'), 200)
    expect(shop.shopUploadImage).toHaveBeenCalledWith(CID, expect.any(File))
    expect(shop.shopSaveItem.mock.calls[0][1]).toMatchObject({ category: 'treat', imageRequestId: MR })
    // a second edit that touches nothing sends neither (the server keeps them)
    await click(button('עריכה: גלידה'))
    await click(button('שמירה'), 200)
    const again = shop.shopSaveItem.mock.calls[1][1]
    expect('category' in again || 'imageRequestId' in again).toBe(false)
  }, 20000)
})

describe('live adapter: owner shop shapes (fake campaign-workspace)', () => {
  it('category / image reference only when given; catalog flag and per-item fields mapped; upload only with the dep', async () => {
    const srvItem = { id: IT, name: 'גלידה', description: '', points: 40, stock: 5, available: 5, active: true, version: 1, per_profile_limit: null, image_request_id: MR, image_url: `https://cdn.example.invalid/campaigns/${CID}/cover-${MR}.png`, category: 'book' }
    const workspace = vi.fn(async (_k: string, _c: string, action: string, _b: any) => {
      if (action === 'shop-catalog') return { campaign_id: CID, enabled: true, version: 2, categories: true, items: [srvItem] }
      if (action === 'shop-save-item') return { campaign_id: CID, items: [srvItem] }
      if (action === 'shop-orders') return { campaign_id: CID, orders: [{ id: OR, run_id: CID, profile_id: CID, alias: 'דני', item_id: IT, item_name: 'גלידה', points: 40, state: 'RESERVED', created_at: '2026-12-11T10:00:00.000Z' }], next_cursor: null }
      throw new Error(action)
    })
    const base = { owner: vi.fn(), workspace, missionVersion: vi.fn(), invalidate: vi.fn(), transport: vi.fn(), findProfile: vi.fn(), local: localStorage }
    const m = createLiveModules(base as any)
    expect('shopUploadImage' in m).toBe(false)
    const cat = await m.shopCatalog(CID)
    expect(cat.categories).toBe(true)
    expect(cat.items[0]).toMatchObject({ category: 'book', imageRequestId: MR, imageUrl: srvItem.image_url })
    await m.shopSaveItem(CID, { id: IT, name: 'גלידה', description: '', points: 40, stock: 5, active: true, perProfileLimit: null, version: 1 })
    expect(workspace.mock.calls.at(-1)![3]).not.toHaveProperty('category')
    expect(workspace.mock.calls.at(-1)![3]).not.toHaveProperty('image_request_id')
    await m.shopSaveItem(CID, { id: IT, name: 'גלידה', description: '', points: 40, stock: 5, active: true, perProfileLimit: null, version: 1, category: null, imageRequestId: MR })
    expect(workspace.mock.calls.at(-1)![3]).toMatchObject({ category: null, image_request_id: MR })
    await expect(m.shopSaveItem(CID, { id: IT, name: 'x', description: '', points: 1, stock: 1, active: true, perProfileLimit: null, version: 1, category: 'cash' as any })).rejects.toMatchObject({ code: 'INVALID_SHOP_ITEM' })
    expect((await m.shopOrders(CID)).orders[0].itemId).toBe(IT)
    const up = vi.fn(async () => ({ requestId: MR, url: 'https://x.invalid/a.png' }))
    const m2 = createLiveModules({ ...base, uploadImage: up } as any)
    expect(await m2.shopUploadImage!(CID, new File(['x'], 'a.png', { type: 'image/png' }))).toEqual({ requestId: MR, url: 'https://x.invalid/a.png' })
    await expect(m2.shopUploadImage!('nope', new File(['x'], 'a.png'))).rejects.toMatchObject({ code: 'INVALID_ID' })
  })
})
