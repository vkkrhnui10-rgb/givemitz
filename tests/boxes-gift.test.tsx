/**
 * The gift box (ws-giftbox): the owner's gift images as layers, on his timing. The idle loop is seamless (pure in t mod 5 s),
 * the flow follows his approved timeline (drop in, taps 0/0.23/0.46, light circle 0.60, reward screen 1.10), flashes stay capped, the types are
 * recolours of his three gifts (box and ribbon separately, never the heart), and every design has its five layers.
 */
import { describe, expect, it } from 'vitest'
import { existsSync } from 'node:fs'
import { BOX_DESIGNS } from '../src/api/boxes'
import { GIFT_PERIOD, GIFT_MOTION, GiftStage, IRIS_IN, RARE_MS, giftIdle, setGiftLayers } from '../src/features/boxes/gift'
import { GIFT } from '../src/features/boxes/giftManifest'
import { GIFT_DESIGNS, GIFT_LABEL, giftLook, giftKey, giftVariant, rgbToHsv } from '../src/features/boxes/variants'
import { typeBurst } from '../src/features/boxes/typeFx'
import { tintPart } from '../src/features/boxes/tint'

function fakeCanvas(w = 360, h = 640) {
  const state: Record<string | symbol, unknown> = { globalAlpha: 1, globalCompositeOperation: 'source-over' }
  const ctx = new Proxy(state, { get: (t, k) => (k in t ? t[k] : k === 'createLinearGradient' || k === 'createRadialGradient' ? () => ({ addColorStop() {} }) : () => {}), set: (t, k, v) => { t[k] = v; return true } }) as unknown as CanvasRenderingContext2D
  return { getContext: () => ctx, getBoundingClientRect: () => ({ width: w, height: h }), width: 0, height: 0 } as unknown as HTMLCanvasElement
}

describe('gift box (ws-giftbox)', () => {
  it('three designs, each with five layers at both sizes and a seam, a heart, a knot and a ground line', () => {
    expect(Object.keys(GIFT).sort()).toEqual(['copper', 'silver', 'yellow'])
    for (const [n, g] of Object.entries(GIFT)) {
      for (const k of ['body', 'lid', 'band', 'bow', 'heart']) {
        expect(g.layers[k as 'body'].length).toBe(4)
        for (const z of [640, 1024]) for (const ext of ['webp', 'png']) expect(existsSync(`src/assets/boxes/gift/${n}/${k}-${z}.${ext}`), `${n}/${k}-${z}.${ext}`).toBe(true)
      }
      expect(g.seam.length).toBeGreaterThan(10)
      expect(g.ground).toBeGreaterThan(g.heart[1]); expect(g.heart[1]).toBeGreaterThan(g.knot[1])
    }
  })
  it('the idle loop is seamless: the pose at 0 and at the period are the same, and it moves in between', () => {
    const a = giftIdle(0), b = giftIdle(GIFT_PERIOD), c = giftIdle(2.0)
    for (const k of Object.keys(a) as (keyof typeof a)[]) expect(Math.abs(a[k] - b[k])).toBeLessThan(1e-9)
    expect(c.lift).toBeGreaterThan(a.lift + 0.05) // the little jump
    expect(Math.max(...[0.7, 0.9, 1.1].map((t) => Math.abs(giftIdle(t).rot)))).toBeGreaterThan(0.03) // the wiggle
    expect(Math.min(...[1.6, 1.7].map((t) => giftIdle(t).sq))).toBeLessThan(-0.05) // the squash before it
    expect(giftIdle(3.45).seam).toBeGreaterThan(0.6) // light under the lid
  })
  it("the opener's timing: taps at 0/0.23/0.46, the light circle at 0.60, the reward screen at 1.10, the first reward at 1.45", () => {
    const at = { tap3: 2 * GIFT_MOTION.autoStep, windup: 2 * GIFT_MOTION.autoStep + GIFT_MOTION.minStep }
    expect(at.tap3).toBe(460); expect(at.windup).toBe(600)
    expect(at.windup + GIFT_MOTION.windup).toBe(1100); expect(at.windup + GIFT_MOTION.windup + GIFT_MOTION.burst).toBe(1450)
    expect(IRIS_IN * 1000).toBeLessThan(GIFT_MOTION.windup) // the light covers the screen before the screen changes
  })
  it('the flow: it drops in and lands, the tap brings it closer, the light circle covers the screen, the reward screen replaces it; flashes stay capped', () => {
    const s = new GiftStage(fakeCanvas(), { full: true, design: 'gift' })
    s.setSlot({ x: 0, y: 80, w: 360, h: 480 })
    let t = 1000; const run = (sec: number) => { for (let i = 0; i < Math.round(sec * 60); i++) { t += 1000 / 60; s.frame(t, 1) } }
    s.frame(t, 0); s.enter(); run(0.1)
    expect(s.gpose.lift).toBeGreaterThan(0.5) // still falling in from above
    run(0.8)
    expect(s.gpose.lift).toBeLessThan(0.2); expect(s.mode).toBe('idle')
    s.tap(1); run(0.23); s.tap(2); run(0.23); s.tap(3); run(0.14)
    expect(s.mode).toBe('charge'); expect(s.zoom).toBeGreaterThan(1.08); expect(s.iris).toBe(0)
    s.windup(); run(0.2)
    expect(s.mode).toBe('iris'); expect(s.iris).toBeGreaterThan(0.3); expect(s.iris).toBeLessThan(1)
    run(0.3); expect(s.iris).toBe(1)
    s.burst(4)
    expect(s.mode).toBe('reward'); expect(s.shown).toBe(0)
    let maxFlash = 0
    for (let i = 0; i < 30; i++) { run(1 / 60); maxFlash = Math.max(maxFlash, s.flash) }
    expect(maxFlash).toBeLessThanOrEqual(0.5)
    run(0.3); expect(s.shown).toBe(1)
    s.reveal({ kind: 'points', amount: 10 }); run(0.3); expect(s.cards.length).toBe(1)
    s.settle(); expect(s.mode).toBe('reward'); expect(s.shown).toBe(1)
    s.reset(); expect(s.mode).toBe('idle'); expect(s.iris).toBe(0); expect(s.zoom).toBe(1)
  })
  it('a rare reward (a prize, a code) gets its own entrance: its card waits while the light gathers, then lands with a gold frame', () => {
    const s = new GiftStage(fakeCanvas(), { full: true, design: 'gold' })
    s.setSlot({ x: 0, y: 80, w: 360, h: 480 })
    let t = 1000; const run = (sec: number) => { for (let i = 0; i < Math.round(sec * 60); i++) { t += 1000 / 60; s.frame(t, 1) } }
    s.frame(t, 0); s.windup(); run(0.5); s.burst(5); run(0.5)
    s.reveal({ kind: 'points', amount: 10 }); expect(s.rareAt).toBe(0)
    run(1); s.reveal({ kind: 'prize', name: 'חולצה' })
    const c = s.cards[s.cards.length - 1]
    expect(c.rare).toBe(true); expect(s.rareAt).toBeGreaterThan(0); expect(c.at - s.rareAt).toBe(RARE_MS)
    run(RARE_MS / 1000 - 0.1); expect(c.s).toBeLessThan(0.3) // still waiting
    run(0.6); expect(c.s).toBeGreaterThan(0.5); expect(s.flash).toBeLessThanOrEqual(0.5)
    s.summary([{ kind: 'prize', name: 'חולצה' }]); run(0.5); expect(s.rareAt).toBe(0) // fades out with its card
  })
  it('rare means a prize or a code, never points (however many); the wording never speaks of luck (raffles and odds are allowed since R70)', async () => {
    const { isRare } = await import('../src/features/boxes/stage')
    const { revealLine } = await import('../src/features/boxes/reveal')
    expect(isRare({ kind: 'prize' })).toBe(true); expect(isRare({ kind: 'code' })).toBe(true)
    for (const r of [{ kind: 'points', amount: 1000 }, { kind: 'badge' }, { kind: 'greeting' }, { kind: 'unlock_mission' }]) expect(isRare(r)).toBe(false)
    const line = revealLine([{ kind: 'prize', name: 'חולצה' }, { kind: 'code', label: 'שובר', code: 'AB12' }], { rare: true })
    expect(line).toBe('פרס נדיר: חולצה. פרס נדיר: שובר: קוד AB12')
    expect(revealLine([{ kind: 'prize', name: 'חולצה' }])).toBe('פרס: חולצה')
    const { readFileSync } = await import('node:fs')
    for (const f of ['src/features/boxes/gift.ts', 'src/features/boxes/hero.ts', 'src/features/boxes/BoxOpener.tsx', 'src/features/boxes/reveal.ts']) expect(readFileSync(f, 'utf8')).not.toMatch(/מזל/)
  })
  it('a normal card after a rare one: the entrance fades out with the rare card; a skip during the hold drops the waiting card and the entrance', () => {
    const s = new GiftStage(fakeCanvas(), { full: true, design: 'silver' })
    s.setSlot({ x: 0, y: 80, w: 360, h: 480 })
    let t = 1000; const run = (sec: number) => { for (let i = 0; i < Math.round(sec * 60); i++) { t += 1000 / 60; s.frame(t, 1) } }
    s.frame(t, 0); s.windup(); run(0.5); s.burst(3); run(0.5)
    s.reveal({ kind: 'code', label: 'שובר', code: 'AB12' }); run(1.4)
    s.reveal({ kind: 'points', amount: 300 }); expect(s.rareAt).toBeGreaterThan(0) // still fading with the leaving card
    expect(s.cards[s.cards.length - 1].rare).toBeFalsy()
    run(0.5); expect(s.rareAt).toBe(0)
    // skip while the light gathers: the waiting card never lands, nothing of the entrance stays
    s.reveal({ kind: 'prize', name: 'חולצה' }); run(0.3)
    s.settle(); s.summary([{ kind: 'prize', name: 'חולצה' }], true); run(1)
    expect(s.rareAt).toBe(0); expect(s.cards.length).toBe(0); expect(s.flash).toBeLessThanOrEqual(0.5)
  })
  it('reduced motion: a rare card has no hold and no spiral; it fades in where it stays, with its frame and tag', () => {
    const mm = window.matchMedia
    window.matchMedia = ((q: string) => ({ matches: /reduce/.test(q), media: q, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia
    try {
      const s = new GiftStage(fakeCanvas(), { full: true, design: 'gold' })
      s.setSlot({ x: 0, y: 80, w: 360, h: 480 })
      let t = 1000; const run = (sec: number) => { for (let i = 0; i < Math.round(sec * 60); i++) { t += 1000 / 60; s.frame(t, 1) } }
      s.frame(t, 0); s.settle(); run(0.2)
      s.reveal({ kind: 'prize', name: 'חולצה' })
      const c = s.cards[s.cards.length - 1]
      expect(c.rare).toBe(true); expect(c.calm).toBe(true); expect(s.rareAt).toBe(0); expect(c.at).toBeLessThanOrEqual(t)
      expect(c.s).toBe(1); run(0.3); expect(c.s).toBe(1); expect(c.y).toBe(1)
    } finally { window.matchMedia = mm }
  })
  it("the owner's three types: gold, silver and copper, each exactly his image; old type values still open as one of them", () => {
    expect(GIFT_DESIGNS.map((d) => GIFT_LABEL[d])).toEqual(['זהב', 'כסף', 'נחושת'])
    expect(GIFT_DESIGNS.map((d) => giftLook(d).base)).toEqual(['yellow', 'silver', 'copper'])
    for (const d of GIFT_DESIGNS) expect(giftKey(giftLook(d))).toMatch(/:orig$/)
    for (const d of BOX_DESIGNS) expect(['yellow', 'silver', 'copper']).toContain(giftLook(d, { primary: [22, 184, 157], accent: [255, 209, 102] }).base)
    // the recolour tool still works for a later type: a yellow box pixel to pink; a red ribbon pixel and the turquoise heart untouched
    const px = new Uint8ClampedArray([238, 163, 6, 255, 222, 28, 72, 255, 40, 230, 220, 255])
    tintPart(px, { from: 44, win: 40, to: [334, 0.6, 0.72, 1.02] })
    expect(Math.abs(((rgbToHsv([px[0], px[1], px[2]])[0] - 334 + 540) % 360) - 180)).toBeLessThan(20)
    expect([...px.slice(4)]).toEqual([222, 28, 72, 255, 40, 230, 220, 255])
  })
  it("each type keeps its own touch apart from the motion: room, light metal, burst particle and signature sound", () => {
    const v = GIFT_DESIGNS.map((d) => giftVariant(d))
    expect(v.map((x) => x.sig)).toEqual(['sig-coins', 'sig-ice', 'sig-bells'])
    expect(v.map((x) => x.extra)).toEqual(['coin', 'ice', 'heart'])
    expect(new Set(v.map((x) => x.room[0])).size).toBe(3)
    expect(new Set(v.map((x) => String(x.metal))).size).toBe(3)
    for (const x of v) expect(typeBurst(x, 1).reduce((n, e) => n + e.n, 0)).toBeGreaterThan(0)
    // the stage reads the type's variant (no colour of its own for the type)
    const s = new GiftStage(fakeCanvas(), { full: true, design: 'treasure' })
    expect(s.vt).toBe(giftVariant('treasure'))
  })
  it('at rest the layers give back his image: the ribbon on the lid is drawn over the lid, the heart over both; the reward screen draws no box', () => {
    const drawn: string[] = []
    const mark = (k: string) => ({ k, width: 10, height: 10 })
    for (const size of [640, 1024] as const) setGiftLayers('silver', size, { body: mark('body'), lid: mark('lid'), band: mark('band'), bow: mark('bow'), heart: mark('heart') } as never)
    const state: Record<string | symbol, unknown> = { globalAlpha: 1, globalCompositeOperation: 'source-over' }
    const ctx = new Proxy(state, { get: (t, k) => (k in t ? t[k] : k === 'drawImage' ? (im: { k?: string }) => { if (im?.k) drawn.push(im.k) } : k === 'createLinearGradient' || k === 'createRadialGradient' ? () => ({ addColorStop() {} }) : () => {}), set: (t, k, v) => { t[k] = v; return true } }) as unknown as CanvasRenderingContext2D
    const cv = { getContext: () => ctx, getBoundingClientRect: () => ({ width: 360, height: 640 }), width: 0, height: 0 } as unknown as HTMLCanvasElement
    const s = new GiftStage(cv, { full: true, design: 'gift' })
    s.frame(1000, 0)
    expect(drawn).toEqual(['body', 'band', 'lid', 'band', 'heart', 'bow'])
    s.settle(); drawn.length = 0; s.frame(1100, 0)
    expect(drawn).toEqual([]) // the reward screen replaced the box screen
  })
})
