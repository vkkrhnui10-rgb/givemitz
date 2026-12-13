/**
 * The gift box (ws-giftbox): the owner's gift-box images, split into layers (scripts/boxes-gift-prep.py: body, lid, ribbon
 * band, bow, heart) and animated with Canvas 2D transforms, on the owner's timing. Nothing of the box is redrawn; the light,
 * rays, particles, the inside of the open box and the rewards are drawn on top. It shares the hero stage's machinery
 * (particles, rings, flash caps, reward cards, summary) and replaces the box, its motion and its light.
 *
 * Idle (GIFT_PERIOD = 5 s, `giftIdle(t)` is a pure function of t mod the period, so the loop has no seam): it floats, wiggles
 * side to side, squashes, stretches into a little jump, lands with a squash and settles; the bow follows with its own bounce;
 * a soft turquoise light escapes under the lid; the heart pulses.
 * Opening (the owner's flow, 12 Dec): the box does not open on screen. It drops in from above (lands with a squash, the bow
 * swings), waits on its loop until it is tapped, and on the tap squashes, shakes harder and harder with light at the seams and
 * comes closer; then a circle of light opens from the heart and covers the screen (gold inside, a turquoise edge, never white,
 * no camera shake), and the screen behind it is the reward screen: the reward alone in the middle on a big card that springs
 * in, confetti, slow rays. With the opener's GIFT_MOTION: taps at 0 / 0.23 / 0.46 s, the light circle at 0.60 s (it covers
 * the screen at about 1.0 s), the reward screen at 1.10 s, the first reward at about 1.45 s; more rewards one after another
 * ("הבא"), then the summary on the same screen.
 * Flashes: tinted, ≤ 0.5, ≤ 3 a second (the hero stage's rule).
 */
import type { BoxDesign, RevealItem } from '../../api/boxes'
import { css, lite, mix, type RGB } from './geo'
import { glow, rays, twinkle, type Img } from './fx'
import { GIFT, type GiftName } from './giftManifest'
import { HeroStage, T, R, Sc, mul, ap, hash, shadow, type M } from './hero'
import { TIERS, isRare, cardText, emblem, BOX_MOTION as BM, type Slot, type Tier } from './stage'
import { PAL, loadCanvasFont, canvasFont } from './palette'
import { giftLook, giftVariant, type GiftLook } from './variants'
import { prepareGiftTint, tintedGift } from './tint'
// the render script (scripts/boxes-render.mjs) bundles this module; it needs these too
export { GIFT } from './giftManifest'
export { giftLook, giftVariant, heroVariant } from './variants'
export { prepareGiftTint } from './tint'
export { itemWeight, isRare, tierOf, BOX_MOTION } from './stage'
export { orderForReveal } from './reveal'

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

// ---------- reward art (v2): the owner's reward illustrations (set by rewardAssets.ts in the browser, by the render script in node) ----------
export type RewardArt = 'coins' | 'gift' | 'discount-coupon' | 'shield' | 'keys' | 'confetti'
export const REWARD_ART: readonly RewardArt[] = ['coins', 'gift', 'discount-coupon', 'shield', 'keys', 'confetti']
const art: Partial<Record<RewardArt, Img>> = {}
let artLoader: (() => Promise<void>) | null = null
export function setRewardArt(k: RewardArt, im: Img) { art[k] = im }
export function setRewardArtLoader(fn: typeof artLoader) { artLoader = fn }
/** Which illustration a reward shows (none: the drawn medal). A badge stands on the blank shield with its own icon on it. */
export function rewardArtOf(r: RevealItem): RewardArt | null {
  switch (r.kind) {
    case 'points': return 'coins'
    case 'prize': return 'gift'
    case 'code': case 'ticket': return 'discount-coupon'
    case 'badge': return 'shield'
    case 'unlock_mission': return 'keys'
    case 'greeting': return 'confetti'
    default: return null
  }
}

/** The reward screen's words: the title on top says what it is, the big line under the art says how much or which (v2). */
function showText(r: RevealItem): [string, string] {
  const [big, small] = cardText(r)
  switch (r.kind) {
    case 'greeting': return ['אישית בשבילך!', 'ברכה']
    case 'ticket': return ['כרטיס הגרלה', `מספר ${r.number}`]
    case 'unlock_mission': return ['נפתחה לך!', 'משימת בונוס']
    case 'content': return [big, 'לקריאה']
    default: return [big, small]
  }
}

// ---------- timing ----------
export const GIFT_PERIOD = 5
/** The opener's timing for the gift: taps at 0 / 0.23 / 0.46 s, the light circle at 0.60 s, the reward screen at 1.10 s, the first reward at about 1.45 s. */
export const GIFT_MOTION = { autoStep: 230, minStep: 140, windup: 500, burst: 350, finalPause: 380 } as const
const TAU = Math.PI * 2
/** prefers-reduced-motion (false outside a browser: the render script, tests) */
const calmNow = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
const cl = (x: number) => Math.max(0, Math.min(1, x))
const ss = (x: number) => { x = cl(x); return x * x * (3 - 2 * x) }
const win = (u: number, a: number, b: number) => (u <= a || u >= b ? 0 : Math.sin((Math.PI * (u - a)) / (b - a)) ** 2)
/** A decaying bounce after time a: amplitude 1 at a, `n` half-swings over `d` seconds. */
const ring = (u: number, a: number, d: number, n: number) => (u < a || u > a + d ? 0 : Math.sin((Math.PI * n * (u - a)) / d) * (1 - (u - a) / d) ** 2)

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

type Mode = 'idle' | 'charge' | 'iris' | 'reward'
const lerpPose = (a: GiftPose, b: GiftPose, k: number): GiftPose => Object.fromEntries(KEYS.map((q) => [q, a[q] + (b[q] - a[q]) * k])) as unknown as GiftPose
/** the drop-in: it falls from above the screen, lands with a squash, the bow swings (≈ 0.8 s with the settle) */
export const GIFT_DROP = 520
/** the light circle covers the screen this long after the windup (seconds); the reward screen fades in over IRIS_OUT after the burst */
export const IRIS_IN = 0.42
/** v2: shorter, so the reward pops out of the light instead of fading in (the reference: the light holds for a beat, not a pause) */
export const IRIS_OUT = 0.24
/** a rare reward's entrance: the light gathers this long (ms) before its card lands */
export const RARE_MS = 750
/** the box comes closer while it is tapped */
const ZOOM_CHARGE = 0.16, ZOOM_IRIS = 0.1

export class GiftStage extends HeroStage {
  readonly gl: GiftLook
  readonly G: (typeof GIFT)[GiftName]
  gpose: GiftPose = giftIdle(0)
  mode: Mode = 'idle'
  /** stage seconds when the current phase started, and the pose it started from */
  at = 0
  from: GiftPose = giftIdle(0)
  /** how close the box has come (1 = its place), the light circle 0..1 (1 covers the screen), the reward screen's fade-in 0..1 */
  zoom = 1; iris = 0; shown = 0
  /** stage seconds when the box landed (the bow's swing) */
  landAt = -10
  /** when a rare reward's entrance began (ms, the opener's clock), 0 when none is showing */
  rareAt = 0
  private rareHit = false
  protected override markRare = true
  /** the rare card whose entrance is showing (its veil fades out with it, also when a normal card follows) */
  private rareCard: GiftStage['cards'][number] | null = null
  private zoomFrom = 1
  private chargeLevel = 0
  private cx = 0.5
  private gS = 0
  private gA = { x: 0, y: 0, s: 0, rv: 0, sv: 0 }
  private ground = 0
  private irisC: [number, number] = [0, 0]
  private lastFx = 0
  /** v2: each tap sends a ring of light that gathers into the heart (stage seconds when it started, and the tap's level) */
  private gathers: { at: number; L: number }[] = []
  /** v2: stage seconds when the light circle started (its inside turns and streams from this moment) */
  private irisAt = 0
  constructor(canvas: HTMLCanvasElement, opts: { compact?: boolean; full?: boolean; design?: BoxDesign; look?: { primary: RGB; accent: RGB } } = {}) {
    super(canvas, { ...opts, noLayers: true, variant: giftVariant(opts.design ?? 'gift', opts.look) })
    this.motePeriod = GIFT_PERIOD
    this.gl = giftLook(opts.design ?? 'gift', opts.look)
    this.G = GIFT[this.gl.base]
    const b = this.G.layers.body
    this.cx = b[0] + b[2] / 2
    this.ready = Promise.all([loadCanvasFont(), giftReady(this.gl.base, 640), artLoader ? artLoader().catch(() => undefined) : Promise.resolve()]).then(() => { const src = giftLayers(this.gl.base, 640); if (src) return prepareGiftTint(this.gl, 640, src).then(() => undefined) })
  }
  /** the gift's lights (variants.ts, per type): the heart's turquoise and the type's metal (gold, silver, copper) */
  private get turq(): RGB { return this.T1 }
  private get gold(): RGB { return this.vt.metal ?? PAL.giftGold }

  // ---------- phase API (the opener's calls) ----------
  private begin(m: Mode) { this.from = { ...this.gpose }; this.zoomFrom = this.zoom; this.mode = m; this.at = this.clock; this.lastFx = 0 }
  override tap(level: number) {
    const L = Math.max(1, Math.min(3, level))
    if (this.mode === 'idle') { this.begin('charge'); this.chargeLevel = 0 }
    if (this.mode !== 'charge') return
    this.chargeLevel = L
    this.st.mode = 'charge'; this.st.charge = L / 3; this.hint = false
    this.wobv += (L % 2 ? 1 : -1) * 0.01
    const [x, y] = this.heartPt()
    this.emit(x, y, 2 + L * 2, 'glint', { speed: 2.4 + L, spread: 2.6, color: css(lite(this.turq, 0.35)) })
    this.flashTo(0.04 + 0.02 * L)
    // v2: the heart charges: a ring of light closes in on it, a little stronger on every tap (the same on every box: no chance cue)
    this.gathers.push({ at: this.clock, L })
  }
  override upgrade(tier: Tier) {
    this.tier = tier; this.tierRgb = TIERS[tier].rgb
    const [x, y] = this.mode === 'reward' ? this.irisC : this.heartPt()
    this.flashTo(0.3); this.emit(x, y, 16, 'star', { color: css(this.tierRgb), speed: 5 })
  }
  /** The light circle opens from the heart and covers the screen. */
  override windup() {
    if (this.mode === 'reward') return
    if (this.mode === 'idle') this.begin('charge')
    this.irisC = this.heartPt()
    this.begin('iris'); this.st.mode = 'windup'; this.rumble = false
    this.irisAt = this.clock
  }
  /** The screen is replaced: the reward screen, with confetti and a chime (the opener plays it); the box is gone. */
  override burst(tier: Tier = this.tier) {
    if (this.mode !== 'iris') { this.irisC = this.heartPt(); this.iris = 1 }
    this.tier = tier
    if (tier >= 4 && !this.tierRgb) this.tierRgb = TIERS[tier].rgb
    this.begin('reward'); this.st.mode = 'open'; this.st.charge = 1; this.rumble = false
    this.iris = 1; this.shown = 0
  }
  /** A reward. A rare one (a prize, a code) gets its own entrance: the screen dims, light gathers into the middle, and its
   *  card lands in a burst of gold, with a gold frame and a "פרס נדיר" tag. Reduced motion: no hold and no spiral, the card
   *  fades in calmly with its frame and tag. A normal card after a rare one: the rare entrance fades out with the rare card. */
  override reveal(r: RevealItem) {
    super.reveal(r)
    const c = this.cards[this.cards.length - 1]
    if (!c || !isRare(r) || this.mode !== 'reward') return
    c.rare = true
    if (calmNow()) { c.calm = true; c.s = 1; c.y = 1; return }
    c.at += RARE_MS; this.rareCard = c; this.rareAt = this.tNow || 1; this.rareHit = false
  }
  /** The summary: an instant one (skip, reduced motion) drops the rare entrance at once; otherwise it fades out with its card. */
  override summary(items: RevealItem[], instant = false) { super.summary(items, instant); if (instant) this.rareOff() }
  private rareOff() { this.rareAt = 0; this.rareCard = null }
  override settle() {
    super.settle()
    this.mode = 'reward'; this.at = this.clock - 10; this.iris = 1; this.shown = 1; this.zoom = 1; this.lastFx = 2; this.rareOff()
    this.gpose = { ...giftIdle(0), lift: 0.02, rot: 0, x: 0, sq: 0, seam: 0, peek: 0 }
  }
  override reset() {
    super.reset()
    this.mode = 'idle'; this.iris = 0; this.shown = 0; this.zoom = 1; this.landAt = -10; this.rareOff(); this.gathers = []; this.irisAt = 0
    this.gpose = giftIdle(this.clock)
  }

  private heartPt(): [number, number] { const S = this.gS || 300; return ap(this.boxM(), this.G.heart[0] * S, this.G.heart[1] * S) }

  /** The phase pose at stage time t (pure in the phase clock). */
  private phasePose(t: number): GiftPose {
    const e = t - this.at, f = this.from
    const id = giftIdle(t)
    if (this.mode === 'charge') {
      // squash and bounce on the tap, then a growing shake with the light building in the seams (it keeps going while the server answers)
      const k = ss(e / 0.12)
      const tapSq = e < 0.1 ? -0.13 * Math.sin((Math.PI * e) / 0.1) : e < 0.34 ? 0.08 * Math.sin((Math.PI * (e - 0.1)) / 0.24) * (1 - (e - 0.1) / 0.24) : 0
      const hop = e > 0.08 && e < 0.3 ? 0.05 * Math.sin((Math.PI * (e - 0.08)) / 0.22) : 0
      const w = ss((e - 0.14) / 0.12) * (0.7 + 0.3 * ss((e - 0.2) / 0.4)), L = this.chargeLevel
      const om = TAU * (6.5 + 0.9 * L)
      const tgt: GiftPose = {
        lift: 0.012 + hop, x: 0.016 * w * Math.sin(om * e * 1.3), rot: (0.06 + 0.014 * L) * w * Math.sin(om * e), sq: tapSq - 0.02 * w,
        bowSq: -0.6 * tapSq + 0.07 * w * Math.abs(Math.sin(om * e + 0.8)), bowRot: 0.05 * w * Math.sin(om * e - 1),
        seam: 0.3 + 1.0 * ss((e - 0.15) / 0.45), peek: 0.3 * w * (0.5 + 0.5 * Math.sin(om * 1.7 * e)), heart: 0.5 + 0.5 * ss((e - 0.15) / 0.4),
      }
      return lerpPose(f, tgt, k)
    }
    if (this.mode === 'iris') {
      // the light pours out: a hard shake, the box gathers itself, light at every seam, the heart at full glow
      const k = ss(e / 0.08), c = ss(e / 0.3), om = TAU * 9.5
      const tgt: GiftPose = {
        lift: 0.012, x: 0.02 * Math.sin(om * e * 1.2), rot: 0.085 * Math.sin(om * e), sq: -0.08 * c + 0.025 * Math.sin(om * e * 2),
        bowSq: 0.12 * Math.abs(Math.sin(om * e + 0.6)), bowRot: 0.07 * Math.sin(om * e - 1), seam: 1.3 + 0.5 * c, peek: 0.5 + 0.5 * c * (0.5 + 0.5 * Math.sin(t * 47)), heart: 1,
      }
      return lerpPose(f, tgt, k)
    }
    if (this.mode === 'reward') return { ...id, x: 0, rot: 0, sq: 0, seam: 0, peek: 0, heart: 0 }
    // idle: the loop, and the bow's swing after the landing
    const lt = t - this.landAt
    if (lt >= 0 && lt < 1) { id.bowSq += 0.16 * ring(lt, 0, 0.8, 4); id.bowRot += 0.09 * ring(lt, 0.03, 0.85, 3); id.sq -= 0.05 * ring(lt, 0, 0.5, 2) }
    return id
  }

  /** Box transform: source-image pixels (u·S) to canvas CSS px. */
  protected override boxM(): M {
    const S = this.gS, p = this.gpose, sx = 1 - 0.6 * p.sq, sy = 1 + p.sq
    return mul(mul(mul(T(this.gA.x + p.x * S, this.ground - p.lift * S), R(p.rot)), Sc(sx, sy)), T(-this.cx * S, -this.G.ground * S))
  }

  private glayers(): GiftLayers | null {
    const want: GiftSize = this.gS * this.dpr > 700 ? 1024 : 640, base = this.gl.base
    const pick = (z: GiftSize) => { const src = giftLayers(base, z); if (!src) return null; const t = tintedGift(this.gl, z, src); if (!t) void prepareGiftTint(this.gl, z, src); return t }
    if (!giftLayers(base, want) && want === 1024 && loader) void loader(base, 1024).catch(() => undefined)
    return pick(want) ?? pick(want === 1024 ? 640 : 1024)
  }

  /** The reward screen's layout: where the card stands and how wide it is. */
  private rewardBox(sl: { x: number; y: number; w: number; h: number }) {
    const w = Math.min(sl.w * 0.64, (sl.h * 0.54) / 1.08)
    return { x: sl.x + sl.w / 2, y: sl.y + sl.h * (this.full ? 0.42 : 0.4), w }
  }

  override frame(time: number, dt = 1) {
    const { ctx, w, h, dpr } = this
    this.tNow = time
    this.clock += dt / 60
    const t = this.clock
    if (this.enterAt === -1) this.enterAt = time
    const e = t - this.at
    const sl = this.full && this.slot ? this.slot : { x: 0, y: 0, w, h }
    const Lc = this.tierRgb ? mix(this.tierRgb, this.turq, 0.3) : this.turq
    const bd = this.bd as unknown as { clock: number; draw: (...a: unknown[]) => void }
    const low = this.quality === 'low'
    const me = this as unknown as { drawCards(n: number, S: number, sl: unknown): void; drawSummary(n: number, S: number, sl: unknown): void; drawParticles(dt: number): void; drawMotes(t: number, S: number, back: boolean): void; rings: { r: number; v: number; a: number; rgb: RGB; w: number; x: number; y: number }[]; kick: { sq: number; sqv: number; rot: number; rotv: number } }

    // --- phase clocks ---
    if (this.mode === 'charge') this.zoom = this.zoomFrom + (1 + ZOOM_CHARGE - this.zoomFrom) * ss(e / 0.55)
    else if (this.mode === 'iris') { this.zoom = this.zoomFrom + ZOOM_IRIS * ss(e / 0.5); this.iris = cl(e / IRIS_IN) }
    else if (this.mode === 'reward') this.shown = cl(e / IRIS_OUT)
    else this.zoom += (1 - this.zoom) * Math.min(1, 0.12 * dt)

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, w, h)

    if (this.mode === 'reward') {
      // ---------------- the reward screen: a clean room, slow rays, the reward alone in the middle ----------------
      const cb = this.rewardBox(sl), ch = cb.w * 1.08, S = cb.w / 0.6
      this.cardBox = cb
      ;(this as unknown as { S: number }).S = S
      this.mouth = [cb.x, cb.y + (this.sum.length ? S * 0.4 : ch * 0.38)]
      this.rimY = 1e9
      bd.clock = 2.4 * Math.sin((TAU * t) / GIFT_PERIOD)
      bd.draw(ctx, w, h, 0, this.vt.room, this.T2, mix(Lc, this.gold, 0.45), cb.x, cb.y, S * 0.45, 0.6, 1, low)
      ctx.globalCompositeOperation = 'lighter'
      {
        const g = glow(mix(this.gold, Lc, 0.4)), Rr = Math.max(cb.w * 1.5, Math.min(w, h) * 0.55)
        ctx.globalAlpha = 0.2; if (g) ctx.drawImage(g, cb.x - Rr, cb.y - Rr, Rr * 2, Rr * 2)
        const Rw = Math.max(w, h) * 0.9
        const wheels: [number, number, number, number, RGB][] = low ? [[16, 1, 0.17, 1, this.gold]] : [[16, 1, 0.17, 1, this.gold], [10, -1, 0.13, 2, Lc]]
        for (const [n, dir, a, seed, col] of wheels) {
          const sp = rays(mix(col, PAL.white, 0.1), n, seed)
          ctx.save(); ctx.translate(cb.x, cb.y); ctx.rotate(dir * t * 0.12); ctx.globalAlpha = a
          if (sp) ctx.drawImage(sp, -Rw, -Rw, Rw * 2, Rw * 2)
          ctx.restore()
        }
      }
      ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1
      // the moment the screen changes (once): confetti from above the reward, stars, a soft ring
      if (this.lastFx < 2 && e >= 0) {
        this.lastFx = 2
        const tier = this.tier, mult = [0.6, 0.75, 0.9, 1.05, 1.2][tier - 1]
        const [mx, my] = [cb.x, cb.y - ch * 0.1]
        this.flashTo(0.14 + 0.03 * tier)
        this.addRing(mx, my, this.gold, 1.3, 1.3); this.addRing(mx, my, this.turq, 0.9, 1); if (tier >= 3) this.addRing(mx, my, this.T2, 1.7, 0.7)
        this.emit(mx, my, Math.round(56 * mult), 'confetti', { speed: 11, up: 3 })
        this.emit(mx, my, Math.round(16 * mult), 'star', { speed: 8, color: css(lite(this.gold, 0.2)) })
        this.emit(mx, my, Math.round(10 * mult), 'star', { speed: 6.5, color: css(lite(this.turq, 0.3)) })
        this.emit(mx, my, Math.round(12 * mult), 'spark', { speed: 10, color: css(lite(this.gold, 0.4)) })
        ;(this as unknown as { burstExtra(x: number, y: number, m: number): void }).burstExtra(mx, my, mult)
      }
      me.drawMotes(t, S, true)
      if (this.rareAt) this.drawRare(time, cb, ch)
      this.drawShowcase(time, cb); me.drawSummary(time, S, sl); me.drawParticles(dt); me.drawMotes(t, S, false)
      this.drawRings(dt, cb.x, cb.y, Lc)
      // the light that covered the screen fades away into the reward screen
      if (this.shown < 1) this.drawIris(1, 1 - ss(this.shown))
      return
    }

    // ---------------- the box screen: it drops in, waits, is tapped, and the light pours out ----------------
    this.cardBox = null
    this.gpose = this.phasePose(t)
    const p = this.gpose
    // the opener's extra knocks (tap 2, 3) as small kicks on top (the hero stage's springs)
    const kk = me.kick
    kk.sqv = (kk.sqv + -kk.sq * 0.3 * dt) * Math.pow(0.74, dt); kk.sq += kk.sqv * dt
    kk.rotv = (kk.rotv + -kk.rot * 0.25 * dt) * Math.pow(0.8, dt); kk.rot += kk.rotv * dt
    p.sq += kk.sq; p.rot += kk.rot

    // --- layout ---
    const A = this.gA
    // room for the idle jump (about 0.17 of the box) above the bow: the editor preview and the shelf thumbnail are short
    const base = this.compact ? Math.min(w, h * 0.9) * 0.98 : this.full ? Math.min(sl.w * 0.9, sl.h * 0.76) : Math.min(w * 0.92, h * 0.8)
    const tY = sl.y + sl.h * (this.compact ? 1.0 : 0.94) - (this.compact ? 0 : base * 0.01)
    const tX = sl.x + sl.w / 2
    if (!A.s || !dt) { A.s = base; A.x = tX; A.y = tY } else { const q = Math.min(1, 0.14 * dt); A.s += (base - A.s) * q; A.x += (tX - A.x) * q; A.y += (tY - A.y) * q }
    const S = (this.gS = A.s * this.zoom)
    this.ground = A.y - (this.zoom - 1) * A.s * 0.42
    ;(this as unknown as { S: number }).S = S
    // the drop: from above the screen, stretched as it falls; a squash and the bow's swing on landing
    if (this.enterAt > 0) {
      const en = (time - this.enterAt) / GIFT_DROP
      if (en < 1) { const top = (this.ground - sl.y) / S + 0.08; p.lift += (1 - en * en) * top; p.sq += 0.07 * en * (1 - en) * 4 * 0.5 }
      else { this.enterAt = 0; kk.sqv -= 0.14; this.landAt = t }
    }
    const M0 = this.boxM()
    const seam = this.G.seam.map(([x, y]) => ap(M0, x * S, y * S))
    let bi = 0; for (let i = 1; i < seam.length; i++) if (seam[i][1] > seam[bi][1]) bi = i
    const Apt = seam[0], Bpt = seam[bi], Cpt = seam[seam.length - 1]
    const mouth: [number, number] = [(Apt[0] + Cpt[0]) / 2, (Apt[1] + Bpt[1]) / 2]
    this.mouth = mouth
    this.rimY = Math.max(Apt[1], Bpt[1]) - S * 0.02

    // --- background ---
    if (!this.compact) {
      bd.clock = 2.4 * Math.sin((TAU * t) / GIFT_PERIOD)
      const charge = this.mode === 'idle' ? 0 : this.mode === 'charge' ? ss(e / 0.5) : 1
      bd.draw(ctx, w, h, 0, this.vt.room, this.T2, mix(Lc, this.gold, 0.4), A.x, mouth[1] - S * 0.1, S * 0.42, 0.45 + p.seam * 0.15 + 0.25 * charge, 1, low)
    }

    // --- light behind the box: halo; rays when light escapes the seams ---
    ctx.globalCompositeOperation = 'lighter'
    {
      const g = glow(mix(Lc, this.T2, 0.45)), Rr = S * (0.6 + 0.06 * p.heart)
      ctx.globalAlpha = this.compact ? 0.22 : 0.14 + 0.06 * p.seam
      if (g) ctx.drawImage(g, mouth[0] - Rr, mouth[1] - Rr * 0.95, Rr * 2, Rr * 2)
    }
    const rk = Math.min(1, 0.3 * p.seam * (this.mode === 'idle' ? 0.6 : 1))
    if (rk > 0.01 && !this.compact) {
      const Rr = Math.min(Math.max(w, h) * 0.85, S * 1.6)
      const wheels: [number, number, number, number, RGB][] = low ? [[14, 1, 1, 1, this.gold]] : [[14, 1, 1, 1, this.gold], [9, -1, 0.75, 2, Lc]]
      for (const [n, dir, a, seed, col] of wheels) {
        const sp = rays(mix(col, PAL.white, 0.1), n, seed)
        const ang = dir * ((TAU / n) * (t / GIFT_PERIOD) + (this.mode === 'idle' ? 0 : t * 0.25))
        ctx.save(); ctx.translate(mouth[0], mouth[1] - S * 0.04); ctx.rotate(ang); ctx.globalAlpha = Math.min(1, rk * a * 0.32)
        if (sp) ctx.drawImage(sp, -Rr, -Rr, Rr * 2, Rr * 2)
        ctx.restore()
      }
    }
    ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1

    // --- the contact shadow, and the ring that invites a tap ---
    {
      const up = Math.max(0, p.lift), a = Math.max(0, 1 - up * 3.2), sc = 1 - Math.min(0.5, up * 2.2), fr = S * 0.36
      const g = shadow(), gx = A.x + p.x * S, gy = this.ground
      if (g && a > 0.01) {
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
    me.drawMotes(t, S, true)

    // --- the box ---
    const lay = this.glayers()
    if (lay) this.drawGift(lay, M0, S)
    else {
      const g = glow(this.T2); ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.35
      if (g) ctx.drawImage(g, A.x - S * 0.4, this.ground - S * 0.7, S * 0.8, S * 0.8)
      ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1
    }
    // v2: as the light pours out, the box itself turns to light (warm gold, never white) before the circle swallows it
    if (lay && this.mode === 'iris' && !calmNow()) {
      const lk = ss(e / 0.3)
      if (lk > 0.01) {
        const Lg = this.G.layers, set = (m: M) => ctx.setTransform(dpr * m[0], dpr * m[1], dpr * m[2], dpr * m[3], dpr * m[4], dpr * m[5])
        ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.55 * lk
        set(M0); ctx.drawImage(lay.body, Lg.body[0] * S, Lg.body[1] * S, Lg.body[2] * S, Lg.body[3] * S)
        const LM = mul(M0, T(0, -p.peek * 0.012 * S)); set(LM); ctx.drawImage(lay.lid, Lg.lid[0] * S, Lg.lid[1] * S, Lg.lid[2] * S, Lg.lid[3] * S)
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1
      }
    }
    if (this.mode === 'charge' || this.mode === 'iris') this.drawGathers(t, S)

    // --- the light circle: it opens from the heart and covers the screen (gold inside, a turquoise edge; never white) ---
    if (this.mode === 'iris') {
      if (this.lastFx === 0) {
        this.lastFx = 1
        const [hx, hy] = this.irisC
        this.addRing(hx, hy, this.turq, 0.8, 0.9)
        this.emit(hx, hy, 14, 'glint', { speed: 5, color: css(lite(this.gold, 0.3)) }); this.emit(hx, hy, 10, 'star', { speed: 4, color: css(lite(this.turq, 0.3)) })
      }
      this.irisC = this.heartPt()
      this.drawIris(this.iris, 1)
    }
    me.drawCards(time, S, sl); me.drawSummary(time, S, sl); me.drawParticles(dt); me.drawMotes(t, S, false)
    this.drawRings(dt, mouth[0], mouth[1], Lc)
  }

  /** A rare reward's entrance (behind its card): the screen dims, sparks spiral into the middle while a gold ring closes in,
   *  then the card lands with a gold ring, stars, coins and gold confetti; while it shows, a gold light turns slowly behind it.
   *  No flash: the brand's gold and turquoise only. */
  private drawRare(now: number, cb: { x: number; y: number; w: number }, ch: number) {
    const { ctx, w, h } = this, re = (now - this.rareAt) / 1000, land = RARE_MS / 1000
    const card = this.rareCard
    // the entrance fades out with its card (the next card, the summary); a card that left before it landed never lands
    const leaving = !card ? 1 : card.out ? cl((now - card.out) / 380) : 0, fade = 1 - leaving
    if (leaving >= 1) { this.rareOff(); return }
    const sun = PAL.sun, far = Math.hypot(w, h) * 0.6
    // the veil (the brand's deepest ink): deeper while the light gathers, then a soft dim that keeps the card the brightest thing
    const veil = (re < land ? 0.55 * ss(re / 0.25) : 0.55 - 0.25 * ss((re - land) / 0.5)) * fade
    ctx.fillStyle = css(PAL.inkDeep, veil); ctx.fillRect(0, 0, w, h)
    ctx.globalCompositeOperation = 'lighter'
    if (re < land || (card?.out && !this.rareHit)) {
      const k = ss(re / land), R = far * (1 - k) + cb.w * 0.35
      ctx.strokeStyle = css(sun, 0.55 * ss(re / 0.2) * fade); ctx.lineWidth = Math.max(2, cb.w * 0.025)
      ctx.beginPath(); ctx.arc(cb.x, cb.y, R, 0, TAU); ctx.stroke()
      const tw = twinkle(lite(sun, 0.5))
      if (tw) for (let i = 0; i < 14; i++) {
        const q = cl(re / land - (i % 4) * 0.06), rr = far * (1 - ss(q)) * (0.55 + 0.45 * ((i * 7) % 5) / 4), a = (i * TAU) / 14 + re * 3.2
        const s2 = cb.w * (0.03 + 0.03 * q)
        ctx.globalAlpha = 0.9 * ss(re / 0.15) * fade; ctx.drawImage(tw, cb.x + Math.cos(a) * rr - s2, cb.y + Math.sin(a) * rr - s2, s2 * 2, s2 * 2)
      }
      const g = glow(mix(sun, this.turq, 0.25)), Rg = cb.w * (0.2 + 0.7 * k)
      ctx.globalAlpha = (0.25 + 0.45 * k) * fade; if (g) ctx.drawImage(g, cb.x - Rg, cb.y - Rg, Rg * 2, Rg * 2)
    } else {
      if (!this.rareHit) {
        // it lands: gold and turquoise rings, stars, coins and confetti (no flash: the rings stay under the stage's caps)
        this.rareHit = true
        this.addRing(cb.x, cb.y, sun, 1.6, 1.4); this.addRing(cb.x, cb.y, this.turq, 1.0, 0.9)
        this.emit(cb.x, cb.y - ch * 0.2, 22, 'star', { speed: 8, color: css(lite(sun, 0.25)) })
        this.emit(cb.x, cb.y - ch * 0.2, 12, 'spark', { speed: 10, color: css(lite(sun, 0.4)) })
        this.emit(cb.x, cb.y - ch * 0.4, 40, 'confetti', { speed: 11, up: 3 })
        this.emit(cb.x, cb.y, 16, 'coin', { speed: 7, up: 2, color: css(sun) })
      }
      // a slow gold light behind the card while it shows
      const sp = rays(lite(sun, 0.1), 12, 5), Rw = Math.max(w, h) * 0.75
      if (sp) { ctx.save(); ctx.translate(cb.x, cb.y); ctx.rotate(now / 1000 * 0.35); ctx.globalAlpha = 0.28 * fade * ss((re - land) / 0.3); ctx.drawImage(sp, -Rw, -Rw, Rw * 2, Rw * 2); ctx.restore() }
      const g = glow(sun), Rg = cb.w * (1.05 + 0.05 * Math.sin(now / 300))
      ctx.globalAlpha = 0.4 * fade; if (g) ctx.drawImage(g, cb.x - Rg, cb.y - Rg, Rg * 2, Rg * 2)
    }
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'
  }

  /** v2: each reward gets the whole stage, like a game's reward screen (no white card): its own colour washes the room, a big
   *  title on top, the reward's emblem large in the middle, popping in with a squash and stretch, and its amount or name big
   *  under it (points count up). The next reward swipes it away. Reduced motion: no stretch and no swipe, a calm fade. */
  private drawShowcase(now: number, cb: { x: number; y: number; w: number }) {
    const { ctx, w, h } = this, me = this as unknown as { cards: { r: RevealItem; at: number; out: number; full: boolean; s: number; y: number; rare?: boolean; calm?: boolean }[] }
    const FONT = canvasFont(), W = cb.w
    for (let i = me.cards.length - 1; i >= 0; i--) {
      const c = me.cards[i], e = (now - c.at) / 1000
      if (e < 0) { if (c.out) me.cards.splice(i, 1); continue }
      const calm = !!c.calm || calmNow()
      // a new reward slides in from the side the last one left to; the last one swipes away fast (they never sit on each other)
      const after = me.cards.some((o2) => o2 !== c && o2.out && o2.at < c.at)
      let a = calm ? cl(e / 0.5) : cl((e - (after ? 0.08 : 0)) * 6), dx = calm || !after ? 0 : (1 - ss(e / 0.3)) * w * 0.55
      if (c.out) { const o = (now - c.out) / 240; if (o >= 1) { me.cards.splice(i, 1); continue } a *= calm ? 1 - o : (1 - o) ** 2; if (!calm) dx = -Math.pow(o, 1.5) * w * 0.9 }
      const col = this.kindColor(c.r), x = cb.x + dx, y = cb.y
      // the room takes the reward's colour (a wash behind everything of this reward)
      ctx.globalCompositeOperation = 'lighter'
      const g = glow(col), Rr = Math.max(w, h) * 0.75
      ctx.globalAlpha = 0.32 * a; if (g) ctx.drawImage(g, x - Rr, y - Rr, Rr * 2, Rr * 2)
      const sp = rays(col, 14, 7), Rw = Math.max(w, h) * 0.8
      if (sp) { ctx.save(); ctx.translate(x, y - W * 0.05); ctx.rotate(calm ? 0 : now / 1000 * 0.18); ctx.globalAlpha = 0.14 * a; ctx.drawImage(sp, -Rw, -Rw, Rw * 2, Rw * 2); ctx.restore() }
      if (c.rare) {
        // a rare reward owns the room: a second wheel of violet light turning the other way, and a warm gold halo
        const sv = rays(PAL.chestViolet, 9, 11)
        if (sv) { ctx.save(); ctx.translate(x, y - W * 0.1); ctx.rotate(calm ? 0 : -now / 1000 * 0.26); ctx.globalAlpha = 0.16 * a; ctx.drawImage(sv, -Rw, -Rw, Rw * 2, Rw * 2); ctx.restore() }
        const gh = glow(lite(PAL.sun, 0.2)), Rh = W * (1.1 + (calm ? 0 : 0.06 * Math.sin(now / 260)))
        ctx.globalAlpha = 0.45 * a; if (gh) ctx.drawImage(gh, x - Rh, y - W * 0.1 - Rh, Rh * 2, Rh * 2)
      }
      ctx.globalCompositeOperation = 'source-over'
      // the pop: thin and tall, then wide and short, then settled (a squash and stretch), with a small overshoot in size
      let sx = 1, sy = 1, sc = 1
      if (!calm && !c.full) {
        const k = e / 0.42
        if (k < 1) {
          const sq = Math.sin(Math.PI * Math.min(1, k * 1.25)) * (1 - k) ** 0.6
          sx = 1 - 0.38 * sq * (k < 0.35 ? 1 : -0.6); sy = 1 + 0.32 * sq * (k < 0.35 ? 1 : -0.7)
          sc = 1.0 + 0.18 * Math.sin(Math.PI * Math.min(1, k)) * (1 - k) - 0.6 * (1 - ss(k * 2.2))
        }
      }
      // keep the card's own spring state in step (the opener and the tests read it: 1 = in place)
      c.s = Math.max(0.05, sc); c.y = 1
      const [big0, small] = showText(c.r)
      let big = big0
      if (c.r.kind === 'points') { const q = c.full ? 1 : cl((e - 0.3) / (BM.countUp / 1000)); big = `+${Math.round(c.r.amount * (1 - Math.pow(1 - q, 3)))}` }
      ctx.save(); ctx.globalAlpha = a
      // the title on top (what it is)
      this.gameText(small, x, y - W * (c.rare ? 0.82 : 0.7), W * 0.16, W * 0.9, lite(col, 0.75), FONT, 'rtl')
      // the emblem, large, in a soft light of its colour
      const wide = w > h * 1.2, ER = W * (c.rare ? 0.38 : wide ? 0.37 : 0.33), ey = y - W * 0.1 + (c.rare && !calm ? Math.sin(now / 520) * W * 0.012 : 0)
      ctx.globalCompositeOperation = 'lighter'; const eg = glow(lite(col, 0.2)), Re = ER * 2.1
      ctx.globalAlpha = a * 0.55; if (eg) ctx.drawImage(eg, x - Re, ey - Re, Re * 2, Re * 2)
      ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = a
      ctx.save(); ctx.translate(x, ey + ER); ctx.scale(sx * Math.max(0.05, sc), sy * Math.max(0.05, sc)); ctx.translate(0, -ER)
      this.gameEmblem(c.r, ER, col)
      // a rare reward: a sweep of light crosses it every 1.8 s
      if (c.rare && !calm) {
        const ph = ((now / 1000 - c.at / 1000) % 1.8) / 0.6
        if (ph < 1) {
          ctx.save(); ctx.beginPath(); ctx.arc(0, 0, ER * 1.12, 0, TAU); ctx.clip(); ctx.globalCompositeOperation = 'lighter'
          const sx0 = -ER * 1.6 + ph * ER * 3.2, sg = ctx.createLinearGradient(sx0 - ER * 0.35, -ER, sx0 + ER * 0.35, ER)
          sg.addColorStop(0, 'rgba(255,240,200,0)'); sg.addColorStop(0.5, 'rgba(255,240,200,0.45)'); sg.addColorStop(1, 'rgba(255,240,200,0)')
          ctx.fillStyle = sg; ctx.fillRect(-ER * 1.3, -ER * 1.3, ER * 2.6, ER * 2.6); ctx.restore()
        }
      }
      ctx.restore()
      // a rare reward: gold stars keep rising around it
      if (c.rare && !calm && e > 0.2 && Math.random() < 0.3 && this.quality !== 'low') this.emit(x + (Math.random() - 0.5) * ER * 2.4, ey + ER * 0.6, 1, 'star', { speed: 2.2, up: 2, color: css(lite(PAL.sun, 0.3)) })
      // twinkles around it while it is new
      if (!calm && e < 1.6) {
        const tw = twinkle(lite(col, 0.6))
        if (tw) for (let j = 0; j < 7; j++) {
          const ph = ((e * 0.9 + hash(j + 7)) % 1), an = hash(j + 31) * TAU, rr = ER * (1.25 + 0.35 * hash(j + 3)), s2 = ER * 0.12 * Math.sin(Math.PI * ph)
          ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = a * 0.9; ctx.drawImage(tw, x + Math.cos(an) * rr - s2, ey + Math.sin(an) * rr - s2, s2 * 2, s2 * 2)
        }
        ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = a
      }
      // the amount or the name, big, under it
      const isPts = c.r.kind === 'points'
      this.gameText(big, x, y + W * 0.46, W * (isPts ? 0.26 : big.length > 12 ? 0.13 : 0.17), W * 1.05, isPts ? col : lite(col, 0.6), FONT, isPts ? 'ltr' : 'rtl')
      if (c.rare) {
        // the "פרס נדיר" banner: a gold pill with an ink outline and the words in ink
        const by = y - W * 0.6, bh = W * 0.13
        ctx.font = `900 ${bh * 0.58}px ${FONT}`; const bw = (ctx.measureText?.('פרס נדיר')?.width ?? W * 0.4) + bh * 1.1
        ctx.fillStyle = css(PAL.inkDeep); ctx.beginPath(); ctx.roundRect?.(x - bw / 2, by - bh / 2 + bh * 0.1, bw, bh, bh / 2); ctx.fill()
        const pg = ctx.createLinearGradient(0, by - bh / 2, 0, by + bh / 2); pg.addColorStop(0, css(lite(PAL.sun, 0.55))); pg.addColorStop(1, css(mix(PAL.sun, PAL.irisAmber, 0.4)))
        ctx.fillStyle = pg; ctx.strokeStyle = css(PAL.inkDeep); ctx.lineWidth = Math.max(2, bh * 0.1)
        ctx.beginPath(); ctx.roundRect?.(x - bw / 2, by - bh / 2, bw, bh, bh / 2); ctx.fill(); ctx.stroke()
        ctx.fillStyle = css(PAL.inkDeep); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.direction = 'rtl'; ctx.fillText('פרס נדיר', x, by + bh * 0.03); ctx.direction = 'inherit'
      }
      ctx.restore()
      if (isPts && !c.full && !calm && e > 0.3 && e < 0.3 + BM.countUp / 1000 && Math.random() < 0.35) this.emit(x + (Math.random() - 0.5) * W * 0.5, y + W * 0.3, 1, 'glint', { speed: 1.5, color: css(lite(col, 0.6)) })
    }
  }
  /** A chunky game medal at (0, 0): a soft shadow under it, a thick ink outline, a bevelled metal rim in the reward's colour
   *  (light from the top), the reward's own disc and icon inside (stage.ts emblem), and a glossy highlight. */
  private gameEmblem(r: RevealItem, R: number, col: RGB) {
    const ctx = this.ctx, ink = PAL.inkDeep
    const k = rewardArtOf(r), im = k ? art[k] : undefined
    if (im) {
      // the illustration: its own outline and light; a soft shadow under it, and a badge's icon on the shield
      ctx.save(); ctx.fillStyle = css(ink, 0.35); ctx.beginPath(); ctx.ellipse(0, R * 1.12, R * 0.9, R * 0.15, 0, 0, TAU); ctx.fill(); ctx.restore()
      const sz = R * 2.5
      ctx.drawImage(im, -sz / 2, -sz / 2, sz, sz)
      if (r.kind === 'badge') {
        ctx.font = `${R * 0.8}px "Noto Color Emoji", "Apple Color Emoji", "Segoe UI Emoji", sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
        ctx.save(); ctx.shadowColor = 'rgba(8,9,14,0.45)'; ctx.shadowBlur = R * 0.12; ctx.shadowOffsetY = R * 0.05
        ctx.fillText((r as { icon?: string }).icon || '🏅', 0, R * 0.02); ctx.restore()
      }
      return
    }
    // the shadow on the floor of light
    ctx.save(); ctx.fillStyle = css(ink, 0.35); ctx.beginPath(); ctx.ellipse(0, R * 1.08, R * 0.8, R * 0.14, 0, 0, TAU); ctx.fill(); ctx.restore()
    // a hard ink drop under the medal (the game look: no blur)
    ctx.fillStyle = css(ink); ctx.beginPath(); ctx.arc(0, R * 0.08, R * 1.06, 0, TAU); ctx.fill()
    ctx.beginPath(); ctx.arc(0, 0, R * 1.06, 0, TAU); ctx.fill()
    // the bevelled rim: bright at the top, deep at the bottom
    const rim = ctx.createLinearGradient(0, -R, 0, R)
    rim.addColorStop(0, css(lite(col, 0.7))); rim.addColorStop(0.45, css(lite(col, 0.15))); rim.addColorStop(1, css(mix(col, ink, 0.55)))
    ctx.fillStyle = rim; ctx.beginPath(); ctx.arc(0, 0, R, 0, TAU); ctx.fill()
    // the inner face and icon
    emblem(ctx, r, 0, R * 0.02, R * 0.8, col, ink)
    // gloss: a soft white sweep on the upper left
    ctx.save(); ctx.beginPath(); ctx.arc(0, 0, R * 0.98, 0, TAU); ctx.clip()
    const gl = ctx.createLinearGradient(-R, -R, R * 0.2, R * 0.2)
    gl.addColorStop(0, 'rgba(255,255,255,0.55)'); gl.addColorStop(0.45, 'rgba(255,255,255,0.12)'); gl.addColorStop(0.5, 'rgba(255,255,255,0)')
    ctx.fillStyle = gl; ctx.beginPath(); ctx.ellipse(-R * 0.25, -R * 0.35, R * 0.85, R * 0.55, -0.5, 0, TAU); ctx.fill()
    ctx.restore()
  }
  /** Bold game type in Polin Black: a hard ink shadow, a thick ink outline, a fill with a light top (or the colour); shrinks to fit maxW. */
  private gameText(s: string, x: number, y: number, size: number, maxW: number, fill: RGB, FONT: string, dir: CanvasDirection) {
    const ctx = this.ctx
    let fs = size
    ctx.font = `900 ${fs}px ${FONT}`
    while ((ctx.measureText?.(s)?.width ?? 0) > maxW && fs > size * 0.45) { fs *= 0.92; ctx.font = `900 ${fs}px ${FONT}` }
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.direction = dir; ctx.lineJoin = 'round'; ctx.miterLimit = 2
    const ink = css(PAL.inkDeep)
    // hard drop shadow, then the outline, then the fill (white at the top melting into the colour)
    ctx.lineWidth = fs * 0.22; ctx.strokeStyle = ink; ctx.strokeText(s, x, y + fs * 0.09); ctx.fillStyle = ink; ctx.fillText(s, x, y + fs * 0.09)
    ctx.strokeText(s, x, y)
    const g = ctx.createLinearGradient(0, y - fs * 0.45, 0, y + fs * 0.45)
    g.addColorStop(0, css(lite(fill, 0.85))); g.addColorStop(0.5, css(lite(fill, 0.3))); g.addColorStop(1, css(fill))
    ctx.fillStyle = g; ctx.fillText(s, x, y)
    ctx.direction = 'inherit'
  }
  /** v2 summary: the same game medals (illustrations) as the reward screen, in an arc over the open box, popping in one by one. */
  protected override drawSummary(now: number, S: number, sl: Slot) {
    const n = this.sum.length
    if (!n) return
    const ctx = this.ctx, Lc = mix(this.light(), this.T2, 0.35), R0 = S * (n > 4 ? 0.075 : 0.095), [mx, my] = this.mouth
    const spread = Math.min(1.25, 0.42 * (n - 1)), calm = calmNow()
    for (let i = 0; i < n; i++) {
      const it = this.sum[i], e = (now - it.at) / 1000
      if (e < 0) continue
      const k = Math.min(1, e / 0.42), pop = calm || k >= 1 ? 1 : 1 + Math.sin(k * Math.PI) * 0.3 - (1 - k) * (1 - k)
      const th = n === 1 ? 0 : -spread / 2 + (spread * i) / (n - 1)
      const x = mx + Math.sin(th) * S * 0.48, y = Math.max(sl.y + R0 * 1.25, my - S * 0.42) + (1 - Math.cos(th)) * S * 0.33 + (calm ? 0 : Math.sin(now / 520 + i) * S * 0.009)
      ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = Math.min(1, e * 4) * 0.5
      const g = glow(Lc); if (g) ctx.drawImage(g, x - R0 * 2.2, y - R0 * 2.2, R0 * 4.4, R0 * 4.4)
      ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = Math.min(1, e * 4)
      ctx.save(); ctx.translate(x, y); ctx.scale(Math.max(0.01, pop), Math.max(0.01, pop))
      this.gameEmblem(it.r, R0, this.kindColor(it.r))
      if (this.markRare && isRare(it.r)) { ctx.lineWidth = Math.max(2, R0 * 0.14); ctx.strokeStyle = css(PAL.sun); ctx.beginPath(); ctx.arc(0, 0, R0 * 1.08, 0, TAU); ctx.stroke() }
      ctx.restore()
      if (!calm && e < 0.05) this.emit(x, y, 6, 'glint', { speed: 2.4, color: '#ffffff' })
    }
    ctx.globalAlpha = 1
  }
  /** Each kind of reward has its own colour (the brand's): points turquoise, a prize or a badge gold, a code violet, a greeting coral, the rest the type's light. */
  private kindColor(r: RevealItem): RGB {
    switch (r.kind) {
      case 'points': return this.turq
      case 'prize': case 'badge': return PAL.sun
      case 'code': return PAL.chestViolet
      case 'greeting': return PAL.coral
      default: return mix(this.turq, this.gold, 0.5)
    }
  }

  /** v2: the heart charges. Each tap's ring of light closes in on the heart (0.45 s) and the heart answers with a soft pop;
   *  the rings get a little wider and brighter with each tap. Reduced motion: none (the heart's glow alone shows the charge). */
  private drawGathers(t: number, S: number) {
    if (!this.gathers.length || calmNow()) return
    const { ctx, dpr } = this
    const [hx, hy] = this.heartPt()
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.globalCompositeOperation = 'lighter'
    for (let i = this.gathers.length - 1; i >= 0; i--) {
      const gth = this.gathers[i], e = t - gth.at, D = 0.45
      if (e > D + 0.35) { this.gathers.splice(i, 1); continue }
      if (e < 0) continue
      const k = ss(e / D), L = gth.L
      if (e < D) {
        // the ring closes in (ease-in: slow at first, fast at the end)
        const r = S * (0.4 + 0.07 * L) * (1 - Math.pow(e / D, 1.7)) + S * 0.05, fadeIn = ss(e / 0.08)
        // a soft wide glow under a thin bright line: light, not a drawn outline
        ctx.strokeStyle = css(this.turq); ctx.globalAlpha = (0.07 + 0.03 * L) * fadeIn
        ctx.lineWidth = S * (0.05 + 0.015 * L) * (0.5 + 0.5 * k); ctx.beginPath(); ctx.arc(hx, hy, r, 0, TAU); ctx.stroke()
        ctx.strokeStyle = css(lite(this.turq, 0.5)); ctx.globalAlpha = (0.18 + 0.08 * L) * fadeIn * (0.4 + 0.6 * k)
        ctx.lineWidth = Math.max(1, S * (0.004 + 0.002 * L)); ctx.beginPath(); ctx.arc(hx, hy, r, 0, TAU); ctx.stroke()
        // sparks riding it inwards
        const tw = twinkle(lite(this.turq, 0.6))
        if (tw) for (let j = 0; j < 6 + 2 * L; j++) {
          const a = (j / (6 + 2 * L)) * TAU + hash(j + L * 13) * 0.6 + e * 2.2, s2 = S * (0.012 + 0.006 * k)
          ctx.globalAlpha = 0.85 * ss(e / 0.1); ctx.drawImage(tw, hx + Math.cos(a) * r - s2, hy + Math.sin(a) * r - s2, s2 * 2, s2 * 2)
        }
      } else {
        // the heart's pop when the ring arrives
        const q = (e - D) / 0.35, g = glow(lite(this.turq, 0.2)), Rr = S * (0.08 + 0.1 * q) * (1 + 0.25 * L)
        ctx.globalAlpha = (0.55 + 0.12 * L) * (1 - q) ** 2; if (g) ctx.drawImage(g, hx - Rr, hy - Rr, Rr * 2, Rr * 2)
      }
    }
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'
  }

  /** A heart path centred on (x, y), w wide (the brand's heart, drawn for the light circle's centre). */
  private heartPath(x: number, y: number, w: number) {
    const c = this.ctx, s = w / 2
    c.beginPath()
    c.moveTo(x, y + s * 0.95)
    c.bezierCurveTo(x - s * 1.25, y + s * 0.05, x - s * 0.95, y - s * 0.95, x, y - s * 0.38)
    c.bezierCurveTo(x + s * 0.95, y - s * 0.95, x + s * 1.25, y + s * 0.05, x, y + s * 0.95)
    c.closePath()
  }

  /** The circle of light from the heart: k 0..1 of its growth (1 covers the screen), a its opacity. */
  private drawIris(k: number, a: number) {
    if (a <= 0.003 || k <= 0) return
    const { ctx, w, h, dpr } = this
    const [cx, cy] = this.irisC
    const far = Math.max(Math.hypot(cx, cy), Math.hypot(w - cx, cy), Math.hypot(cx, h - cy), Math.hypot(w - cx, h - cy)) * 1.04
    const ek = k >= 1 ? 1 : Math.pow(k, 1.6)
    const r = Math.max(2, far * ek * 1.12)
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    // the fill: warm gold at the heart, deeper gold, the turquoise edge. Gold for every type (the owner approved a gold circle;
    // a silver type's pale metal would make it near white): the type's metal only tints it a little
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r), gold = mix(PAL.giftGold, this.gold, 0.35)
    const cream = mix(gold, PAL.irisCream, 0.55), deep = mix(gold, PAL.irisAmber, 0.35), tq = lite(this.turq, 0.15)
    g.addColorStop(0, css(cream)); g.addColorStop(0.55, css(mix(gold, cream, 0.3))); g.addColorStop(0.84, css(deep)); g.addColorStop(0.95, css(mix(deep, tq, 0.7))); g.addColorStop(1, css(tq))
    ctx.globalAlpha = a; ctx.fillStyle = g
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU); ctx.fill()
    // v2: the inside is alive (no flat moment): slow turning beams of deeper amber and soft light, streaks of light that
    // stream out of the heart (we fly into it), and the heart itself that grows and lets go. Gold only, never white; no flash.
    if (!calmNow()) {
      const tt = this.clock - this.irisAt, low = this.quality === 'low'
      ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU); ctx.clip()
      const Rw = far * 1.15
      const beams: [number, number, number, RGB, GlobalCompositeOperation][] = low
        ? [[12, 1, 0.22, mix(deep, PAL.irisAmber, 0.4), 'source-over']]
        : [[12, 1, 0.22, mix(deep, PAL.irisAmber, 0.4), 'source-over'], [18, -1, 0.1, lite(cream, 0.08), 'lighter']]
      for (const [n, dir, al, col, op] of beams) {
        const sp = rays(col, n, n)
        if (!sp) continue
        ctx.globalCompositeOperation = op; ctx.globalAlpha = a * al * ss(tt / 0.25)
        ctx.save(); ctx.translate(cx, cy); ctx.rotate(dir * (0.35 * tt + 0.12 * this.clock)); ctx.drawImage(sp, -Rw, -Rw, Rw * 2, Rw * 2); ctx.restore()
      }
      // streaks: each one is born near the heart and rushes out, longer as it speeds up (a fixed set, so the render is repeatable)
      ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'round'
      const N = low ? 14 : 30, life = 0.55
      for (let i = 0; i < N; i++) {
        const ph = ((tt + hash(i) * life) % life) / life
        const th = hash(i + 101) * TAU, v = Math.pow(ph, 2.2)
        const r0 = far * (0.04 + 0.9 * v), r1 = r0 + far * (0.04 + 0.22 * v)
        const col = i % 3 === 0 ? lite(this.turq, 0.45) : lite(cream, 0.15)
        ctx.strokeStyle = css(col); ctx.globalAlpha = a * 0.55 * Math.sin(Math.PI * ph) * ss(tt / 0.15)
        ctx.lineWidth = Math.max(1, Math.min(w, h) * (0.003 + 0.006 * v))
        ctx.beginPath(); ctx.moveTo(cx + Math.cos(th) * r0, cy + Math.sin(th) * r0); ctx.lineTo(cx + Math.cos(th) * r1, cy + Math.sin(th) * r1); ctx.stroke()
      }
      // the heart at the centre grows and lets go as we pass through it
      const hk = cl(tt / 0.7), hw = Math.min(w, h) * (0.1 + 1.6 * Math.pow(hk, 2.4))
      ctx.globalCompositeOperation = 'lighter'
      const hg = glow(lite(this.turq, 0.25))
      ctx.globalAlpha = a * 0.35 * (1 - hk); if (hg) ctx.drawImage(hg, cx - hw, cy - hw, hw * 2, hw * 2)
      ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = a * 0.5 * (1 - hk) ** 1.4; ctx.fillStyle = css(lite(this.turq, 0.4)); this.heartPath(cx, cy, hw); ctx.fill()
      ctx.restore()
      ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = a
    }
    // the bright turquoise rim and its glow, while it is still on the screen
    if (k < 1 && r < far * 1.1) {
      ctx.globalCompositeOperation = 'lighter'
      ctx.strokeStyle = css(lite(this.turq, 0.45)); ctx.lineWidth = Math.max(2, Math.min(w, h) * 0.012); ctx.globalAlpha = a * 0.7
      ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU); ctx.stroke()
      ctx.lineWidth = Math.max(6, Math.min(w, h) * 0.05); ctx.globalAlpha = a * 0.16
      ctx.beginPath(); ctx.arc(cx, cy, r * 1.01, 0, TAU); ctx.stroke()
      ctx.globalCompositeOperation = 'source-over'
      // sparkles riding the edge
      if (this.quality !== 'low') for (let i = 0; i < 3; i++) {
        const th = Math.random() * TAU, x = cx + Math.cos(th) * r, y = cy + Math.sin(th) * r
        if (x > 0 && x < w && y > 0 && y < h) this.emit(x, y, 1, 'glint', { speed: 2, color: css(lite(this.turq, 0.6)) })
      }
    }
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'
  }

  /** Shockwave rings and the flash (the hero stage's caps: tinted, ≤ 0.4 here). */
  private drawRings(dt: number, fx: number, fy: number, Lc: RGB) {
    const { ctx, w, h } = this
    const me = this as unknown as { rings: { r: number; v: number; a: number; rgb: RGB; w: number; x: number; y: number }[] }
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
      const Rr = Math.max(w, h) * 0.7, g = glow(mix(this.gold, Lc, 0.4))
      ctx.globalAlpha = Math.min(0.4, this.flash)
      if (g) ctx.drawImage(g, fx - Rr, fy - Rr, Rr * 2, Rr * 2)
    }
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'
  }

  /** The ribbon band split at the seam: the part below on the body (M = the body's matrix), the part above on the lid (M = the lid's matrix). */
  private drawBand(lay: GiftLayers, M: M, S: number, below: boolean) {
    const ctx = this.ctx, dpr = this.dpr, Lg = this.G.layers
    ctx.setTransform(dpr * M[0], dpr * M[1], dpr * M[2], dpr * M[3], dpr * M[4], dpr * M[5])
    // the part above overlaps the seam by 1.5 px (no hairline gap between the two halves)
    const sp = this.G.seam, o = below ? 0 : 1.5, far = below ? 3 * S : -2 * S
    ctx.save(); ctx.beginPath(); ctx.moveTo(-S, sp[0][1] * S + o); for (const [x, y] of sp) ctx.lineTo(x * S, y * S + o)
    ctx.lineTo(2 * S, sp[sp.length - 1][1] * S + o); ctx.lineTo(2 * S, far); ctx.lineTo(-S, far); ctx.closePath(); ctx.clip()
    ctx.drawImage(lay.band, Lg.band[0] * S, Lg.band[1] * S, Lg.band[2] * S, Lg.band[3] * S)
    ctx.restore()
  }

  /** The gift: body, the ribbon below the seam, the light at the seams, the lid (it lifts a hair) with the ribbon above the seam, the heart (it pulses, over both), the bow. */
  private drawGift(lay: GiftLayers, M0: M, S: number) {
    const ctx = this.ctx, dpr = this.dpr, p = this.gpose, Lg = this.G.layers
    const set = (m: M) => ctx.setTransform(dpr * m[0], dpr * m[1], dpr * m[2], dpr * m[3], dpr * m[4], dpr * m[5])
    const img = (im: Img, l: readonly number[]) => ctx.drawImage(im, l[0] * S, l[1] * S, l[2] * S, l[3] * S)
    set(M0); img(lay.body, Lg.body)
    this.drawBand(lay, M0, S, true)
    // the light that escapes under the lid
    const seamK = Math.min(1.8, p.seam)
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
    // the lid lifts a hair while light escapes; the ribbon on the lid travels with it
    const LM = mul(M0, T(0, -p.peek * 0.012 * S))
    set(LM); img(lay.lid, Lg.lid)
    this.drawBand(lay, LM, S, false)
    // the heart (on the front, over the body and the lid's edge)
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
    // the bow: follows the box (and the lid) with its own bounce
    {
      const [kx, ky] = [this.G.knot[0] * S, this.G.knot[1] * S], bs = 1 + p.bowSq
      set(mul(LM, mul(mul(mul(T(kx, ky), R(p.bowRot)), Sc(1 - 0.35 * p.bowSq, bs)), T(-kx, -ky)))); img(lay.bow, Lg.bow)
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    void hash
  }
}

/** Shelf / preview still frames use the same stage; nothing extra. */
export type { RevealItem }
