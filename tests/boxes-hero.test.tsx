/**
 * The hero box (ws-herobox): the owner's chest image as layers. The idle loop is seamless (a pure function of t mod the
 * period), a tap continues from the pose on screen (no jump), the lock gem pops and the lid opens on its spring, flashes stay
 * capped; the opener keeps skip, reduced motion, mute, the live announcement and the server's reward text in the page;
 * the demo entry opens a labelled sample without touching the demo store.
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BoxesApi, MyBox, OpenResult, RevealItem } from '../src/api/boxes'
import { BoxOpener } from '../src/features/boxes/BoxOpener'
import { HERO_PERIOD, HeroStage, heroIdle, setHeroLayers } from '../src/features/boxes/hero'
import { BOX_RENDERER, rendererFor } from '../src/features/boxes/renderer'
import { HERO } from '../src/features/boxes/heroManifest'
import { DemoBoxEntry, DEMO_BOX_LABEL } from '../src/features/boxes/demoEntry'
import { DEMO_SAMPLE_BOX, demoSampleOpen } from '../src/api/demoBoxes'

let reduce = false
beforeAll(() => {
  ;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true
  ;(globalThis as any).IntersectionObserver ??= class { observe() {} unobserve() {} disconnect() {} takeRecords() { return [] } }
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  window.matchMedia = ((q: string) => ({ matches: /reduce/.test(q) && reduce, media: q, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent() { return false } })) as any
  HTMLCanvasElement.prototype.getContext = (() => null) as any
  ;(navigator as any).vibrate = () => true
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
afterEach(() => { act(() => root?.unmount()); root = null; localStorage.clear(); reduce = false })
const btn = (t: string) => [...document.querySelectorAll('button')].find((b) => (b.textContent ?? '').includes(t) || (b.getAttribute('aria-label') ?? '').includes(t))
const GID = '00000000-0000-4000-8000-0000000000f1'
const box: MyBox = { grantId: GID, design: 'treasure', title: 'אוצר', teaser: '', state: 'sealed', grantedAt: new Date().toISOString(), openedAt: null, content: null, prizeState: null }
const content: RevealItem[] = [{ kind: 'points', amount: 60 }, { kind: 'prize', name: 'כדור כדורסל חתום' }, { kind: 'greeting', text: 'כל הכבוד, נועה!' }]
const result: OpenResult = { grantId: GID, design: 'treasure', title: 'אוצר', replayed: false, prizeState: 'PENDING', content }
const look = { primary: [124, 77, 255] as [number, number, number], secondary: [200, 180, 255] as [number, number, number], accent: [255, 209, 102] as [number, number, number], initial: 'ג', logo: null }
const fakeApi = (open: BoxesApi['open']): BoxesApi => ({ mode: 'demo', open } as unknown as BoxesApi)

/** A 2D context that records the brightest additive draw and accepts every call. */
function fakeCanvas(w = 360, h = 640) {
  const rec = { maxAlphaLighter: 0, draws: 0, images: 0 }
  const grad = () => ({ addColorStop() {} })
  const state: any = { globalAlpha: 1, globalCompositeOperation: 'source-over' }
  const ctx = new Proxy(state, {
    get(t, k) {
      if (k in t) return t[k]
      if (k === 'createLinearGradient' || k === 'createRadialGradient') return grad
      if (k === 'drawImage' || k === 'fill' || k === 'fillRect') return (im?: unknown) => { rec.draws++; if (k === 'drawImage' && (im as any)?.layer) rec.images++; if (t.globalCompositeOperation === 'lighter') rec.maxAlphaLighter = Math.max(rec.maxAlphaLighter, t.globalAlpha) }
      return () => {}
    },
    set(t, k, v) { t[k] = v; return true },
  })
  const canvas = { getContext: () => ctx, getBoundingClientRect: () => ({ width: w, height: h }), width: 0, height: 0 } as unknown as HTMLCanvasElement
  return { canvas, rec }
}

describe('hero idle loop (seamless)', () => {
  it('the pose at t = 0 equals the pose at t = period, and nothing jumps across the loop boundary', () => {
    const a = heroIdle(0), b = heroIdle(HERO_PERIOD), c = heroIdle(HERO_PERIOD * 3)
    for (const k of Object.keys(a) as (keyof typeof a)[]) { expect(b[k]).toBeCloseTo(a[k], 9); expect(c[k]).toBeCloseTo(a[k], 9) }
    // frame-to-frame changes at 60 fps stay small everywhere in the loop, the wrap included
    const keys = Object.keys(a) as (keyof typeof a)[]
    let worst = 0
    for (let i = 0; i <= HERO_PERIOD * 60; i++) {
      const p = heroIdle(i / 60), q = heroIdle((i + 1) / 60)
      for (const k of keys) if (k !== 'peek') worst = Math.max(worst, Math.abs(q[k] - p[k]))
      expect(Math.abs(q.peek - p.peek)).toBeLessThan(0.2) // the lid drops back fast (one small step of 0.024 box heights at most)
    }
    expect(worst).toBeLessThan(0.05)
    const end = heroIdle(HERO_PERIOD - 1 / 60), start = heroIdle(0)
    for (const k of keys) expect(Math.abs(end[k] - start[k])).toBeLessThan(0.02)
  })
  it('it floats, shakes, peeks, pulses and hops inside one period', () => {
    const at = (t: number) => heroIdle(t)
    expect(Math.max(...[0.5, 1.5].map((t) => at(t).lift))).toBeGreaterThan(0.03)
    expect(Math.max(...Array.from({ length: 50 }, (_, i) => Math.abs(at(0.9 + i * 0.017).rot)))).toBeGreaterThan(0.02) // shake
    expect(at(2.6).peek).toBeGreaterThan(0.8) // the lid lifts a little
    expect(at(2.6).rays).toBeGreaterThan(0.3) // light escapes from the seam
    expect(at(0.75).crystal).toBeGreaterThan(at(0).crystal + 0.5) // the crystal pulses
    expect(at(4.44).lift).toBeGreaterThan(at(0.75).lift + 0.05) // the hop
    expect(Math.min(...Array.from({ length: 30 }, (_, i) => at(4.66 + i * 0.01).sq))).toBeLessThan(-0.03) // squash on landing
  })
})

describe('hero stage (headless)', () => {
  beforeEach(() => {
    const L = (n: string) => ({ layer: n, width: 10, height: 10 })
    setHeroLayers(640, { body: L('body'), lid: L('lid'), gem: L('gem'), bow: L('bow') } as any)
  })
  it('the gift box is the default renderer for every box type (ws-giftbox); the chest manifest keeps the logo body and the seam', () => {
    expect(BOX_RENDERER).toBe('gift')
    for (const d of ['gift', 'treasure', 'gold', 'parcel', 'trophy', 'hanukkah', 'festive', 'brand'] as const) expect(rendererFor(d)).toBe('gift')
    expect(HERO.seam.length).toBeGreaterThan(10)
    expect(HERO.layers.body[1]).toBeLessThan(HERO.seam[1][1]) // the body layer reaches above the seam (the painted interior)
  })
  it('a tap starts from the pose on screen (no reset jump), then the lock pops and the lid opens on its spring', () => {
    const { canvas, rec } = fakeCanvas()
    const s = new HeroStage(canvas, { full: true }); s.setSlot({ x: 10, y: 120, w: 340, h: 400 })
    let t = 1000
    const run = (n: number) => { for (let i = 0; i < n; i++) { t += 16.7; s.frame(t, 1) } }
    run(78) // ~1.3 s: in the middle of the idle shake
    const before = { ...s.pose }
    expect(Math.abs(before.rot)).toBeGreaterThan(0.001)
    s.tap(1); t += 16.7; s.frame(t, 1)
    const after = s.pose
    expect(Math.abs(after.lift - before.lift)).toBeLessThan(0.01)
    expect(Math.abs(after.rot - before.rot)).toBeLessThan(0.03)
    expect(Math.abs(after.x - before.x)).toBeLessThan(0.01)
    expect(rec.images).toBeGreaterThan(0) // the chest layers are drawn
    s.tap(2); run(10); s.tap(3); run(10)
    expect(s.pose.seam).toBeGreaterThan(before.seam) // the light in the seams grows
    s.windup(); run(15)
    s.burst(4)
    let maxLid = 0
    run(2)
    expect(s.gem.on).toBe(false) // the lock released
    const y0 = s.gem.y, track: number[] = []
    for (let i = 0; i < 90; i++) { run(1); track.push(s.gem.y); maxLid = Math.max(maxLid, s.pose.lid) }
    expect(maxLid).toBeGreaterThan(1) // the lid overshoots on its spring
    expect(Math.min(...track)).toBeLessThan(y0) // it pops up…
    expect(track[track.length - 1]).toBeGreaterThan(Math.min(...track)) // …and falls under gravity
    expect(s.pose.lid).toBeGreaterThan(0.6)
    expect(s.flash).toBeLessThanOrEqual(0.5)
    expect(rec.maxAlphaLighter).toBeLessThanOrEqual(1)
    s.reveal({ kind: 'prize', name: 'כדור' }); run(20)
    expect(s.cards.length).toBe(1)
    s.summary(content); run(30); expect(s.sum.length).toBe(3)
    s.settle(); expect(s.pool.some((p) => p.on)).toBe(false); expect(s.pose.lid).toBeGreaterThan(0.9)
    s.reset(); run(3); expect(s.st.mode).toBe('idle'); expect(s.gem.on).toBe(true)
  })
  it('flashes: never above 0.5 and never more than 3 in a second; a still frame (dt 0) does not move the loop', () => {
    const { canvas } = fakeCanvas()
    const s = new HeroStage(canvas, { full: true })
    let t = 1000; const run = (n: number) => { for (let i = 0; i < n; i++) { t += 16.7; s.frame(t, 1) } }
    run(2)
    s.tap(1); s.tap(2); s.tap(3); s.upgrade(5); s.burst(5)
    expect(s.flash).toBeLessThanOrEqual(0.5)
    expect((s as any).flashes.length).toBeLessThanOrEqual(3)
    const c = s.clock; s.frame(t + 500, 0); expect(s.clock).toBe(c)
  })
  it('compact shelf stage: small pool, pixel ratio capped', () => {
    ;(window as any).devicePixelRatio = 3
    const s = new HeroStage(fakeCanvas(120, 120).canvas, { compact: true })
    expect(s.dpr).toBe(1.5); expect(s.pool.length).toBeLessThanOrEqual(24)
    s.frame(1000, 1)
    ;(window as any).devicePixelRatio = 1
  })
})

describe('hero opener', () => {
  it('shows the caption, opens with one tap, announces each reward and shows the server text in the page; skip ends at the summary', async () => {
    const open = vi.fn(async () => result)
    await mount(<BoxOpener api={fakeApi(open)} campaignId="c" profileId="p" box={box} look={look} onClose={() => {}} onOpened={() => {}} />)
    expect(document.querySelector('.bx-op--hero')).toBeTruthy()
    expect(document.body.textContent).toContain('לחצו לפתיחת ההפתעה')
    await act(async () => { btn('לפתוח את הקופסה')!.click() }) // one tap: the charge builds by itself
    expect(open).toHaveBeenCalledTimes(1)
    expect(document.body.textContent).not.toContain('כל הקשה מקרבת') // no pressure to keep tapping
    // the charge, wind-up and burst take about 2 s; wait for the first card (other test files run in parallel)
    for (let w = 0; w < 60 && !document.querySelector('.bx-rc'); w++) await tick(100)
    expect(document.querySelectorAll('.bx-rc').length).toBe(1)
    expect(document.querySelector('[aria-live="polite"]')!.textContent).toContain('קיבלת')
    await act(async () => { btn('דלג')!.click() })
    await tick(80)
    expect(document.querySelectorAll('.bx-rc').length).toBe(3)
    expect(document.body.textContent).toContain('כדור כדורסל חתום') // dynamic: the server's prize name, in the page
    expect(document.body.textContent).toContain('כל הכבוד, נועה!')
    expect(document.querySelector('[aria-live="polite"]')!.textContent).toContain('פרס נדיר: כדור כדורסל חתום')
  })
  it('reduced motion: no charge, the summary appears at once', async () => {
    reduce = true
    await mount(<BoxOpener api={fakeApi(vi.fn(async () => result))} campaignId="c" profileId="p" box={box} look={look} onClose={() => {}} onOpened={() => {}} />)
    expect(document.querySelector('.bx-op.is-calm')).toBeTruthy()
    await act(async () => { btn('לפתוח את הקופסה')!.click() })
    await tick(60)
    expect(document.querySelectorAll('.bx-rc').length).toBe(3)
    expect(btn('יופי, תודה')).toBeTruthy()
  })
  it('the mute toggle is remembered', async () => {
    await mount(<BoxOpener api={fakeApi(vi.fn())} campaignId="c" profileId="p" box={box} look={look} onClose={() => {}} onOpened={() => {}} />)
    const on = btn('הפעלת צלילים')!
    expect(on.getAttribute('aria-pressed')).toBe('true') // sound starts off
    await act(async () => { on.click() })
    expect(localStorage.getItem('gm:boxes:mute')).toBe('0')
    await mount(<BoxOpener api={fakeApi(vi.fn())} campaignId="c" profileId="p" box={box} look={look} onClose={() => {}} onOpened={() => {}} />)
    expect(btn('השתקת צלילים')!.getAttribute('aria-pressed')).toBe('false')
  })
})

describe('demo entry (demo build)', () => {
  it('the sample is read-only and labelled; the button opens the real opener with it', async () => {
    const r = demoSampleOpen('נועה')
    expect(r.content.map((x) => x.kind)).toEqual(DEMO_SAMPLE_BOX.rewards.map((x) => x.kind))
    expect(JSON.stringify(r.content)).toContain('נועה')
    expect(DEMO_SAMPLE_BOX.title).toContain('לדוגמה')
    const keys = Object.keys(localStorage).length
    await mount(<DemoBoxEntry>{(open) => <button type="button" onClick={open}>{DEMO_BOX_LABEL}</button>}</DemoBoxEntry>)
    await act(async () => { btn('פתחו תיבת הפתעה לדוגמה')!.click() })
    for (let i = 0; i < 40 && !btn('לפתוח את הקופסה'); i++) await tick(50)
    expect(document.body.textContent).toContain('תיבת הפתעה לדוגמה')
    await act(async () => { btn('לפתוח את הקופסה')!.click() })
    await tick(60)
    await act(async () => { btn('דלג')?.click() })
    for (let i = 0; i < 40 && !btn('יופי, תודה'); i++) await tick(50)
    expect(document.body.textContent).toContain('חולצת הקמפיין')
    expect(Object.keys(localStorage).filter((k) => k.startsWith('gm:boxes:demo')).length).toBe(0)
    expect(Object.keys(localStorage).length).toBeLessThanOrEqual(keys + 1)
  }, 15000)
  it('while the sample waits, arrows switch between the 3 gift types (and wrap around); the switcher hides once it opens', async () => {
    await mount(<DemoBoxEntry>{(open) => <button type="button" onClick={open}>{DEMO_BOX_LABEL}</button>}</DemoBoxEntry>)
    await act(async () => { btn('פתחו תיבת הפתעה לדוגמה')!.click() })
    for (let i = 0; i < 40 && !btn('סוג התיבה הבא'); i++) await tick(50)
    const name = () => document.querySelector('.bx-op__choose-name')?.textContent ?? ''
    expect(name()).toContain('זהב'); expect(name()).toContain('1/3')
    const room0 = (document.querySelector('.bx-op') as HTMLElement).style.getPropertyValue('--box-room')
    await tick(120); btn('סוג התיבה הבא')!.focus()
    await act(async () => { btn('סוג התיבה הבא')!.click() }); await tick(80)
    expect(name()).toContain('כסף'); expect(name()).toContain('2/3')
    // the opener stays mounted: focus stays on the arrow (a keyboard user can keep pressing it) and the room follows the type
    expect(document.activeElement).toBe(btn('סוג התיבה הבא'))
    const room1 = (document.querySelector('.bx-op') as HTMLElement).style.getPropertyValue('--box-room')
    expect(room1).not.toBe(''); expect(room1).not.toBe(room0)
    await act(async () => { btn('סוג התיבה הקודם')!.click() }); await tick()
    await act(async () => { btn('סוג התיבה הקודם')!.click() }); await tick()
    expect(name()).toContain('3/3')
    expect(document.querySelector('.bx-op--hero')).toBeTruthy()
    await act(async () => { btn('לפתוח את הקופסה')!.click() }); await tick(60)
    expect(document.querySelector('.bx-op__choose')).toBeNull()
  }, 15000)
})

describe('one palette (ws-boxsound)', () => {
  it('every brand colour the canvas draws with is the value of its token in tokens.css', async () => {
    const { readFileSync } = await import('node:fs')
    const { TOKENS } = await import('../src/features/boxes/palette')
    const css = readFileSync('src/styles/tokens.css', 'utf8')
    for (const [name, rgb] of Object.entries(TOKENS)) {
      const m = new RegExp(`${name}:\\s*#([0-9a-fA-F]{6})`).exec(css)
      expect(m, name).toBeTruthy()
      const hex = m![1], v = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16))
      expect(v, name).toEqual([...rgb])
    }
  })
  it('the opener page uses tokens: no raw colour in the opener rules except the documented room fallbacks', async () => {
    const { readFileSync } = await import('node:fs')
    const css = readFileSync('src/features/boxes/boxes.css', 'utf8')
    const opener = css.slice(css.indexOf('/* ---------- opener overlay'), css.indexOf('/* ---------- participant area'))
    const raw = opener.split('\n').filter((l) => /#[0-9a-f]{3,6}\b/i.test(l) && !/^\.bx-op--(treasure|gold|parcel|trophy|hanukkah|festive|gift|brand)/.test(l) && !/var\(--box-|\/\*/.test(l))
    expect(raw).toEqual([])
  })
})
