/**
 * The gift box (ws-giftbox): the owner's gift images as layers, on his timing. The idle loop is seamless (pure in t mod 5 s),
 * the opening follows his timeline (tap 0, unwrap 0.70, lid pop 1.10, lid away by 2.30), flashes stay capped, the types are
 * recolours of his three gifts (box and ribbon separately, never the heart), and every design has its five layers.
 */
import { describe, expect, it } from 'vitest'
import { existsSync } from 'node:fs'
import { BOX_DESIGNS } from '../src/api/boxes'
import { GIFT_PERIOD, GIFT_MOTION, GiftStage, IRIS_IN, RARE_MS, giftIdle } from '../src/features/boxes/gift'
import { GIFT } from '../src/features/boxes/giftManifest'
import { GIFT_DESIGNS, GIFT_LABEL, giftLook, giftKey, rgbToHsv } from '../src/features/boxes/variants'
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
    s.summary([{ kind: 'prize', name: 'חולצה' }]); expect(s.rareAt).toBe(0)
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
})
