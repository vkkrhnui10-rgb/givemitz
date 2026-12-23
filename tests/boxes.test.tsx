/**
 * Surprise boxes (ws-boxes): opener UI (open flow, skip, reduced motion, mute, keyboard, a11y announcement, no double open),
 * live adapter (strict mapping, request-id reuse, fail-closed) and the demo store (fixed rewards, stock, codes, idempotent open,
 * automatic grant from approved reports, no chain). jsdom has no canvas: the stage is skipped and the flow must still work.
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BoxesApi, MyBox, OpenResult } from '../src/api/boxes'
import { boxInputError, openReqKey } from '../src/api/boxes'
import { createLiveBoxes } from '../src/api/live/boxes'
import { ForbiddenError, RejectedError, UnavailableError, UncertainError } from '../src/api/contracts'
import { BoxOpener } from '../src/features/boxes/BoxOpener'
import { revealLine } from '../src/features/boxes/reveal'

let reduce = true
beforeAll(() => {
  ;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true
  ;(globalThis as any).IntersectionObserver ??= class { observe() {} unobserve() {} disconnect() {} takeRecords() { return [] } }
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  window.matchMedia = ((q: string) => ({ matches: /reduce/.test(q) && reduce, media: q, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent() { return false } })) as any
  HTMLCanvasElement.prototype.getContext = (() => null) as any
})
let root: Root | null = null
const tick = (ms = 30) => act(() => new Promise((r) => setTimeout(r, ms)))
async function mount(node: React.ReactNode) {
  act(() => root?.unmount())
  document.body.innerHTML = ''
  const host = document.createElement('div'); document.body.append(host)
  root = createRoot(host)
  await act(async () => { root!.render(node) })
  await tick()
}
afterEach(() => { act(() => root?.unmount()); root = null; localStorage.clear() })
const btn = (t: string) => [...document.querySelectorAll('button')].find((b) => (b.textContent ?? '').includes(t) || (b.getAttribute('aria-label') ?? '').includes(t))
const CID = '00000000-0000-4000-8000-0000000000c1', PID = '00000000-0000-4000-8000-0000000000b1', GID = '00000000-0000-4000-8000-0000000000e1', RUN = '00000000-0000-4000-8000-0000000000d1'
const box: MyBox = { grantId: GID, design: 'treasure', title: 'אוצר דרגת זהב', teaser: 'מחכה לך', state: 'sealed', grantedAt: new Date().toISOString(), openedAt: null, content: null, prizeState: null }
const result: OpenResult = { grantId: GID, design: 'treasure', title: 'אוצר דרגת זהב', replayed: false, prizeState: 'PENDING',
  content: [{ kind: 'points', amount: 50 }, { kind: 'badge', name: 'אלוף', icon: '🏆' }, { kind: 'code', label: 'שובר גלידה', code: 'ICE-123' }, { kind: 'prize', name: 'כדור' }] }
const look = { primary: [22, 184, 157] as [number, number, number], secondary: [120, 220, 200] as [number, number, number], accent: [255, 209, 102] as [number, number, number], initial: 'ק', logo: null }
const fakeApi = (open: BoxesApi['open']): BoxesApi => ({ mode: 'demo', open } as unknown as BoxesApi)

describe('BoxOpener', () => {
  beforeEach(() => { reduce = true })
  it('reduced motion: one open call, the server content is revealed at once and announced', async () => {
    const open = vi.fn(async () => result)
    const onOpened = vi.fn()
    await mount(<BoxOpener api={fakeApi(open)} campaignId={CID} profileId={PID} box={box} look={look} onClose={() => {}} onOpened={onOpened} />)
    expect(document.querySelector('[role="dialog"][aria-modal="true"]')).toBeTruthy()
    expect(document.activeElement?.textContent).toContain('לפתוח את הקופסה')
    await act(async () => { btn('לפתוח את הקופסה')!.click(); btn('לפתוח')?.click() })
    await tick(60)
    expect(open).toHaveBeenCalledTimes(1)
    expect(onOpened).toHaveBeenCalledWith(result)
    const cards = document.querySelectorAll('.bx-rc')
    expect(cards.length).toBe(4)
    expect(document.body.textContent).toContain('ICE-123')
    expect(document.querySelector('[aria-live="polite"]')!.textContent).toContain('50 נקודות')
    expect(document.querySelector('[aria-live="polite"]')!.textContent).toContain('תג חדש: אלוף')
    expect(btn('דלג')).toBeUndefined()
  })
  it('normal motion + skip: everything appears right after the answer, without the card-by-card wait', async () => {
    reduce = false
    let resolve!: (r: OpenResult) => void
    const open = vi.fn(() => new Promise<OpenResult>((r) => { resolve = r }))
    await mount(<BoxOpener api={fakeApi(open)} campaignId={CID} profileId={PID} box={box} look={look} onClose={() => {}} onOpened={() => {}} />)
    await act(async () => { btn('לפתוח את הקופסה')!.click() })
    expect(btn('נפתחת')).toBeTruthy()
    expect(btn('דלג')).toBeTruthy()
    await act(async () => { btn('דלג')!.click() })
    await act(async () => { resolve(result) })
    await tick(80)
    expect(document.querySelectorAll('.bx-rc').length).toBe(4)
    expect(btn('יופי, תודה')).toBeTruthy()
  })
  it('an unknown outcome is shown honestly with a retry (same action), never as success', async () => {
    const open = vi.fn().mockRejectedValueOnce(new UncertainError()).mockResolvedValueOnce(result)
    await mount(<BoxOpener api={fakeApi(open)} campaignId={CID} profileId={PID} box={box} look={look} onClose={() => {}} onOpened={() => {}} />)
    await act(async () => { btn('לפתוח את הקופסה')!.click() })
    await tick(40)
    expect(document.querySelector('[role="alert"]')!.textContent).toContain('לנסות שוב בלי חשש')
    expect(document.querySelectorAll('.bx-rc').length).toBe(0)
    await act(async () => { btn('לנסות שוב')!.click() })
    await tick(60)
    expect(open).toHaveBeenCalledTimes(2)
    expect(document.querySelectorAll('.bx-rc').length).toBe(4)
  })
  it('sound starts off (motion reference default), turning it on and off is remembered with aria-pressed; Escape closes', async () => {
    const onClose = vi.fn()
    await mount(<BoxOpener api={fakeApi(vi.fn())} campaignId={CID} profileId={PID} box={box} look={look} onClose={onClose} onOpened={() => {}} />)
    const on = btn('הפעלת צלילים')!
    expect(on.getAttribute('aria-pressed')).toBe('true')
    expect(on.textContent).toContain('צלילים')
    await act(async () => { on.click() })
    expect(localStorage.getItem('gm:boxes:mute')).toBe('0')
    const m = btn('השתקת צלילים')!
    expect(m.getAttribute('aria-pressed')).toBe('false')
    await act(async () => { m.click() })
    expect(localStorage.getItem('gm:boxes:mute')).toBe('1')
    expect(btn('הפעלת צלילים')!.getAttribute('aria-pressed')).toBe('true')
    await act(async () => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })) })
    expect(onClose).toHaveBeenCalled()
  })
  it('an already opened box shows its content without calling the server', async () => {
    const open = vi.fn()
    await mount(<BoxOpener api={fakeApi(open)} campaignId={CID} profileId={PID} box={{ ...box, state: 'opened', content: result.content }} look={look} onClose={() => {}} onOpened={() => {}} />)
    expect(open).not.toHaveBeenCalled()
    expect(document.querySelectorAll('.bx-rc').length).toBe(4)
    expect(revealLine(result.content)).toContain('פרס: כדור')
  })
})

describe('live boxes adapter', () => {
  const cred = { runId: RUN, profileId: PID, deviceToken: 'f'.repeat(64) }
  const mk = (transport: (b: any) => Promise<{ status: number; data: any }>, owner: (...a: any[]) => Promise<any> = async () => ({})) => createLiveBoxes({ owner, transport, findProfile: () => cred, local: localStorage })
  it('participant-boxes: sealed boxes never carry content; unknown fields are dropped', async () => {
    const api = mk(async () => ({ status: 200, data: { boxes: [{ grant_id: GID, design: 'gold', title: 't', teaser: '', state: 'SEALED', granted_at: new Date().toISOString(), content: [{ kind: 'code', label: 'x', code: 'LEAK' }] }], next: [], missions: [], streak: { current: 2, best: 4 }, own_points: 10, extra: 1 } }))
    const r = await api.mine(CID, PID)
    expect(r.boxes[0].content).toBeNull()
    expect(JSON.stringify(r)).not.toContain('LEAK')
    expect(r.streak).toEqual({ current: 2, best: 4 })
  })
  it('open: the same request id is reused after an unknown outcome and dropped after the answer', async () => {
    const seen: string[] = []
    let fail = true
    const api = mk(async (b) => { seen.push(b.request_id); if (fail) { fail = false; throw new Error('network') } return { status: 200, data: { grant_id: GID, design: 'gift', title: 't', state: 'OPENED', content: [{ kind: 'points', amount: 5 }], replayed: true, prize_state: null } } })
    await expect(api.open(CID, PID, GID)).rejects.toBeInstanceOf(UncertainError)
    const r = await api.open(CID, PID, GID)
    expect(seen[0]).toBe(seen[1])
    expect(r.content).toEqual([{ kind: 'points', amount: 5 }])
    expect(localStorage.getItem(openReqKey(CID, PID, GID))).toBeNull()
  })
  it('a malformed open answer is uncertain; MODULE_LOCKED is "not connected"', async () => {
    await expect(mk(async () => ({ status: 200, data: { grant_id: RUN, state: 'OPENED', content: [], replayed: false } })).open(CID, PID, GID)).rejects.toBeInstanceOf(UncertainError)
    await expect(mk(async () => ({ status: 409, data: { code: 'MODULE_LOCKED' } })).mine(CID, PID)).rejects.toBeInstanceOf(UnavailableError)
    await expect(mk(async () => ({}), async () => { throw new RejectedError('MODULE_LOCKED') }).list(CID)).rejects.toBeInstanceOf(UnavailableError)
  })
  it('owner save validates before the network and sends only the allowed shape', async () => {
    const owner = vi.fn(async (_k: string, _c: string, _a: string, body: any) => ({ box: { id: GID, version: 1, design: body.box.design, title: body.box.title, teaser: '', rewards: body.box.rewards, trigger: body.box.trigger, active: true, granted_count: 0, opened_count: 0, codes_left: 0, codes_total: 0, prize_reserved: 0, prize_stock: null, max_grants: null } }))
    const api = mk(async () => ({ status: 200, data: {} }), owner)
    const good = { design: 'hanukkah' as const, title: ' חנוכה ', teaser: '', rewards: [{ kind: 'unlock_mission' as const, missionId: RUN }], trigger: { kind: 'streak' as const, value: 3 }, prizeStock: null, maxGrants: null, active: true }
    const b = await api.save(CID, good)
    expect(owner.mock.calls[0][2]).toBe('admin-box-save')
    expect(owner.mock.calls[0][3].box).toMatchObject({ title: 'חנוכה', rewards: [{ kind: 'unlock_mission', mission_id: RUN }], trigger: { kind: 'streak', value: 3 } })
    expect(b.rewards[0]).toEqual({ kind: 'unlock_mission', missionId: RUN })
    await expect(api.save(CID, { ...good, title: '<b>' })).rejects.toBeInstanceOf(RejectedError)
    await expect(api.save(CID, { ...good, trigger: { kind: 'streak', value: 1 } })).rejects.toBeInstanceOf(RejectedError)
    expect(owner).toHaveBeenCalledTimes(1)
  })
  it('input rules match the server (Hebrew messages)', () => {
    const base = { design: 'gift' as const, title: 'x', teaser: '', rewards: [{ kind: 'points' as const, amount: 10 }], trigger: { kind: 'manual' as const }, prizeStock: null, maxGrants: null, active: true }
    expect(boxInputError(base)).toBeNull()
    expect(boxInputError({ ...base, rewards: [] })).toMatch(/לפחות פרס/)
    expect(boxInputError({ ...base, rewards: [{ kind: 'points', amount: 5001 }] })).toMatch(/5,000/)
    expect(boxInputError({ ...base, prizeStock: 3 })).toMatch(/פרס פיזי/)
    expect(boxInputError({ ...base, trigger: { kind: 'level', value: 8 } })).toMatch(/בין 1 ל-7/)
  })
})

describe('demo boxes store', () => {
  it('fixed rewards, stock, codes each once, idempotent open, automatic grant from approved reports only', async () => {
    const { demoAdapter } = await import('../src/api/demoAdapter')
    const { demoBoxes } = await import('../src/api/demoBoxes')
    const c = await demoAdapter.campaigns.get('demo')
    expect(c).toBeTruthy()
    const list = await demoBoxes.list('demo')
    expect(list.demo).toBe(true)
    expect(list.boxes.length).toBe(3) // the example campaign's sample boxes
    const p1 = (await demoAdapter.profiles.register('demo', { id: crypto.randomUUID(), name: 'נועה', color: 'sky', restoreCode: 'x' } as any)) as any
    const p2 = (await demoAdapter.profiles.register('demo', { id: crypto.randomUUID(), name: 'אורי', color: 'sun', restoreCode: 'y' } as any)) as any
    // no approved report yet: nothing granted (the welcome box needs 1 approved report)
    expect((await demoBoxes.mine('demo', p1.id)).boxes.length).toBe(0)
    await demoAdapter.reports.submit({ id: crypto.randomUUID(), campaignId: 'demo', taskId: 'd1', profileId: p1.id, profileName: 'נועה', createdAt: Date.now(), points: 10 } as any)
    const m1 = await demoBoxes.mine('demo', p1.id)
    expect(m1.boxes.map((b) => b.title)).toContain('קופסת ברוכים הבאים')
    expect(m1.boxes.every((b) => b.content === null)).toBe(true)
    const again = await demoBoxes.mine('demo', p1.id)
    expect(again.boxes.filter((b) => b.title === 'קופסת ברוכים הבאים').length).toBe(1)
    const g = m1.boxes.find((b) => b.title === 'קופסת ברוכים הבאים')!
    const o1 = await demoBoxes.open('demo', p1.id, g.grantId)
    const o2 = await demoBoxes.open('demo', p1.id, g.grantId)
    expect(o1.replayed).toBe(false); expect(o2.replayed).toBe(true); expect(o2.content).toEqual(o1.content)
    expect(o1.content.find((r) => r.kind === 'greeting')).toEqual({ kind: 'greeting', text: 'איזו התחלה, נועה! ממשיכים ככה.' })
    // box points never feed another box: 20 box points do not reach the 50-point level box
    expect((await demoBoxes.mine('demo', p1.id)).boxes.some((b) => b.title === 'אוצר דרגת ארד')).toBe(false)
    // prize stock 1 + codes pool of 1
    const prize = await demoBoxes.save('demo', { design: 'parcel', title: 'פרס', teaser: '', rewards: [{ kind: 'prize', name: 'כדור' }, { kind: 'code', label: 'שובר' }], trigger: { kind: 'manual' }, prizeStock: 1, maxGrants: null, active: true })
    await expect(demoBoxes.grant('demo', prize.id, p1.id)).rejects.toBeInstanceOf(RejectedError) // no codes yet
    expect((await demoBoxes.addCodes('demo', prize.id, ['A1', 'A1', 'B2'])).added).toBe(2)
    await demoBoxes.grant('demo', prize.id, p1.id)
    await expect(demoBoxes.grant('demo', prize.id, p2.id)).rejects.toBeInstanceOf(RejectedError) // stock 1 reserved
    const pending = await demoBoxes.grants('demo', 'pending')
    expect(pending.grants.length).toBe(1)
    expect(JSON.stringify(pending)).not.toContain('A1')
    expect((await demoBoxes.redeem('demo', pending.grants[0].grantId, 'CANCELLED')).changed).toBe(true)
    await demoBoxes.grant('demo', prize.id, p2.id) // stock back
    const mine2 = await demoBoxes.mine('demo', p2.id)
    const o = await demoBoxes.open('demo', p2.id, mine2.boxes.find((b) => b.title === 'פרס')!.grantId)
    expect(o.content.find((r) => r.kind === 'code')).toEqual({ kind: 'code', label: 'שובר', code: 'B2' })
    await expect(demoBoxes.open('demo', p1.id, mine2.boxes[0].grantId)).rejects.toBeInstanceOf(ForbiddenError) // someone else's box
    expect((await demoBoxes.history('demo')).some((e) => e.action === 'box.prize_cancelled')).toBe(true)
  }, 40_000)
})
