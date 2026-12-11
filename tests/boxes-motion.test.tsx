/**
 * Box opening polish (ws-glue): phase flow (knocks per tap, one reward at a time, best last, skip, summary), tier derived for
 * display from the server content, haptics (respects reduced motion and the remembered setting), and the Canvas stage run
 * headless through every phase on a recording 2D context (pool cap, flash cap and rate, settle/reset, low-end path).
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BoxesApi, MyBox, OpenResult, RevealItem } from '../src/api/boxes'
import { BoxOpener } from '../src/features/boxes/BoxOpener'
import { orderForReveal } from '../src/features/boxes/reveal'
import { Stage, TIERS, tierOf } from '../src/features/boxes/stage'
import { buzz, setHaptics } from '../src/features/boxes/haptics'
import { EMBLEMS } from '../src/features/boxes/emblem'
import { Backdrop } from '../src/features/boxes/backdrop'

let reduce = false
const vibrate = vi.fn(() => true)
beforeAll(() => {
  ;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true
  ;(globalThis as any).IntersectionObserver ??= class { observe() {} unobserve() {} disconnect() {} takeRecords() { return [] } }
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  window.matchMedia = ((q: string) => ({ matches: /reduce/.test(q) && reduce, media: q, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent() { return false } })) as any
  HTMLCanvasElement.prototype.getContext = (() => null) as any
  ;(navigator as any).vibrate = vibrate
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
afterEach(() => { act(() => root?.unmount()); root = null; localStorage.clear(); vibrate.mockClear() })
const btn = (t: string) => [...document.querySelectorAll('button')].find((b) => (b.textContent ?? '').includes(t) || (b.getAttribute('aria-label') ?? '').includes(t))
const GID = '00000000-0000-4000-8000-0000000000e1'
const box: MyBox = { grantId: GID, design: 'gift', title: 'מתנה', teaser: '', state: 'sealed', grantedAt: new Date().toISOString(), openedAt: null, content: null, prizeState: null }
const content: RevealItem[] = [{ kind: 'prize', name: 'כדור' }, { kind: 'greeting', text: 'כל הכבוד!' }, { kind: 'points', amount: 40 }]
const result: OpenResult = { grantId: GID, design: 'gift', title: 'מתנה', replayed: false, prizeState: 'PENDING', content }
const look = { primary: [22, 184, 157] as [number, number, number], secondary: [120, 220, 200] as [number, number, number], accent: [255, 209, 102] as [number, number, number], initial: 'ק', logo: null }
const fakeApi = (open: BoxesApi['open']): BoxesApi => ({ mode: 'demo', open } as unknown as BoxesApi)

describe('tier and reveal order (display only, from server content)', () => {
  it('best reward last, stable for equal weights; tier grows with what is inside', () => {
    expect(orderForReveal(content).map((r) => r.kind)).toEqual(['greeting', 'points', 'prize'])
    expect(tierOf([{ kind: 'text' }])).toBe(1)
    expect(tierOf([{ kind: 'points', amount: 50 }, { kind: 'badge' }])).toBe(3)
    expect(tierOf([{ kind: 'prize' }, { kind: 'points', amount: 200 }])).toBe(5)
    expect(Object.keys(TIERS)).toHaveLength(5)
  })
})

describe('opening phases', () => {
  beforeEach(() => { reduce = false })
  it('each tap is a knock (one server call); rewards come one at a time with a counter; summary at the end', async () => {
    const open = vi.fn(async () => result)
    const onOpened = vi.fn()
    await mount(<BoxOpener api={fakeApi(open)} campaignId="c" profileId="p" box={box} look={look} onClose={() => {}} onOpened={onOpened} />)
    await act(async () => { btn('לפתוח את הקופסה')!.click() })
    await act(async () => { btn('נפתחת')!.click(); btn('נפתחת')!.click(); btn('נפתחת')!.click() })
    expect(open).toHaveBeenCalledTimes(1)
    expect(vibrate).toHaveBeenCalled() // knocks buzz (motion allowed, setting on)
    await tick(1300)
    expect(onOpened).toHaveBeenCalledWith(result)
    expect(document.querySelectorAll('.bx-rc').length).toBe(1)
    expect(document.querySelector('.bx-rc')!.className).toContain('bx-rc--greet') // smallest first
    expect(document.body.textContent).toContain('נשארו')
    expect(document.querySelector('.bx-tier')!.textContent).toContain(TIERS[tierOf(content)].name)
    await act(async () => { btn('הבא')!.click() })
    await tick(320)
    expect(document.querySelector('.bx-rc')!.className).toContain('bx-rc--points')
    await act(async () => { btn('הבא')!.click() }) // first tap on points completes the count
    await act(async () => { btn('הבא')!.click() })
    await tick(900)
    expect(document.querySelector('.bx-rc')!.className).toContain('bx-rc--prize') // the prize is saved for last
    await act(async () => { btn('לכל מה שבקופסה')!.click() })
    await tick(60)
    expect(document.querySelectorAll('.bx-rc').length).toBe(3)
    expect(btn('יופי, תודה')).toBeTruthy()
    expect(document.querySelector('[aria-live="polite"]')!.textContent).toContain('פרס: כדור')
  })
  it('skip during the reveal goes straight to the summary', async () => {
    await mount(<BoxOpener api={fakeApi(vi.fn(async () => result))} campaignId="c" profileId="p" box={box} look={look} onClose={() => {}} onOpened={() => {}} />)
    await act(async () => { btn('לפתוח את הקופסה')!.click() })
    await act(async () => { btn('נפתחת')!.click(); btn('נפתחת')!.click() })
    await tick(1700)
    expect(document.querySelectorAll('.bx-rc').length).toBe(1)
    await act(async () => { btn('דלג')!.click() })
    await tick(80)
    expect(document.querySelectorAll('.bx-rc').length).toBe(3)
  })
  it('vibration toggle is remembered; reduced motion never vibrates and hides the toggle', async () => {
    await mount(<BoxOpener api={fakeApi(vi.fn())} campaignId="c" profileId="p" box={box} look={look} onClose={() => {}} onOpened={() => {}} />)
    await act(async () => { btn('כיבוי רטט')!.click() })
    expect(localStorage.getItem('gm:boxes:haptics')).toBe('0')
    expect(btn('הפעלת רטט')!.getAttribute('aria-pressed')).toBe('true')
    vibrate.mockClear()
    expect(buzz(10)).toBe(false)
    setHaptics(true)
    reduce = true
    expect(buzz(10)).toBe(false)
    expect(vibrate).not.toHaveBeenCalled()
    await mount(<BoxOpener api={fakeApi(vi.fn())} campaignId="c" profileId="p" box={box} look={look} onClose={() => {}} onOpened={() => {}} />)
    expect(btn('רטט')).toBeUndefined()
  })
})

/** A 2D context that records what matters (alpha of the flash, composite ops) and ignores the rest. */
function fakeCanvas(w = 360, h = 330) {
  const rec = { maxAlphaLighter: 0, draws: 0 }
  const grad = () => ({ addColorStop() {} })
  const state: any = { globalAlpha: 1, globalCompositeOperation: 'source-over' }
  const ctx = new Proxy(state, {
    get(t, k) {
      if (k in t) return t[k]
      if (k === 'createLinearGradient' || k === 'createRadialGradient') return grad
      if (k === 'drawImage' || k === 'fill' || k === 'fillRect') return () => { rec.draws++; if (t.globalCompositeOperation === 'lighter') rec.maxAlphaLighter = Math.max(rec.maxAlphaLighter, t.globalAlpha) }
      return () => {}
    },
    set(t, k, v) { t[k] = v; return true },
  })
  const canvas = { getContext: () => ctx, getBoundingClientRect: () => ({ width: w, height: h }), width: 0, height: 0 } as unknown as HTMLCanvasElement
  return { canvas, rec }
}

describe('Canvas stage (headless)', () => {
  it('runs every phase for every design within the particle budget and the flash limits', () => {
    for (const d of ['gift', 'treasure', 'gold', 'parcel', 'trophy', 'hanukkah', 'festive', 'brand'] as const) {
      const { canvas } = fakeCanvas()
      const s = new Stage(canvas, d, look)
      let t = 1000
      const run = (n: number) => { for (let i = 0; i < n; i++) { t += 16.7; s.frame(t, 1) } }
      s.enter(); run(30)
      for (let L = 1; L <= 3; L++) { s.tap(L); run(8) }
      s.upgrade(5); run(10)
      // flashes: never more than 3 inside one second, never above 0.7
      expect(s.flash).toBeLessThanOrEqual(0.7)
      s.windup(); run(15)
      s.burst(5); run(2)
      expect(s.flash).toBeLessThanOrEqual(0.7)
      expect(s.pool.filter((p) => p.on).length).toBeLessThanOrEqual(180)
      expect(s.pool.length).toBe(180)
      run(120)
      s.pop(true); run(10)
      expect(s.k).toBeGreaterThan(0.6) // the lid opened on its spring
      s.settle()
      expect(s.pool.some((p) => p.on)).toBe(false)
      s.reset(); run(5)
      expect(s.st.mode).toBe('idle')
    }
  })
  it('compact shelf stage keeps a small pool and caps the pixel ratio at 1.5; low-end halves particles', () => {
    ;(window as any).devicePixelRatio = 3
    const { canvas } = fakeCanvas(120, 120)
    const s = new Stage(canvas, 'festive', look, { compact: true })
    expect(s.dpr).toBe(1.5)
    expect(s.pool.length).toBe(48)
    const big = new Stage(fakeCanvas().canvas, 'gift', look)
    expect(big.dpr).toBe(2)
    big.quality = 'low'; big.frame(1000, 1); big.burst(3)
    const lowCount = big.pool.filter((p) => p.on).length
    const hi = new Stage(fakeCanvas().canvas, 'gift', look); hi.quality = 'high'; hi.frame(1000, 1); hi.burst(3)
    expect(lowCount).toBeLessThan(hi.pool.filter((p) => p.on).length)
    expect(big.shakeAmp).toBe(0) // no camera shake on low-end
    ;(window as any).devicePixelRatio = 1
  })
  it('rewards rise as cards, the summary shows one medallion per item; full-screen stage follows its slot (ws-boxes2)', () => {
    const { canvas } = fakeCanvas(360, 640)
    const s = new Stage(canvas, 'treasure', look, { full: true })
    s.setSlot({ x: 10, y: 120, w: 340, h: 400 })
    let t = 1000
    const run = (n: number) => { for (let i = 0; i < n; i++) { t += 16.7; s.frame(t, 1) } }
    run(40)
    const idleScale = s.scale
    expect(idleScale).toBeGreaterThan(340 * 0.3) // the box fills most of the slot width
    s.burst(4); run(30)
    s.reveal({ kind: 'points', amount: 50 }); run(20)
    expect(s.cards.length).toBe(1)
    s.completeCard()
    s.reveal({ kind: 'prize', name: 'כדור' }); run(40)
    expect(s.cards.length).toBe(1) // the first card floated away
    expect(s.scale).toBeLessThan(idleScale) // the box makes room for the card
    s.summary([{ kind: 'points', amount: 50 }, { kind: 'prize', name: 'כדור' }]); run(40)
    expect(s.sum.length).toBe(2)
    expect(s.cards.length).toBe(0)
    expect(s.flash).toBeLessThanOrEqual(0.6)
    s.reset(); expect(s.sum.length).toBe(0)
  })
})

describe('character and backdrop (ws-boxes3)', () => {
  it('every design has a character emblem; its mood follows the phases; a still frame does not blink', () => {
    for (const d of ['gift', 'treasure', 'gold', 'parcel', 'trophy', 'hanukkah', 'festive', 'brand'] as const) {
      expect(typeof EMBLEMS[d]).toBe('function')
      const { canvas } = fakeCanvas(360, 640)
      const s = new Stage(canvas, d, look, { full: true })
      expect(s.spec.em.part).toBeLessThan(s.spec.parts)
      for (const m of [{ blink: 0.5, joy: 0, squint: 0, look: 0.4, t: 1 }, { blink: 0, joy: 1, squint: 0, look: 0, t: 2 }, { blink: 0, joy: 0, squint: 1, look: 0, t: 3 }]) EMBLEMS[d](canvas.getContext('2d')!, m)
      let t = 1000
      const run = (n: number) => { for (let i = 0; i < n; i++) { t += 16.7; s.frame(t, 1) } }
      run(10); expect(s.mood.joy).toBe(0)
      s.tap(1); run(1); expect(s.mood.squint).toBe(1)
      s.windup(); run(5); expect(s.mood.squint).toBe(1)
      s.burst(3); run(20); expect(s.mood.joy).toBe(1)
      s.frame(t + 50, 0); expect(s.mood.blink).toBe(0); expect(s.mood.look).toBe(0)
    }
  })
  it('the backdrop drifts only with dt (static under reduced motion) and is skipped on shelf thumbnails', () => {
    const b = new Backdrop(), g = fakeCanvas().canvas.getContext('2d')!
    b.draw(g, 360, 640, 0, ['#222', '#000'], [40, 30, 80], [255, 220, 140], 180, 300, 100, 0.5, 1, false)
    expect(b.clock).toBe(0)
    b.draw(g, 360, 640, 60, ['#222', '#000'], [40, 30, 80], [255, 220, 140], 180, 300, 100, 0.5, 1, true)
    expect(b.clock).toBe(1)
    const full = fakeCanvas(), thumb = fakeCanvas(120, 120)
    new Stage(full.canvas, 'gift', look).frame(1000, 1); new Stage(thumb.canvas, 'gift', look, { compact: true }).frame(1000, 1)
    expect(full.rec.draws).toBeGreaterThan(thumb.rec.draws)
  })
})

describe('sound (ws-boxes2)', () => {
  it('is off until turned on; when on, everything goes through one master gain and a limiter', async () => {
    const made: string[] = []
    const param = () => ({ value: 0, setValueAtTime() {}, exponentialRampToValueAtTime() {}, linearRampToValueAtTime() {}, cancelScheduledValues() {} })
    const node = (k: string) => { made.push(k); return { connect: (n: unknown) => n, start() {}, stop() {}, gain: param(), frequency: param(), Q: param(), threshold: param(), knee: param(), ratio: param(), attack: param(), release: param(), type: '', buffer: null } }
    class FakeCtx { currentTime = 0; sampleRate = 8000; state = 'running'; destination = {}; createGain() { return node('gain') } createOscillator() { return node('osc') } createBiquadFilter() { return node('filter') } createDynamicsCompressor() { return node('limiter') } createBufferSource() { return node('buffer') } createBuffer(_c: number, n: number) { const d = new Float32Array(n); return { getChannelData: () => d } } resume() { return Promise.resolve() } }
    vi.stubGlobal('AudioContext', FakeCtx)
    const { sfx, isMuted, setMuted, resetAudio } = await import('../src/features/boxes/sound')
    resetAudio(); localStorage.clear()
    expect(isMuted()).toBe(true)
    sfx.burst(5); expect(made.length).toBe(0)
    setMuted(false); sfx.knock(0); sfx.burst(5); sfx.reveal(2, 5, 3); sfx.fanfare(5)
    expect(made.filter((k) => k === 'limiter').length).toBe(1)
    expect(made.filter((k) => k === 'osc').length).toBeGreaterThan(10)
    vi.unstubAllGlobals()
  })
})

describe('real renderer smoke (@napi-rs/canvas, dev tool)', () => {
  let napi = true
  try { require.resolve('@napi-rs/canvas') } catch { napi = false }
  it.skipIf(!napi)('renders every design through every phase with non-empty frames and no exception', async () => {
    const { execFileSync } = await import('node:child_process')
    const out = execFileSync(process.execPath, ['scripts/boxes-render.mjs', 'smoke'], { encoding: 'utf8', timeout: 170_000 })
    for (const d of ['gift', 'treasure', 'gold', 'parcel', 'trophy', 'hanukkah', 'festive', 'brand']) expect(out).toMatch(new RegExp(`${d}: ok, [1-9]\\d* lit`))
  }, 180_000)
})
