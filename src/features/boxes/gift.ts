/**
 * The gift box (ws-giftbox): the owner's gift-box images, split into layers (scripts/boxes-gift-prep.py: body, lid, ribbon
 * band, bow, heart) and animated with Canvas 2D transforms, on the owner's timing. Nothing of the box is redrawn; the light,
 * rays, particles, the inside of the open box and the rewards are drawn on top. It shares the hero stage's machinery
 * (particles, rings, flash caps, reward cards, summary) and replaces the box, its motion and its light.
 *
 * Idle (GIFT_PERIOD = 5 s, `giftIdle(t)` is a pure function of t mod the period, so the loop has no seam): it floats, wiggles
 * side to side, squashes, stretches into a little jump, lands with a squash and settles; the bow follows with its own bounce;
 * a soft turquoise light escapes under the lid; the heart pulses.
 * Opening (the owner's 3 s timing when the opener calls tap at 0, windup at 0.70 and burst at 1.10):
 *   tap 0–0.20 squash and bounce · charge 0.20–0.70 fast wiggle, bow bounce, light builds inside (it keeps charging while the
 *   server answers) · windup 0.70–1.10 the ribbon unwraps (the bands draw back into the knot, the bow springs up and away) and
 *   the box compresses · burst 1.10–1.50 the lid pops up in a burst of gold and turquoise light, stars, rays and confetti ·
 *   1.50–2.30 the lid moves away, the light rises over the open box · then the particles settle around the reward space.
 * Flashes: tinted, ≤ 0.5, ≤ 3 a second (the hero stage's rule).
 */
import type { BoxDesign, RevealItem } from '../../api/boxes'
import { css, dark, lite, mix, type RGB } from './geo'
import { glow, rays, twinkle, type Img } from './fx'
import { GIFT, type GiftName } from './giftManifest'
import { HeroStage, T, R, Sc, mul, ap, hash, shadow, type M } from './hero'
import { BOX_MOTION, TIERS, type Tier } from './stage'
import { PAL } from './palette'
import { giftLook, giftVariant, type GiftLook } from './variants'
import { prepareGiftTint, tintedGift } from './tint'
// the render script (scripts/boxes-render.mjs) bundles this module; it needs these too
export { GIFT } from './giftManifest'
export { giftLook, giftVariant, heroVariant } from './variants'
export { prepareGiftTint } from './tint'

// ---------- layers (set by giftAssets.ts in the browser, by the render script in node) ----------
export type GiftSize = 640 | 1024
export interface GiftLayers { body: Img; lid: Img; band: Img; bow: Img; heart: Img }
const sets: Partial<Record<string, GiftLayers>> = {}
let loader: ((name: GiftName, size: GiftSize) => Promise<void>) | null = null
export function setGiftLayers(name: GiftName, size: GiftSize, l: GiftLayers) { sets[`${name}@${size}`] = l }
export function setGiftLoader(fn: typeof loader) { loader = fn }
export const giftLayers = (name: GiftName, size: GiftSize) => sets[`${name}@${size}`] ?? null
export function giftReady(name: GiftName, size: GiftSize = 640): Promise<void> {
  if (sets[`${name}@${size}`] || !loader) return Promise.resolve()
  return loader(name, size).catch(() => undefined)
}

// ---------- timing ----------
export const GIFT_PERIOD = 5
/** The opener's timing for the gift: taps at 0 / 0.23 / 0.46 s, unwrap at 0.70 s, the lid pops at 1.10 s, the reward at 2.30 s. */
export const GIFT_MOTION = { autoStep: 230, minStep: 240, windup: 400, burst: 1200, finalPause: 380 } as const
const TAU = Math.PI * 2
const cl = (x: number) => Math.max(0, Math.min(1, x))
const ss = (x: number) => { x = cl(x); return x * x * (3 - 2 * x) }
const win = (u: number, a: number, b: number) => (u <= a || u >= b ? 0 : Math.sin((Math.PI * (u - a)) / (b - a)) ** 2)
/** A decaying bounce after time a: amplitude 1 at a, `n` half-swings over `d` seconds. */
const ring = (u: number, a: number, d: number, n: number) => (u < a || u > a + d ? 0 : Math.sin((Math.PI * n * (u - a)) / d) * (1 - (u - a) / d) ** 2)
const backOut = (x: number, k = 1.9) => { x = cl(x) - 1; return 1 + (k + 1) * x * x * x + k * x * x }

export interface GiftPose {
  /** box: lift / x in box heights, rot radians, sq > 0 stretches */
  lift: number; x: number; rot: number; sq: number
  /** bow: its own squash (> 0 taller) and tilt (secondary motion) */
  bowSq: number; bowRot: number
  /** light under the lid 0..1+, the lid's small lift 0..1, the heart's pulse 0..1 */
  seam: number; peek: number; heart: number
}
const KEYS = ['lift', 'x', 'rot', 'sq', 'bowSq', 'bowRot', 'seam', 'peek', 'heart'] as const

/** The idle pose at time t (seconds), periodic with GIFT_PERIOD. */
export function giftIdle(t: number): GiftPose {
  const P = GIFT_PERIOD, u = ((t % P) + P) % P
  let lift = 0.022 + 0.012 * Math.sin((TAU * u) / 2.5)
  let sq = 0.006 * Math.sin((TAU * u) / 2.5 + 1.1)
  let bowSq = 0.01 * Math.sin((TAU * u) / 2.5 + 0.4), bowRot = 0
  // wiggle side to side (0.5–1.4 s)
  const wg = win(u, 0.5, 1.4), wp = (u - 0.5) / 0.9
  const rot = 0.075 * wg * Math.sin(TAU * 3 * wp)
  const x = 0.012 * wg * Math.sin(TAU * 3 * wp + 0.6)
  bowRot += 0.06 * wg * Math.sin(TAU * 3 * wp - 0.9) // the bow lags the box
  // squash (1.5–1.78), stretch and jump (1.78–2.26), land with a squash (2.26–2.4), settle (2.4–3.0)
  let hop = 0
  if (u > 1.5 && u < 1.78) { const v = (u - 1.5) / 0.28; sq -= 0.085 * ss(v); bowSq -= 0.05 * ss(v) }
  else if (u >= 1.78 && u < 2.26) {
    const v = (u - 1.78) / 0.48
    hop = 0.15 * 4 * v * (1 - v)
    sq += -0.085 * (1 - ss(v * 4)) + 0.075 * ss(v * 4) * (1 - v) ** 1.5
    bowSq += -0.05 * (1 - ss(v * 3)) - 0.06 * Math.sin(Math.PI * v) // the bow trails the jump
  }
  sq -= 0.09 * ring(u, 2.26, 0.74, 3)
  bowSq += 0.11 * ring(u, 2.3, 0.85, 4)
  bowRot += 0.04 * ring(u, 2.32, 0.8, 3)
  lift += hop
  // light escapes under the lid (3.0–3.9 s), the lid lifts a hair
  const pe = win(u, 3.0, 3.9)
  const seam = 0.1 + 0.95 * pe
  const peek = 0.8 * win(u, 3.1, 3.7)
  // the heart pulses (a soft beat at 0.2 s, a stronger one at 4.1 s)
  const heart = 0.35 * win(u, 0.05, 0.55) + win(u, 3.95, 4.55)
  return { lift, x, rot, sq, bowSq, bowRot, seam, peek, heart }
}

type Mode = 'idle' | 'charge' | 'unwrap' | 'open' | 'done'
const lerpPose = (a: GiftPose, b: GiftPose, k: number): GiftPose => Object.fromEntries(KEYS.map((q) => [q, a[q] + (b[q] - a[q]) * k])) as unknown as GiftPose

export class GiftStage extends HeroStage {
  readonly gl: GiftLook
  readonly G: (typeof GIFT)[GiftName]
  gpose: GiftPose = giftIdle(0)
  mode: Mode = 'idle'
  /** stage seconds when the current phase started, and the pose it started from */
  at = 0
  from: GiftPose = giftIdle(0)
  /** ribbon unwrap 0..1, bow away 0..1, lid pop 0..1+ / away 0..1, open light 0..1 */
  rib = 0; bowAway = 0; lidUp = 0; lidAway = 0; openK = 0
  private chargeLevel = 0
  private cx = 0.5
  private gcam: M = [1, 0, 0, 1, 0, 0]
  private gS = 0
  private gA = { x: 0, y: 0, s: 0, rv: 0, sv: 0 }
  private gmouth: [number, number] = [0, 0]
  private lastFx = 0
  constructor(canvas: HTMLCanvasElement, opts: { compact?: boolean; full?: boolean; design?: BoxDesign; look?: { primary: RGB; accent: RGB } } = {}) {
    super(canvas, { ...opts, noLayers: true, variant: giftVariant(opts.design ?? 'gift', opts.look) })
    this.motePeriod = GIFT_PERIOD
    this.gl = giftLook(opts.design ?? 'gift', opts.look)
    this.G = GIFT[this.gl.base]
    const b = this.G.layers.body
    this.cx = b[0] + b[2] / 2
    this.ready = giftReady(this.gl.base, 640).then(() => { const src = giftLayers(this.gl.base, 640); if (src) return prepareGiftTint(this.gl, 640, src).then(() => undefined) })
  }
  /** the gift's lights (variants.ts, per type): the heart's turquoise and the type's metal (gold, silver, copper) */
  private get turq(): RGB { return this.T1 }
  private get gold(): RGB { return this.vt.metal ?? PAL.giftGold }

  // ---------- phase API (the opener's calls) ----------
  private begin(m: Mode) { this.from = { ...this.gpose }; this.mode = m; this.at = this.clock }
  override tap(level: number) {
    const L = Math.max(1, Math.min(3, level))
    if (this.mode === 'idle') { this.begin('charge'); this.chargeLevel = 0 }
    this.chargeLevel = L
    this.st.mode = 'charge'; this.st.charge = L / 3; this.hint = false
    this.wobv += (L % 2 ? 1 : -1) * 0.01
    const [x, y] = this.heartPt()
    this.emit(x, y, 2 + L * 2, 'glint', { speed: 2.4 + L, spread: 2.6, color: css(lite(this.turq, 0.35)) })
    this.flashFx(0.04 + 0.02 * L)
  }
  override upgrade(tier: Tier) {
    this.tier = tier; this.tierRgb = TIERS[tier].rgb
    const [x, y] = this.gmouth
    this.flashFx(0.3); this.emit(x, y, 16, 'star', { color: css(this.tierRgb), speed: 5 })
  }
  override windup() { if (this.mode === 'idle') this.begin('charge'); this.begin('unwrap'); this.st.mode = 'windup'; this.rumble = false }
  override burst(tier: Tier = this.tier) {
    if (this.mode !== 'unwrap') { this.begin('unwrap'); this.rib = 1; this.bowAway = 1 }
    this.tier = tier
    if (tier >= 4 && !this.tierRgb) this.tierRgb = TIERS[tier].rgb
    this.begin('open'); this.st.mode = 'open'; this.st.charge = 1; this.rumble = false
    this.lastFx = 0
  }
  override settle() {
    super.settle()
    this.mode = 'done'; this.rib = 1; this.bowAway = 1; this.lidUp = 1; this.lidAway = 1; this.openK = 1
    this.gpose = { ...giftIdle(0), lift: 0.02, rot: 0, x: 0, sq: 0, seam: 0, peek: 0 }
  }
  override reset() {
    super.reset()
    this.mode = 'idle'; this.rib = 0; this.bowAway = 0; this.lidUp = 0; this.lidAway = 0; this.openK = 0
    this.gpose = giftIdle(this.clock)
  }

  private flashFx(v: number) { (this as unknown as { flashTo(v: number): void }).flashTo(v) }
  private ringFx(x: number, y: number, rgb: RGB, v = 1, w = 1) { (this as unknown as { addRing(x: number, y: number, rgb: RGB, v: number, w: number): void }).addRing(x, y, rgb, v, w) }
  private heartPt(): [number, number] { const S = this.gS || 300; return ap(this.boxM(), this.G.heart[0] * S, this.G.heart[1] * S) }

  /** The phase pose at stage time t (pure in the phase clock). */
  private phasePose(t: number): GiftPose {
    const e = t - this.at, f = this.from
    const id = giftIdle(t)
    if (this.mode === 'charge') {
      // 0–0.20 squash and bounce, then a fast wiggle with the light building inside (it keeps going while the server answers)
      const k = ss(e / 0.12)
      const tapSq = e < 0.1 ? -0.13 * Math.sin((Math.PI * e) / 0.1) : e < 0.34 ? 0.08 * Math.sin((Math.PI * (e - 0.1)) / 0.24) * (1 - (e - 0.1) / 0.24) : 0
      const hop = e > 0.08 && e < 0.3 ? 0.05 * Math.sin((Math.PI * (e - 0.08)) / 0.22) : 0
      const w = ss((e - 0.16) / 0.12), L = this.chargeLevel
      const om = TAU * (6.5 + 0.8 * L)
      const tgt: GiftPose = {
        lift: 0.012 + hop, x: 0.014 * w * Math.sin(om * e * 1.3), rot: (0.06 + 0.012 * L) * w * Math.sin(om * e), sq: tapSq - 0.02 * w,
        bowSq: -0.6 * tapSq + 0.07 * w * Math.abs(Math.sin(om * e + 0.8)), bowRot: 0.05 * w * Math.sin(om * e - 1),
        seam: 0.3 + 0.9 * ss((e - 0.2) / 0.5), peek: 0.25 * w * (0.5 + 0.5 * Math.sin(om * 1.7 * e)), heart: 0.5 + 0.5 * ss((e - 0.15) / 0.4),
      }
      return lerpPose(f, tgt, k)
    }
    if (this.mode === 'unwrap') {
      // 0–0.40: the ribbon unwraps, the box gathers itself (compresses) for the pop
      const k = ss(e / 0.1), c = ss((e - 0.18) / 0.2)
      const om = TAU * 8
      const tgt: GiftPose = {
        lift: 0.006, x: 0.008 * (1 - c) * Math.sin(om * e), rot: 0.035 * (1 - c) * Math.sin(om * e), sq: -0.1 * c,
        bowSq: 0.25 * ss(e / 0.14), bowRot: 0.12 * ss((e - 0.12) / 0.2), seam: 1.1 + 0.4 * c, peek: 0.3 + 0.4 * c * (0.5 + 0.5 * Math.sin(t * 47)), heart: 1,
      }
      return lerpPose(f, tgt, k)
    }
    if (this.mode === 'open') {
      // the pop: a stretch out of the compression, an overshoot and a settle; then the open box breathes gently
      const pop = e < 0.5 ? 0.11 * Math.sin((Math.PI * e) / 0.25) * Math.exp(-e * 5) : 0
      const sq = -0.1 * Math.exp(-e * 18) + pop
      return { lift: 0.02 + 0.006 * Math.sin(t * 1.8) * ss((e - 0.8) / 0.6) + 0.03 * Math.sin(Math.PI * cl(e / 0.35)) * (e < 0.35 ? 1 : 0), x: 0, rot: 0, sq, bowSq: 0, bowRot: 0, seam: 0, peek: 0, heart: 1 - 0.6 * ss((e - 0.3) / 0.6) }
    }
    if (this.mode === 'done') return { ...id, lift: 0.02 + 0.006 * Math.sin(t * 1.8), x: 0, rot: 0, sq: 0, bowSq: 0, bowRot: 0, seam: 0, peek: 0, heart: 0.3 }
    return id
  }

  /** Box transform: source-image pixels (u·S) to canvas CSS px. */
  protected override boxM(): M {
    const S = this.gS, p = this.gpose, sx = 1 - 0.6 * p.sq, sy = 1 + p.sq
    return mul(mul(mul(T(this.gA.x + p.x * S, this.gA.y - p.lift * S), R(p.rot)), Sc(sx, sy)), T(-this.cx * S, -this.G.ground * S))
  }

  private glayers(): GiftLayers | null {
    const want: GiftSize = this.gS * this.dpr > 700 ? 1024 : 640, base = this.gl.base
    const pick = (z: GiftSize) => { const src = giftLayers(base, z); if (!src) return null; const t = tintedGift(this.gl, z, src); if (!t) void prepareGiftTint(this.gl, z, src); return t }
    if (!giftLayers(base, want) && want === 1024 && loader) void loader(base, 1024).catch(() => undefined)
    return pick(want) ?? pick(want === 1024 ? 640 : 1024)
  }

  override frame(time: number, dt = 1) {
    const { ctx, w, h, dpr } = this
    this.tNow = time
    this.clock += dt / 60
    const t = this.clock
    if (this.enterAt === -1) this.enterAt = time
    const e = t - this.at

    // --- phase clocks ---
    if (this.mode === 'unwrap') { this.rib = ss(e / 0.36) + 0.03 * Math.sin(cl(e / 0.36) * Math.PI) * (e < 0.36 ? 1 : 0); this.bowAway = cl((e - 0.12) / 0.26) }
    if (this.mode === 'open') { this.rib = 1; this.bowAway = 1; this.lidUp = backOut(e / 0.4, 1.6); this.lidAway = ss((e - 0.4) / 0.8); this.openK = ss(e / 0.3) }
    this.gpose = this.phasePose(t)
    const p = this.gpose
    // the opener's extra knocks (tap 2, 3) as small kicks on top (the hero stage's springs)
    const kk = (this as unknown as { kick: { sq: number; sqv: number; rot: number; rotv: number } }).kick
    kk.sqv = (kk.sqv + -kk.sq * 0.3 * dt) * Math.pow(0.74, dt); kk.sq += kk.sqv * dt
    kk.rotv = (kk.rotv + -kk.rot * 0.25 * dt) * Math.pow(0.8, dt); kk.rot += kk.rotv * dt
    p.sq += kk.sq; p.rot += kk.rot
    if (this.enterAt > 0) {
      const en = (time - this.enterAt) / BOX_MOTION.drop
      if (en < 1) p.lift += (1 - en * en * en) * 1.3
      else { this.enterAt = 0; kk.sqv -= 0.12 }
    }

    // --- layout (it makes room for the cards, then for the summary) ---
    const A = this.gA, sl = this.full && this.slot ? this.slot : { x: 0, y: 0, w, h }
    const live = this.cards.some((c) => !c.out)
    A.rv += ((live ? 1 : 0) - A.rv) * Math.min(1, 0.1 * dt); A.sv += ((this.sum.length ? 1 : 0) - A.sv) * Math.min(1, 0.1 * dt)
    // room for the idle jump (about 0.17 of the box) above the bow: the editor preview and the shelf thumbnail are short
    const base = this.compact ? Math.min(w, h * 0.9) * 0.98 : this.full ? Math.min(sl.w * 0.9, sl.h * 0.76) : Math.min(w * 0.92, h * 0.8)
    const tS = base * (1 - 0.3 * A.rv - 0.16 * A.sv)
    const tY = sl.y + sl.h * (this.compact ? 1.0 : 0.94 + 0.04 * A.rv + 0.03 * A.sv) - (this.compact ? 0 : tS * 0.01)
    const tX = sl.x + sl.w / 2
    if (!A.s || !dt) { A.s = tS; A.x = tX; A.y = tY } else { const q = Math.min(1, 0.14 * dt); A.s += (tS - A.s) * q; A.x += (tX - A.x) * q; A.y += (tY - A.y) * q }
    const S = (this.gS = A.s)
    ;(this as unknown as { S: number }).S = S
    const M0 = this.boxM()
    const seam = this.G.seam.map(([x, y]) => ap(M0, x * S, y * S))
    let bi = 0; for (let i = 1; i < seam.length; i++) if (seam[i][1] > seam[bi][1]) bi = i
    const Apt = seam[0], Bpt = seam[bi], Cpt = seam[seam.length - 1]
    const depth: [number, number] = [Cpt[0] - Bpt[0], Cpt[1] - Bpt[1]]
    const Dpt: [number, number] = [Apt[0] + depth[0], Apt[1] + depth[1]]
    const mouth: [number, number] = [(Apt[0] + Bpt[0]) / 2 + depth[0] * 0.5, (Apt[1] + Bpt[1]) / 2 + depth[1] * 0.5]
    this.gmouth = mouth
    ;(this as unknown as { mouth: [number, number] }).mouth = mouth
    ;(this as unknown as { rimY: number }).rimY = Math.max(Apt[1], Bpt[1]) - S * 0.02
    const Lc = this.tierRgb ? mix(this.tierRgb, this.turq, 0.3) : this.turq

    // --- background ---
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, w, h)
    const bd = (this as unknown as { bd: { clock: number; patternAlpha: number; draw: (...a: unknown[]) => void } }).bd
    if (!this.compact) {
      bd.clock = 2.4 * Math.sin((TAU * t) / GIFT_PERIOD)
      bd.draw(ctx, w, h, 0, this.vt.room, this.T2, mix(Lc, this.gold, 0.4), A.x, mouth[1] - S * 0.1, S * 0.42, 0.45 + 0.5 * this.openK + p.seam * 0.15, 1, this.quality === 'low')
    }
    // a gentle shake at the pop only (no camera move otherwise)
    const shk = this.mode === 'open' && e < 0.3 && !this.compact && this.quality === 'high' ? (1 - e / 0.3) * [0, 1.5, 2.5, 3.5, 4.5][this.tier - 1] * (S / 300) : 0
    const ox = shk * Math.sin(time * 0.071), oy = shk * Math.cos(time * 0.057)
    this.gcam = T(ox, oy)
    ctx.setTransform(dpr, 0, 0, dpr, dpr * ox, dpr * oy)

    // --- light behind the box: halo; rays when the light escapes, rays from the opened box ---
    ctx.globalCompositeOperation = 'lighter'
    {
      const g = glow(mix(Lc, this.T2, 0.45)), Rr = S * (0.6 + 0.2 * this.openK + 0.06 * p.heart)
      ctx.globalAlpha = this.compact ? 0.22 : 0.14 + 0.18 * this.openK + 0.05 * p.seam
      if (g) ctx.drawImage(g, mouth[0] - Rr, mouth[1] - Rr * 0.95, Rr * 2, Rr * 2)
    }
    const rk = Math.min(1.2, 0.3 * p.seam * (this.mode === 'idle' ? 0.6 : 1) + 1.0 * this.openK * (1 - 0.35 * ss((e - 1.2) / 0.7)))
    if (rk > 0.01 && !this.compact) {
      const Rr = Math.min(Math.max(w, h) * 0.85, S * 1.6)
      const wheels: [number, number, number, number, RGB][] = this.quality === 'low' ? [[14, 1, 1, 1, this.gold]] : [[14, 1, 1, 1, this.gold], [9, -1, 0.75, 2, Lc]]
      for (const [n, dir, a, seed, col] of wheels) {
        const sp = rays(mix(col, PAL.white, 0.1), n, seed)
        const ang = dir * ((TAU / n) * (t / GIFT_PERIOD) + (this.mode === 'idle' ? 0 : t * 0.18))
        ctx.save(); ctx.translate(mouth[0], mouth[1] - S * 0.04); ctx.rotate(ang); ctx.globalAlpha = Math.min(1, rk * a * 0.32)
        if (sp) ctx.drawImage(sp, -Rr, -Rr, Rr * 2, Rr * 2)
        ctx.restore()
      }
    }
    ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1

    // --- the contact shadow ---
    {
      const up = Math.max(0, p.lift), a = Math.max(0.2, 1 - up * 3.2), sc = 1 - Math.min(0.5, up * 2.2), fr = S * 0.36
      const g = shadow(), gx = A.x + p.x * S, gy = A.y
      if (g) {
        ctx.globalAlpha = 0.42 * a; ctx.drawImage(g, gx - fr * 1.45 * sc, gy - fr * 0.24 * sc, fr * 2.9 * sc, fr * 0.48 * sc)
        ctx.globalAlpha = 0.85 * a; ctx.drawImage(g, gx - fr * 1.12 * sc, gy - fr * 0.075 * sc, fr * 2.24 * sc, fr * 0.15 * sc)
        ctx.globalAlpha = 1
      }
      if (this.hint && this.mode === 'idle' && !this.compact) {
        const ph = (t * 0.9) % 1
        ctx.save(); ctx.translate(A.x, gy); ctx.scale(1, 0.28)
        ctx.globalAlpha = 0.55 * (1 - ph); ctx.strokeStyle = css(lite(this.turq, 0.4)); ctx.lineWidth = 6
        ctx.beginPath(); ctx.arc(0, 0, fr * (1.05 + ph * 0.5), 0, Math.PI * 2); ctx.stroke(); ctx.restore(); ctx.globalAlpha = 1
      }
    }
    ;(this as unknown as { drawMotes(t: number, S: number, back: boolean): void }).drawMotes(t, S, true)

    // --- the box ---
    const lay = this.glayers()
    if (lay) this.drawGift(lay, M0, S, t, e, { Apt, Bpt, Cpt, Dpt, seam })
    else {
      const g = glow(this.T2); ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.35
      if (g) ctx.drawImage(g, A.x - S * 0.4, A.y - S * 0.7, S * 0.8, S * 0.8)
      ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1
    }

    // --- the burst moments (once each) ---
    if (this.mode === 'unwrap' && this.lastFx === 0 && e > 0.12) {
      this.lastFx = 1
      const [kx, ky] = ap(M0, this.G.knot[0] * S, this.G.knot[1] * S)
      this.emit(kx, ky, 14, 'glint', { speed: 4, color: css(lite(this.gold, 0.3)) }); this.emit(kx, ky, 8, 'star', { speed: 3.5, color: css(lite(this.turq, 0.3)) })
      this.ringFx(kx, ky, this.gold, 0.5, 0.6)
    }
    if (this.mode === 'open' && this.lastFx < 2) {
      this.lastFx = 2
      const tier = this.tier, mult = [0.55, 0.7, 0.85, 1, 1.15][tier - 1]
      const [mx, my] = mouth
      this.flashFx(0.2 + 0.03 * tier)
      this.ringFx(mx, my, this.gold, 1.2, 1.4); this.ringFx(mx, my, this.turq, 0.85, 1); if (tier >= 3) this.ringFx(mx, my, this.T2, 1.6, 0.7)
      this.emit(mx, my, Math.round(16 * mult), 'star', { speed: 8, color: css(lite(this.gold, 0.2)) })
      this.emit(mx, my, Math.round(10 * mult), 'star', { speed: 6.5, color: css(lite(this.turq, 0.3)) })
      this.emit(mx, my, Math.round(14 * mult), 'spark', { speed: 10, color: css(lite(this.gold, 0.4)) })
      this.emit(mx, my, Math.round(44 * mult), 'confetti', { speed: 10, up: 2.5 })
      this.emit(mx, my, 6, 'glint', { speed: 3, color: '#ffffff' })
      ;(this as unknown as { burstExtra(x: number, y: number, m: number): void }).burstExtra(mx, my, mult)
    }

    // the light column rising from the open box
    if (this.openK > 0.02 && !this.compact) {
      const [mx, my] = mouth
      ctx.globalCompositeOperation = 'lighter'
      const bw = S * (0.22 + 0.14 * this.openK), top = my - h
      for (const [wk, a, col] of [[1, 0.16, this.gold], [0.5, 0.24, Lc]] as const) {
        const g = ctx.createLinearGradient(0, my, 0, top)
        g.addColorStop(0, css(lite(col, 0.5), a * this.openK * (0.6 + 0.4 * (live ? 1 : 0)))); g.addColorStop(0.35, css(col, a * 0.4 * this.openK)); g.addColorStop(1, css(col, 0))
        ctx.fillStyle = g
        ctx.beginPath(); ctx.moveTo(mx - bw * 0.5 * wk, my); ctx.lineTo(mx + bw * 0.5 * wk, my); ctx.lineTo(mx + bw * 1.5 * wk, top); ctx.lineTo(mx - bw * 1.5 * wk, top); ctx.closePath(); ctx.fill()
      }
      ctx.globalCompositeOperation = 'source-over'
    }
    const me = this as unknown as { drawCards(n: number, S: number, sl: unknown): void; drawSummary(n: number, S: number, sl: unknown): void; drawParticles(dt: number): void; drawMotes(t: number, S: number, back: boolean): void; rings: { r: number; v: number; a: number; rgb: RGB; w: number; x: number; y: number }[] }
    me.drawCards(time, S, sl); me.drawSummary(time, S, sl); me.drawParticles(dt); me.drawMotes(t, S, false)
    // shockwave rings and the flash (the hero stage's caps)
    ctx.globalCompositeOperation = 'lighter'
    for (let i = me.rings.length - 1; i >= 0; i--) {
      const r = me.rings[i]
      r.r += r.v * dt; r.v *= Math.pow(0.93, dt); r.a *= Math.pow(0.9, dt)
      if (r.a < 0.03) { me.rings.splice(i, 1); continue }
      const g = glow(r.rgb)
      ctx.globalAlpha = Math.min(0.6, r.a * r.w * 0.5)
      if (g) ctx.drawImage(g, r.x - r.r, r.y - r.r * 0.42, r.r * 2, r.r * 0.84)
    }
    this.flash *= Math.pow(0.84, dt)
    if (this.flash > 0.01) {
      const Rr = Math.max(w, h) * 0.7, g = glow(mix(PAL.white, mix(this.gold, Lc, 0.5), 0.6))
      ctx.globalAlpha = Math.min(0.4, this.flash)
      if (g) ctx.drawImage(g, mouth[0] - Rr, mouth[1] - Rr, Rr * 2, Rr * 2)
    }
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'
  }

  /** The ribbon bands (below the seam on the body, above it on the lid): they draw back from the bottom into the knot as the ribbon unwraps. */
  private drawBand(lay: GiftLayers, M: M, S: number, below: boolean) {
    const ctx = this.ctx, dpr = this.dpr, Lg = this.G.layers, M0 = M
    const set = (m: M) => { const c = mul(this.gcam, m); ctx.setTransform(dpr * c[0], dpr * c[1], dpr * c[2], dpr * c[3], dpr * c[4], dpr * c[5]) }
    const img = (im: Img, l: readonly number[]) => ctx.drawImage(im, l[0] * S, l[1] * S, l[2] * S, l[3] * S)
    if (this.rib >= 0.999) return
    {
      const yTop = this.G.bandTop * S, yBot = this.G.bandBottom * S + 2
      const cut = yBot - (yBot - yTop) * cl(this.rib)
      set(M)
      ctx.save(); ctx.beginPath(); ctx.rect(-S, -S, S * 3, cut + S); ctx.clip()
      // split at the seam: the part below on the body, the part above on the lid (it overlaps the seam by 1.5 px)
      const sp = this.G.seam, o = below ? 0 : 1.5, far = below ? 3 * S : -2 * S
      ctx.beginPath(); ctx.moveTo(-S, sp[0][1] * S + o); for (const [x, y] of sp) ctx.lineTo(x * S, y * S + o)
      ctx.lineTo(2 * S, sp[sp.length - 1][1] * S + o); ctx.lineTo(2 * S, far); ctx.lineTo(-S, far); ctx.closePath(); ctx.clip()
      // the part on the lid goes with the bow (nothing of the ribbon is left on the lid once the bow has sprung away)
      ctx.globalAlpha = (1 - 0.6 * ss((this.rib - 0.75) / 0.25)) * (below ? 1 : 1 - ss((this.bowAway - 0.15) / 0.45))
      img(lay.band, Lg.band); ctx.restore(); ctx.globalAlpha = 1
      if (!below && this.rib > 0.02) {
        // the magic edge where the ribbon lets go: a soft gold line with sparkles (drawn once, over the lid)
        ctx.globalCompositeOperation = 'lighter'
        const g = glow(lite(this.gold, 0.2)), bx = Lg.band[0] * S, bw = Lg.band[2] * S
        ctx.globalAlpha = 0.55 * (1 - ss((this.rib - 0.8) / 0.2))
        if (g) ctx.drawImage(g, bx, cut - S * 0.03, bw, S * 0.06)
        ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1
        if (Math.random() < 0.6) { const [sx, sy] = ap(M0, bx + Math.random() * bw, cut); this.emit(sx, sy, 1, 'glint', { speed: 1.5, color: css(lite(this.gold, 0.4)) }) }
      }
    }
  }

  /** The gift: the inside of the open box, body, ribbon bands (unwrapping), heart, lid (popping, flying away), bow. */
  private drawGift(lay: GiftLayers, M0: M, S: number, t: number, e: number, geo: { Apt: [number, number]; Bpt: [number, number]; Cpt: [number, number]; Dpt: [number, number]; seam: [number, number][] }) {
    const ctx = this.ctx, dpr = this.dpr, p = this.gpose, Lg = this.G.layers
    const set = (m: M) => { const c = mul(this.gcam, m); ctx.setTransform(dpr * c[0], dpr * c[1], dpr * c[2], dpr * c[3], dpr * c[4], dpr * c[5]) }
    const img = (im: Img, l: readonly number[]) => ctx.drawImage(im, l[0] * S, l[1] * S, l[2] * S, l[3] * S)
    const lidOff = this.lidUp > 0.001
    // the inside of the open box (behind the body): his boxes are glossy and deep, so the opening is dark, the inner walls
    // a shade of the box's own colour that sinks into shadow under the front wall, the rim a soft highlight of the same colour,
    // and the light comes from low inside (no outline, no flat plate)
    if (lidOff) {
      ctx.setTransform(dpr, 0, 0, dpr, dpr * this.gcam[4], dpr * this.gcam[5])
      // the seam's ends are the lid's overhang: the walls' top is a little narrower (no wings past the body)
      const mid = (geo.Apt[0] + geo.Cpt[0]) / 2, inset = ([x, y]: [number, number]): [number, number] => [mid + (x - mid) * 0.965, y]
      const seam = geo.seam.map(inset), Apt = seam[0], Cpt = seam[seam.length - 1], Bpt = inset(geo.Bpt), Dpt = inset(geo.Dpt)
      const tone = this.gl.tone, deep = dark(PAL.inkDeep, 0.35)
      const opening = () => { ctx.beginPath(); seam.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.lineTo(Dpt[0], Dpt[1]); ctx.closePath() }
      // walls: lit at the back rim, dark towards the front wall (whose inner side is in its own shadow)
      const fx = (Apt[0] + Bpt[0]) / 2, fy = (Apt[1] + Bpt[1]) / 2
      const g = ctx.createLinearGradient(Dpt[0], Dpt[1], fx, fy)
      g.addColorStop(0, css(mix(dark(tone, 0.2), deep, 0.25))); g.addColorStop(0.5, css(mix(dark(tone, 0.35), deep, 0.55))); g.addColorStop(1, css(mix(tone, deep, 0.82)))
      ctx.fillStyle = g; opening(); ctx.fill()
      ctx.save(); opening(); ctx.clip()
      // the inner corners of the back walls (a soft shade down from the back corner)
      const cg = glow(deep), cr = S * 0.16
      if (cg) { ctx.globalAlpha = 0.55; ctx.drawImage(cg, Dpt[0] - cr, Dpt[1] - cr * 0.4, cr * 2, cr * 1.6) }
      // the light low inside the box
      ctx.globalCompositeOperation = 'lighter'
      const cx = (Apt[0] + Cpt[0]) / 2, cy = (Apt[1] + Cpt[1]) / 2 + S * 0.015, Rr = S * 0.34
      const g1 = glow(mix(this.gold, this.turq, 0.35)); ctx.globalAlpha = Math.min(1, this.openK * 0.7)
      if (g1) ctx.drawImage(g1, cx - Rr, cy - Rr * 0.25, Rr * 2, Rr * 0.5)
      const g2 = glow(lite(this.gold, 0.4)); ctx.globalAlpha = Math.min(1, this.openK * 0.35)
      if (g2) ctx.drawImage(g2, cx - Rr * 0.45, cy - Rr * 0.12, Rr * 0.9, Rr * 0.24)
      ctx.restore(); ctx.globalCompositeOperation = 'source-over'
      // the top of the walls along the back: a soft highlight in the box's colour (two passes, no hard line)
      ctx.lineJoin = 'round'; ctx.lineCap = 'round'
      for (const [lw, a] of [[0.024, 0.22], [0.009, 0.55]] as const) {
        ctx.strokeStyle = css(lite(tone, 0.2), a); ctx.lineWidth = Math.max(1, S * lw)
        ctx.beginPath(); ctx.moveTo(Apt[0], Apt[1]); ctx.lineTo(Dpt[0], Dpt[1]); ctx.lineTo(Cpt[0], Cpt[1]); ctx.stroke()
      }
      ctx.globalAlpha = 1
    }
    // body
    set(M0); img(lay.body, Lg.body)
    this.drawBand(lay, M0, S, true)
    // the light that escapes under the lid
    const seamK = Math.min(1.5, p.seam) * (1 - cl(this.lidUp * 3))
    if (seamK > 0.02) {
      set(M0)
      ctx.globalCompositeOperation = 'lighter'; ctx.lineJoin = 'round'; ctx.lineCap = 'butt'
      // inside the outline (the first and last samples are the silhouette's own ends: a line there would stick out)
      const pts = this.G.seam.slice(1, -1), lift = p.peek * 0.01 * S
      for (const [lw, a, c] of [[0.045, 0.12, this.turq], [0.02, 0.3, lite(this.turq, 0.3)], [0.007, 0.75, lite(this.turq, 0.85)]] as const) {
        ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo(x * S, y * S - lift) : ctx.moveTo(x * S, y * S - lift)))
        ctx.globalAlpha = Math.min(1, seamK * a); ctx.strokeStyle = css(c); ctx.lineWidth = lw * S * (1 + p.peek * 0.6); ctx.stroke()
      }
      ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1
    }
    // the lid: lifts a hair while light escapes; pops up (overshoot) and moves away
    const lc: [number, number] = [(Lg.lid[0] + Lg.lid[2] / 2) * S, (Lg.lid[1] + Lg.lid[3] / 2) * S]
    const up = this.lidUp, aw = this.lidAway
    const ly = -(p.peek * 0.012 + 0.5 * up + 0.75 * aw) * S, lx = (0.05 * up + 0.85 * aw) * S
    const lr = -0.2 * up - 0.55 * aw, ls = 1 + 0.05 * up - 0.4 * aw
    const LM = mul(M0, mul(mul(mul(T(lc[0] + lx, lc[1] + ly), R(lr)), Sc(ls, ls)), T(-lc[0], -lc[1])))
    const lidA = 1 - ss((this.lidAway - 0.35) / 0.65)
    if (lidA > 0.01) { set(LM); ctx.globalAlpha = lidA; img(lay.lid, Lg.lid); ctx.globalAlpha = 1 }
    // the ribbon on the lid travels with the lid (it is gone before the lid pops); the heart sits on the front, over both
    this.drawBand(lay, LM, S, false)
    // the heart (on the body; it pulses, and glows at the opening)
    {
      const [hx, hy] = [this.G.heart[0] * S, this.G.heart[1] * S]
      const k = 1 + 0.045 * p.heart
      set(mul(M0, mul(mul(T(hx, hy), Sc(k, k)), T(-hx, -hy)))); img(lay.heart, Lg.heart)
      ctx.globalCompositeOperation = 'lighter'
      const g = glow(this.turq), Rr = S * (0.06 + 0.05 * p.heart)
      ctx.globalAlpha = Math.min(1, 0.15 + 0.6 * p.heart)
      if (g) ctx.drawImage(g, hx - Rr, hy - Rr, Rr * 2, Rr * 2)
      const tw = twinkle(lite(this.turq, 0.6)), q = S * 0.035 * p.heart
      if (tw && p.heart > 0.5) { ctx.globalAlpha = Math.min(1, (p.heart - 0.5) * 1.6); ctx.drawImage(tw, hx - S * 0.03 - q, hy - S * 0.035 - q, q * 2, q * 2) }
      ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1
    }
    // the bow: follows the box with its own bounce; on the unwrap it stretches up, springs away and fades into sparkles
    if (this.bowAway < 0.999) {
      const [kx, ky] = [this.G.knot[0] * S, this.G.knot[1] * S]
      const b = this.bowAway, bs = 1 + p.bowSq, away = ss(b)
      const by = -(0.55 * away) * S, sc = (1 - 0.45 * away) * (1 + 0.15 * Math.sin(Math.PI * Math.min(1, b * 1.6)))
      const BM = mul(mul(M0, T(0, -p.peek * 0.012 * S)), mul(mul(mul(T(kx, ky + by), R(p.bowRot + 0.5 * away)), Sc(sc * (1 - 0.35 * p.bowSq), sc * bs)), T(-kx, -ky)))
      set(BM); ctx.globalAlpha = 1 - ss((b - 0.45) / 0.55); img(lay.bow, Lg.bow); ctx.globalAlpha = 1
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    void e; void t; void hash
  }
}

/** Shelf / preview still frames use the same stage; nothing extra. */
export type { RevealItem }
