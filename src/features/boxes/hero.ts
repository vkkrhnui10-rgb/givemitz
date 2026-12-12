/**
 * The hero box (ws-herobox): the owner's own chest image, split into layers (scripts/boxes-hero-prep.py) and animated with
 * Canvas 2D transforms. Nothing of the chest is redrawn: body, lid, lock gem and bow are the owner's pixels; light, rays,
 * particles, the lid's inner side and the prize are drawn on top.
 *
 * Idle ("ready"): a deterministic loop of HERO_PERIOD seconds (`heroIdle(t)` is a pure function of t mod the period, so the
 * loop has no jump): it floats above its shadow, shakes as if something is inside, the lid lifts a little and drops back
 * with light escaping from the seam, the lock crystal pulses, sparkles drift up, and it hops with squash and stretch.
 * Tap: every channel switches to springs that START from the pose on screen (no reset jump): it compresses, shakes harder,
 * the light in the seams grows; then the lock gem pops off and spins away under gravity, the lid bursts open around its back
 * hinge (2D transform + skew, an underdamped spring for the overshoot) with rays, stars and confetti, and the server's
 * rewards rise out of the box as glowing cards (text drawn from the data, never baked). Flashes: tinted, ≤ 0.5, ≤ 3 a second.
 */
import type { RevealItem } from '../../api/boxes'
import { css, dark, lite, mix, type RGB } from './geo'
import { glow, rays, ring as ringSprite, twinkle, type Img } from './fx'
import { Backdrop } from './backdrop'
import { HERO } from './heroManifest'
import { BOX_MOTION, TIERS, cardText, emblem, itemWeight, type Slot, type StageState, type Tier } from './stage'
import type { BoxStage } from './renderer'
import { CARD_RADIUS, PAL, canvasFont } from './palette'
import type { BoxDesign } from '../../api/boxes'
import { heroVariant, mapColor, LAC_CENTER, type HeroVariant } from './variants'
import { prepareTint, tintedLayers } from './tint'
// the render script (scripts/boxes-render.mjs) bundles this module; it needs the types too
export { heroVariant } from './variants'
export { prepareTint } from './tint'

// ---------- layers (set by heroAssets.ts in the browser, by the render script in node) ----------
export type HeroSize = 640 | 1024
export interface HeroLayers { body: Img; lid: Img; gem: Img; bow: Img }
const sets: Partial<Record<HeroSize, HeroLayers>> = {}
const waiting = new Set<() => void>()
let loader: ((size: HeroSize) => Promise<void>) | null = null
export function setHeroLayers(size: HeroSize, l: HeroLayers) { sets[size] = l; for (const f of [...waiting]) f() }
export function setHeroLoader(fn: ((size: HeroSize) => Promise<void>) | null) { loader = fn }
export const heroLayers = (size: HeroSize) => sets[size] ?? null
/** Resolves when the layers of `size` are there (at once when there is nothing to load, e.g. tests). */
export function heroReady(size: HeroSize = 640): Promise<void> {
  if (sets[size] || !loader) return Promise.resolve()
  return loader(size).catch(() => undefined)
}

// ---------- the idle loop (pure) ----------
export const HERO_PERIOD = 6
export const HERO_MOTION = { autoStep: 420, minStep: 160, windup: 320, burst: 640, finalPause: 380 } as const
const TAU = Math.PI * 2
const cl = (x: number) => Math.max(0, Math.min(1, x))
const ss = (x: number) => { x = cl(x); return x * x * (3 - 2 * x) }
/** A smooth bump on (a, b), zero outside: sin² window. */
const win = (u: number, a: number, b: number) => (u <= a || u >= b ? 0 : Math.sin((Math.PI * (u - a)) / (b - a)) ** 2)
const KEYS = ['lift', 'x', 'rot', 'sq', 'lid', 'peek', 'seam', 'crystal', 'rays', 'bow', 'glowIn'] as const
type K = (typeof KEYS)[number]
export type HeroPose = Record<K, number>

/**
 * The idle pose at time t (seconds). Units: lift/x in box heights, rot in radians, sq > 0 stretches (squash < 0),
 * lid 0..1 open, peek 0..1 the small lid lift, seam/crystal/rays/glowIn light 0..1+, bow the ribbon's bounce.
 */
export function heroIdle(t: number): HeroPose {
  const P = HERO_PERIOD, u = ((t % P) + P) % P
  let lift = 0.03 + 0.016 * Math.sin((TAU * u) / 3)
  let sq = 0.006 * Math.sin((TAU * u) / 3 + 1.2)
  let bow = 0.012 * Math.sin((TAU * u) / 3 + 0.5)
  // something inside: it shakes side to side (0.9–1.75 s)
  const sh = win(u, 0.9, 1.75), sp = (u - 0.9) / 0.85
  const rot = 0.045 * sh * Math.sin(TAU * 4.5 * sp)
  const x = 0.012 * sh * Math.sin(TAU * 4.5 * sp + 0.8)
  // the lid lifts a little, holds, drops back with a small bounce (2.25–3.15 s); light escapes from the seam
  let peek = 0
  if (u > 2.25 && u < 3.15) {
    const v = (u - 2.25) / 0.9
    peek = v < 0.25 ? ss(v / 0.25) : v < 0.5 ? 1 : v < 0.68 ? 1 - ((v - 0.5) / 0.18) ** 2 : 0.22 * Math.sin((Math.PI * (v - 0.68)) / 0.32) * (1 - (v - 0.68) / 0.32)
  }
  const pe = win(u, 2.2, 3.25)
  const seam = 0.16 + 0.45 * sh + 0.95 * pe
  const rayK = 0.75 * pe + 0.18 * sh
  // the lock crystal pulses (4 beats per loop)
  const crystal = 0.3 + 0.7 * Math.sin((Math.PI * u) / 1.5) ** 6
  // a small hop (4.0–5.2 s): crouch, jump (stretch), land (squash and wobble), the bow bounces after the landing
  let hop = 0
  if (u > 4 && u < 4.2) sq -= 0.07 * ss((u - 4) / 0.2)
  else if (u >= 4.2 && u < 4.66) {
    const v = (u - 4.2) / 0.46
    hop = 0.11 * 4 * v * (1 - v)
    sq += -0.07 * (1 - ss(v * 5)) + 0.06 * ss(v * 5) * (1 - v) ** 2
    bow -= 0.03 * Math.sin(Math.PI * v)
  } else if (u >= 4.66 && u < 5.2) {
    const w = (u - 4.66) / 0.54
    sq -= 0.085 * Math.sin(3 * Math.PI * w) * (1 - w) ** 2
    bow += 0.07 * Math.sin(4 * Math.PI * w) * (1 - w) ** 2
  }
  lift += hop
  return { lift, x, rot, sq, lid: 0, peek, seam, crystal, rays: rayK, bow, glowIn: 0.12 * pe }
}

// ---------- small affine helpers ([a, b, c, d, e, f] like canvas transform) ----------
export type M = [number, number, number, number, number, number]
export const mul = (m: M, n: M): M => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]]
export const T = (x: number, y: number): M => [1, 0, 0, 1, x, y]
export const R = (a: number): M => [Math.cos(a), Math.sin(a), -Math.sin(a), Math.cos(a), 0, 0]
export const Sc = (x: number, y: number): M => [x, 0, 0, y, 0, 0]
export const ap = (m: M, x: number, y: number): [number, number] => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]

// ---------- colours ----------
// one palette (palette.ts: GiveMitz tokens + the two colours of the owner's chest)
// the type's colours (variants.ts) replace these two per box; the owner's chest has exactly these
const WHITE: RGB = PAL.white

export type PK = 'spark' | 'star' | 'glint' | 'confetti' | 'mote' | 'coin' | 'ember' | 'heart'
interface Pt { on: boolean; x: number; y: number; vx: number; vy: number; life: number; max: number; size: number; rgb: RGB; color: string; kind: PK; r: number; vr: number; r2: number; vr2: number }
interface Ring { r: number; v: number; a: number; rgb: RGB; w: number; x: number; y: number }
interface Card { r: RevealItem; at: number; y: number; vy: number; s: number; vs: number; out: number; full: boolean; rare?: boolean }
const GRAV: Record<PK, number> = { spark: 0.12, star: 0.06, glint: 0, confetti: 0.16, mote: -0.015, coin: 0.2, ember: -0.03, heart: 0.05 }
const DRAG: Record<PK, number> = { spark: 0.95, star: 0.95, glint: 0.97, confetti: 0.965, mote: 0.99, coin: 0.975, ember: 0.96, heart: 0.97 }
const lowEnd = () => { const n = globalThis.navigator as (Navigator & { deviceMemory?: number }) | undefined; return !!n && ((n.hardwareConcurrency ?? 8) <= 4 || (n.deviceMemory ?? 8) <= 2) }
export const hash = (i: number) => { const s = Math.sin(i * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s) }
const rgbOf = (h: string): RGB => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]

const L_ = HERO.layers
const [HX, HY] = HERO.hinge
const [GX, GY] = HERO.gemCenter
const [KX, KY] = HERO.knot
const G = HERO.ground
const MOUTH: [number, number] = [0.5, 0.49]
const SEAM = HERO.seam.filter(([x]) => x > 0.03 && x < 0.96)
const BACK = HERO.back

export class HeroStage implements BoxStage {
  ctx: CanvasRenderingContext2D
  canvas: HTMLCanvasElement
  w = 0; h = 0; dpr = 1
  compact: boolean
  full: boolean
  quality: 'high' | 'low'
  slot: Slot | null = null
  st: StageState = { mode: 'idle', charge: 0 }
  hint = false; rumble = false
  cards: Card[] = []
  sum: { r: RevealItem; at: number }[] = []
  pool: Pt[]
  rings: Ring[] = []
  flash = 0
  tier: Tier = 2; tierRgb: RGB | null = null
  /** seconds of stage time (advances only with dt: a still frame stays still) */
  clock = 0
  tNow = 0
  /** the pose on screen this frame (what a tap starts from) */
  pose: HeroPose = heroIdle(0)
  ready: Promise<void>
  gem = { on: true, x: 0, y: 0, vx: 0, vy: 0, r: 0, vr: 0, s: 1, a: 1 }
  enterAt = 0
  shakeAmp = 0
  protected v: HeroPose = heroIdle(0)
  protected vel: HeroPose = Object.fromEntries(KEYS.map((k) => [k, 0])) as HeroPose
  protected kick = { sq: 0, sqv: 0, rot: 0, rotv: 0, lift: 0 }
  protected back = 0
  protected flashes: number[] = []
  protected A = { x: 0, y: 0, s: 0, rv: 0, sv: 0 }
  protected bd = new Backdrop()
  protected perf = { n: 0, sum: 0 }
  protected mouth: [number, number] = [0, 0]
  protected rimY = 0
  /** where a reward card stands and how wide it is, when a subclass lays the reward out on a screen of its own (the gift) */
  protected cardBox: { x: number; y: number; w: number } | null = null
  protected S = 0
  protected cam: M = [1, 0, 0, 1, 0, 0]
  /** the box type (ws-boxtypes): its recoloured chest, light, room, confetti and extra particles */
  readonly vt: HeroVariant
  /** the type's light (the chest's turquoise on the original) and second glow (the chest's violet) */
  readonly T1: RGB
  readonly T2: RGB
  /** the idle loop's length (the sparkles repeat with it) */
  protected motePeriod = HERO_PERIOD
  constructor(canvas: HTMLCanvasElement, opts: { compact?: boolean; full?: boolean; design?: BoxDesign; look?: { primary: RGB; accent: RGB }; noLayers?: boolean } = {}) {
    this.canvas = canvas
    this.ctx = canvas.getContext('2d')!
    this.compact = !!opts.compact
    this.full = !!opts.full
    this.quality = lowEnd() ? 'low' : 'high'
    this.pool = Array.from({ length: this.compact ? 24 : 170 }, () => ({ on: false, x: 0, y: 0, vx: 0, vy: 0, life: 0, max: 1, size: 1, rgb: WHITE, color: '#fff', kind: 'spark' as PK, r: 0, vr: 0, r2: 0, vr2: 0 }))
    this.vt = heroVariant(opts.design ?? 'gift', opts.look)
    this.T1 = this.vt.light; this.T2 = this.vt.glow2
    this.ready = opts.noLayers ? Promise.resolve() : heroReady(640).then(() => { const src = sets[640]; if (src) return prepareTint(this.vt, 640, src).then(() => undefined) })
    this.bd.patternAlpha = 0.35
    this.resize()
  }
  resize() {
    const r = this.canvas.getBoundingClientRect()
    this.dpr = Math.min(this.compact ? 1.5 : 2, globalThis.window?.devicePixelRatio || 1)
    this.w = Math.max(1, r.width); this.h = Math.max(1, r.height)
    this.canvas.width = Math.round(this.w * this.dpr); this.canvas.height = Math.round(this.h * this.dpr)
  }
  setSlot(s: Slot | null) { this.slot = s }
  get wobv() { return this.kick.rotv }
  set wobv(x: number) { this.kick.rotv = x }
  get sqv() { return this.kick.sqv }
  set sqv(x: number) { this.kick.sqv = x }
  protected get unit() { return (this.S || 300) / 300 }
  protected light(): RGB { return this.tierRgb ? mix(this.tierRgb, this.T1, 0.25) : this.T1 }

  // ---------- phase API (same as the classic stage) ----------
  enter() { this.enterAt = this.tNow || -1 }
  /** Leaves the idle loop: every channel continues from the pose on screen, with the velocity it had. */
  protected wake() {
    if (this.st.mode !== 'idle') return
    for (const k of KEYS) this.v[k] = this.pose[k]
    this.back = 0
  }
  tap(level: number) {
    const L = Math.max(1, Math.min(3, level))
    this.wake()
    this.st.mode = 'charge'; this.st.charge = L / 3; this.hint = false
    this.kick.sqv -= 0.03 + 0.01 * L
    this.kick.rotv += (L % 2 ? 1 : -1) * (0.012 + 0.006 * L)
    this.vel.seam += 0.06 * L; this.vel.peek += 0.08
    this.flashTo(0.04 + 0.02 * L)
    const [x, y] = this.seamPoint(0.5)
    this.emit(x, y, 2 + L * 2, 'spark', { speed: 2.2 + L, spread: 2.4, color: css(lite(this.T1, 0.3)) })
    if (L >= 2) this.emit(x, y, L, 'glint', { speed: 2.2, color: '#ffffff' })
    this.addRing(x, y, this.T1, 0.35 + 0.12 * L, 0.5)
  }
  upgrade(tier: Tier) {
    this.tier = tier; this.tierRgb = TIERS[tier].rgb
    this.flashTo(0.32); const [x, y] = this.seamPoint(0.5)
    this.addRing(x, y, this.tierRgb, 1.1, 1.2); this.kick.sqv -= 0.08; this.kick.rotv += 0.03
    this.emit(x, y, 18, 'star', { color: css(this.tierRgb), speed: 5 })
  }
  windup() { this.wake(); this.st.mode = 'windup'; this.rumble = false }
  burst(tier: Tier = this.tier) {
    this.wake()
    this.tier = tier
    if (tier >= 4 && !this.tierRgb) this.tierRgb = TIERS[tier].rgb
    this.st.mode = 'open'; this.st.charge = 1; this.rumble = false
    // the lock releases: it pops off the band, spins and flies (gravity), the lid bursts open on its spring
    const S = this.S || 300, [gx, gy] = this.screenOf(GX, GY)
    Object.assign(this.gem, { on: false, x: gx, y: gy, vx: -0.0095 * S, vy: -0.026 * S, r: 0, vr: -0.2, s: 1, a: 1 })
    this.vel.lid = 0.16; this.kick.sqv += 0.2; this.vel.lift += 0.004
    this.flashTo(0.18 + 0.03 * tier)
    const [mx, my] = this.mouth
    this.addRing(mx, my, this.light(), 1.1, 1.4); if (tier >= 3) this.addRing(mx, my, this.T2, 1.6, 0.8)
    this.addRing(gx, gy, this.T1, 0.6, 0.9)
    this.emit(gx, gy, 5, 'spark', { speed: 6, color: css(this.T1) })
    if (!this.compact && this.quality === 'high') this.shakeAmp = [0, 2.5, 4, 5.5, 7][tier - 1] * this.unit
    const mult = [0.55, 0.7, 0.85, 1, 1.15][tier - 1]
    this.emit(mx, my, Math.round((8 + tier * 2) * mult), 'spark', { speed: 10, color: css(lite(this.light(), 0.15)) })
    this.emit(mx, my, Math.round(12 * mult), 'star', { speed: 7, color: css(lite(this.T2, 0.45)) })
    this.emit(mx, my, Math.round(38 * mult), 'confetti', { speed: 9, up: 2.5 })
    this.emit(mx, my, 6, 'glint', { speed: 3, color: '#ffffff' })
    this.burstExtra(mx, my, mult)
  }
  /** The type's own touch at the burst: coins, embers, hearts, ice glints or a second wave of confetti. */
  protected burstExtra(x: number, y: number, mult: number) {
    switch (this.vt.extra) {
      case 'coin': this.emit(x, y, Math.round(22 * mult), 'coin', { speed: 9, up: 3, spread: 1.9, color: css(this.vt.metal ?? PAL.sun) }); break
      case 'ember': this.emit(x, y, Math.round(34 * mult), 'ember', { speed: 6, spread: 2.4, up: 1.5, color: css(mix(this.T1, [255, 150, 60], 0.35)) }); break
      case 'heart': this.emit(x, y, Math.round(14 * mult), 'heart', { speed: 6.5, up: 1.5, spread: 2.2, color: css(lite(this.T2, 0.25)) }); break
      case 'ice': this.emit(x, y, Math.round(18 * mult), 'glint', { speed: 6, color: css(lite(this.T1, 0.5)) }); this.emit(x, y, Math.round(10 * mult), 'star', { speed: 4, color: '#ffffff' }); break
      case 'confetti': this.emit(x, y, Math.round(26 * mult), 'confetti', { speed: 11, up: 3 }); break
    }
  }
  reveal(r: RevealItem) {
    for (const c of this.cards) if (!c.out) c.out = this.tNow || 1
    const big = itemWeight(r) >= 2.2
    this.cards.push({ r, at: this.tNow || 1, y: 0, vy: 0, s: 0.2, vs: 0, out: 0, full: false })
    const [x, y] = this.mouth
    this.emit(x, y - (this.S || 300) * 0.05, big ? 12 : 7, big ? 'star' : 'glint', { speed: big ? 5 : 3.5, color: css(lite(this.light(), 0.3)) })
    this.addRing(x, y, this.light(), big ? 0.9 : 0.6, big ? 1 : 0.6)
    if (big) this.flashTo(0.12)
  }
  pop(big = false) { const [x, y] = this.mouth; this.emit(x, y, big ? 20 : 10, big ? 'star' : 'glint', { speed: big ? 5 : 3.5 }) }
  completeCard() { const c = this.cards[this.cards.length - 1]; if (c) c.full = true }
  summary(items: RevealItem[], instant = false) {
    const at = instant ? -1e6 : this.tNow || 1
    for (const c of this.cards) if (!c.out) c.out = this.tNow || 1
    if (instant) this.cards = []
    this.sum = items.map((r, i) => ({ r, at: at + i * 80 }))
  }
  settle() {
    this.st.mode = 'done'; this.st.charge = 1
    this.v.lid = 1; this.vel.lid = 0; this.v.glowIn = 1; this.v.rays = 0.85; this.v.peek = 0; this.v.sq = 0; this.v.rot = 0; this.v.x = 0
    for (const k of KEYS) this.vel[k] = 0
    this.kick = { sq: 0, sqv: 0, rot: 0, rotv: 0, lift: 0 }
    this.gem.on = false; this.gem.a = 0
    this.flash = 0; this.rings = []; this.shakeAmp = 0; this.enterAt = 0; this.rumble = false
    for (const p of this.pool) p.on = false
    this.cards = []
  }
  reset() {
    this.settle()
    this.st = { mode: 'idle', charge: 0 }
    this.gem = { on: true, x: 0, y: 0, vx: 0, vy: 0, r: 0, vr: 0, s: 1, a: 1 }
    this.tierRgb = null; this.sum = []
    this.v = heroIdle(this.clock); this.back = 0
  }

  // ---------- internals ----------
  protected flashTo(v: number) {
    const now = this.tNow; this.flashes = this.flashes.filter((x) => now - x < 1000)
    if (this.flashes.length >= 3) return
    this.flashes.push(now); this.flash = Math.max(this.flash, Math.min(0.5, v))
  }
  protected addRing(x: number, y: number, rgb: RGB, v = 1, w = 1) { if (this.rings.length < 6) { const S = this.S || 300; this.rings.push({ r: S * 0.12, v: S * 0.025 * v, a: 1, rgb, w, x, y }) } }
  emit(x: number, y: number, n: number, kind: PK, o: { spread?: number; speed?: number; color?: string; up?: number } = {}) {
    const u = this.unit, cap = (this.compact ? 0.35 : 1) * (this.quality === 'low' ? 0.5 : 1)
    const count = Math.max(n > 0 ? 1 : 0, Math.round(n * cap))
    let made = 0
    for (const p of this.pool) {
      if (made >= count) break
      if (p.on) continue
      const a = -Math.PI / 2 + (Math.random() - 0.5) * (o.spread ?? 2.8)
      const sp = (o.speed ?? 6) * (0.45 + Math.random()) * u
      const color = o.color ?? this.vt.confetti[made % this.vt.confetti.length]
      p.on = true; p.x = x + (Math.random() - 0.5) * 6 * u; p.y = y; p.vx = Math.cos(a) * sp; p.vy = Math.sin(a) * sp - (o.up ?? 0) * u; p.life = 0
      p.max = kind === 'mote' ? 120 : kind === 'glint' ? 34 + Math.random() * 20 : kind === 'spark' ? 28 + Math.random() * 26 : kind === 'ember' ? 60 + Math.random() * 50 : 70 + Math.random() * 70
      p.size = (kind === 'confetti' ? 4.2 : kind === 'star' ? 4.8 : kind === 'mote' ? 2 : kind === 'coin' ? 7.5 : kind === 'heart' ? 7.5 : kind === 'ember' ? 3.6 : 3.2) * (0.7 + Math.random() * 0.6) * u
      p.color = color; p.rgb = color[0] === '#' ? rgbOf(color) : (/(\d+)\D+(\d+)\D+(\d+)/.exec(color)?.slice(1, 4).map(Number) as RGB | undefined) ?? WHITE
      p.kind = kind; p.r = Math.random() * 6; p.vr = (Math.random() - 0.5) * 0.3; p.r2 = Math.random() * 6; p.vr2 = 0.08 + Math.random() * 0.2
      made++
    }
  }
  /** The matrix that maps source-square pixels (u·S) to the canvas (CSS px) for the current pose. */
  protected boxM(): M {
    const S = this.S, p = this.pose
    const sx = 1 - 0.6 * p.sq, sy = 1 + p.sq
    return mul(mul(mul(T(this.A.x + p.x * S, this.A.y - p.lift * S), R(p.rot)), Sc(sx, sy)), T(-0.5 * S, -G * S))
  }
  protected lidM(): M {
    const S = this.S, k = Math.max(0, this.pose.lid), pk = Math.max(0, this.pose.peek), th = Math.min(1.2, k) * 1.02, arc = Math.sin(Math.PI * Math.min(1, k))
    const hx = HX * S, hy = HY * S
    return mul(mul(mul(T(hx + 0.03 * k * S, hy - (0.12 * k + 0.05 * arc + 0.024 * pk) * S), R(-0.03 * k - 0.06 * arc - 0.012 * pk)), [1, 0, -0.1 * k, Math.max(0.46, Math.cos(th)), 0, 0]), T(-hx, -hy))
  }
  protected screenOf(u: number, v: number): [number, number] { const S = this.S || 300; return ap(this.boxM(), u * S, v * S) }
  protected seamPoint(u: number): [number, number] {
    let y = SEAM[0][1]
    for (let i = 1; i < SEAM.length; i++) if (SEAM[i][0] >= u) { const [x0, y0] = SEAM[i - 1], [x1, y1] = SEAM[i]; y = y0 + ((y1 - y0) * (u - x0)) / (x1 - x0); break }
    return this.screenOf(u, y)
  }
  protected layers(): HeroLayers | null {
    const want: HeroSize = this.S * this.dpr > 700 ? 1024 : 640
    const got = sets[want]
    if (!got && want === 1024 && loader) { void loader(1024).catch(() => undefined) }
    // the type's recoloured layers (made once per type and size, in the background); never the wrong colour meanwhile
    const pick = (z: HeroSize) => { const src = sets[z]; if (!src) return null; const t = tintedLayers(this.vt, z, src); if (!t) void prepareTint(this.vt, z, src); return t }
    return pick(want) ?? pick(want === 1024 ? 640 : 1024)
  }

  /** Draw one frame. `dt` in 60 fps units (0 = a still frame). */
  frame(time: number, dt = 1) {
    const { ctx, w, h, dpr } = this
    this.tNow = time
    const dts = dt / 60
    this.clock += dts
    const t = this.clock, mode = this.st.mode
    if (dt > 0 && !this.compact && this.quality === 'high' && this.perf.n < 60) { this.perf.n++; this.perf.sum += dt; if (this.perf.n === 60 && this.perf.sum / 60 > 1.4) this.quality = 'low' }
    if (this.enterAt === -1) this.enterAt = time

    // --- pose: the idle loop, or springs toward the phase's targets ---
    const kk = this.kick
    kk.sqv = (kk.sqv + -kk.sq * 0.3 * dt) * Math.pow(0.74, dt); kk.sq += kk.sqv * dt
    kk.rotv = (kk.rotv + -kk.rot * 0.25 * dt) * Math.pow(0.8, dt); kk.rot += kk.rotv * dt
    if (mode === 'idle') {
      const id = heroIdle(t)
      if (this.back > 0.001) { for (const k of KEYS) id[k] = id[k] + (this.v[k] - id[k]) * this.back; this.back *= Math.pow(0.9, dt) }
      this.pose = id
    } else {
      const tg = this.targets(t)
      for (const k of KEYS) {
        const [stiff, damp] = k === 'lid' ? (mode === 'open' ? [0.07, 0.86] : [0.2, 0.7]) : k === 'rot' || k === 'x' ? [0.35, 0.62] : k === 'lift' || k === 'sq' ? [0.22, 0.72] : [0.12, 0.72]
        this.vel[k] = (this.vel[k] + (tg[k] - this.v[k]) * stiff * dt) * Math.pow(damp, dt); this.v[k] += this.vel[k] * dt
      }
      if (mode === 'done' && Math.abs(1 - this.v.lid) < 0.002) { this.v.lid = 1; this.vel.lid = 0 }
      this.pose = { ...this.v }
    }
    const p = this.pose
    p.sq += kk.sq; p.rot += kk.rot
    // entrance: drops in from above and lands with a squash
    if (this.enterAt > 0) {
      const e = (time - this.enterAt) / BOX_MOTION.drop
      if (e < 1) p.lift += (1 - e * e * e) * 1.3
      else { this.enterAt = 0; kk.sqv -= 0.12 }
    }

    // --- layout: where the box sits (it makes room for the cards, then for the summary) ---
    const A = this.A, sl = this.full && this.slot ? this.slot : { x: 0, y: 0, w, h }
    const live = this.cards.some((c) => !c.out)
    A.rv += ((live ? 1 : 0) - A.rv) * Math.min(1, 0.1 * dt); A.sv += ((this.sum.length ? 1 : 0) - A.sv) * Math.min(1, 0.1 * dt)
    const base = this.compact ? Math.min(w, h * 1.02) * 0.98 : this.full ? Math.min(sl.w * 0.92, sl.h * 0.74) : Math.min(w, h) * 0.86
    const tS = base * (1 - 0.34 * A.rv - 0.16 * A.sv)
    const tY = sl.y + sl.h * (this.compact ? 0.985 : 0.9 + 0.05 * A.rv + 0.03 * A.sv) - (this.compact ? 0 : tS * 0.03)
    const tX = sl.x + sl.w / 2
    if (!A.s || !dt) { A.s = tS; A.x = tX; A.y = tY } else { const e = Math.min(1, 0.14 * dt); A.s += (tS - A.s) * e; A.x += (tX - A.x) * e; A.y += (tY - A.y) * e }
    const S = (this.S = A.s)
    const M0 = this.boxM()
    this.mouth = ap(M0, MOUTH[0] * S, MOUTH[1] * S)
    this.rimY = ap(M0, 0.5 * S, 0.505 * S)[1]
    const Lc = this.light()

    // --- background ---
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, w, h)
    if (!this.compact) {
      // the pattern sways with the loop (not a drift), so the idle loop stays seamless
      this.bd.clock = 2.4 * Math.sin((TAU * t) / HERO_PERIOD)
      this.bd.draw(ctx, w, h, 0, this.vt.room, this.T2, mix(Lc, this.T2, 0.5), A.x, this.mouth[1] - S * 0.05, S * 0.42, 0.5 + p.glowIn * 0.5 + p.seam * 0.15, 1, this.quality === 'low')
    }
    this.shakeAmp *= Math.pow(0.86, dt)
    const sh = this.shakeAmp > 0.2 ? this.shakeAmp : 0
    const jit = (mode === 'charge' && this.st.charge > 0.9) || mode === 'windup' ? 1.4 * this.unit : 0
    const ox = sh * Math.sin(time * 0.061) * Math.cos(time * 0.023) + (jit ? Math.sin(t * 91) * jit : 0), oy = sh * Math.cos(time * 0.053) * Math.sin(time * 0.031)
    this.cam = T(ox, oy)
    ctx.setTransform(dpr, 0, 0, dpr, dpr * ox, dpr * oy)

    // --- light behind the box: halo, rays escaping from the seam / pouring from the open box ---
    const [mx, my] = this.mouth
    ctx.globalCompositeOperation = 'lighter'
    {
      const g = glow(mix(Lc, this.T2, 0.45)), Rr = S * (0.62 + 0.18 * p.glowIn + 0.08 * p.crystal)
      ctx.globalAlpha = this.compact ? 0.24 : 0.16 + 0.14 * p.glowIn + 0.05 * p.seam
      if (g) ctx.drawImage(g, mx - Rr, my - Rr * 0.95, Rr * 2, Rr * 2)
    }
    const rk = Math.min(1.2, p.rays)
    if (rk > 0.01 && !this.compact) {
      const Rr = Math.min(Math.max(w, h) * 0.8, S * 1.5)
      const wheels: [number, number, number, number][] = this.quality === 'low' ? [[14, 1, 1, 1]] : [[14, 1, 1, 1], [9, -1, 0.7, 2]]
      for (const [n, dir, a, seed] of wheels) {
        const sp = rays(mix(Lc, WHITE, 0.08), n, seed)
        // one ray step per loop: the wheel looks the same at t and t + period
        const ang = dir * ((TAU / n) * (t / HERO_PERIOD) + (mode === 'idle' ? 0 : t * 0.2))
        ctx.save(); ctx.translate(mx, my - S * 0.02); ctx.rotate(ang); ctx.globalAlpha = Math.min(1, rk * a * (mode === 'idle' ? 0.38 : 0.28))
        if (sp) ctx.drawImage(sp, -Rr, -Rr, Rr * 2, Rr * 2)
        ctx.restore()
      }
    }
    ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1

    // --- the contact shadow on the ground (it shrinks and fades as the box rises) ---
    const gy = A.y
    {
      const up = Math.max(0, p.lift), a = Math.max(0.2, 1 - up * 3.2), sc = 1 - Math.min(0.5, up * 2.2), fr = S * 0.4
      const g = shadow()
      if (g) {
        ctx.globalAlpha = 0.42 * a; ctx.drawImage(g, A.x + p.x * S - fr * 1.45 * sc, gy - fr * 0.24 * sc, fr * 2.9 * sc, fr * 0.48 * sc)
        ctx.globalAlpha = 0.85 * a; ctx.drawImage(g, A.x + p.x * S - fr * 1.12 * sc, gy - fr * 0.075 * sc, fr * 2.24 * sc, fr * 0.15 * sc)
        const c2 = Math.max(0, 1 - up * 8)
        if (c2 > 0.01) { ctx.globalAlpha = 0.75 * c2; ctx.drawImage(g, A.x + p.x * S - fr * 0.98 * sc, gy - fr * 0.035 * sc, fr * 1.96 * sc, fr * 0.07 * sc) }
        ctx.globalAlpha = 1
      }
      if (this.hint && mode === 'idle' && !this.compact) {
        const ph = (t * 0.9) % 1
        ctx.save(); ctx.translate(A.x, gy); ctx.scale(1, 0.28)
        ctx.globalAlpha = 0.55 * (1 - ph); ctx.strokeStyle = css(lite(this.T1, 0.4)); ctx.lineWidth = 6
        ctx.beginPath(); ctx.arc(0, 0, fr * (1.05 + ph * 0.5), 0, Math.PI * 2); ctx.stroke(); ctx.restore(); ctx.globalAlpha = 1
      }
    }
    // ambient sparkles behind the box
    this.drawMotes(t, S, true)

    // --- the box ---
    const lay = this.layers()
    if (lay) this.drawBox(lay, M0, S, t)
    else {
      // the images are on their way: a soft glow where the box will be
      const g = glow(this.T2); ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.35
      if (g) ctx.drawImage(g, A.x - S * 0.4, gy - S * 0.7, S * 0.8, S * 0.8)
      ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1
    }

    // the light column rising from the open box
    const k = Math.max(0, p.lid)
    if (k > 0.05 && !this.compact) {
      ctx.globalCompositeOperation = 'lighter'
      const bw = S * (0.2 + 0.12 * Math.min(1, k)), top = my - h
      for (const [wk, a] of [[1, 0.16], [0.5, 0.22]] as const) {
        const g = ctx.createLinearGradient(0, my, 0, top)
        g.addColorStop(0, css(lite(Lc, 0.5), a * Math.min(1, k) * (0.6 + 0.4 * (live ? 1 : 0)))); g.addColorStop(0.35, css(Lc, a * 0.4 * Math.min(1, k))); g.addColorStop(1, css(Lc, 0))
        ctx.fillStyle = g
        ctx.beginPath(); ctx.moveTo(mx - bw * 0.5 * wk, my); ctx.lineTo(mx + bw * 0.5 * wk, my); ctx.lineTo(mx + bw * 1.5 * wk, top); ctx.lineTo(mx - bw * 1.5 * wk, top); ctx.closePath(); ctx.fill()
      }
      ctx.globalCompositeOperation = 'source-over'
    }
    // the free lock gem (popped off): spins and flies under gravity, fades out
    if (!this.gem.on && this.gem.a > 0.01 && lay) {
      const gm = this.gem
      gm.vy += 0.0009 * S * dt; gm.x += gm.vx * dt; gm.y += gm.vy * dt; gm.r += gm.vr * dt; gm.vr *= Math.pow(0.985, dt); gm.s += 0.006 * dt
      if (gm.s > 1.2) gm.a -= 0.05 * dt
      ctx.save(); ctx.globalAlpha = Math.max(0, gm.a); ctx.translate(gm.x, gm.y); ctx.rotate(gm.r); ctx.scale(gm.s, gm.s)
      const gw = L_.gem[2] * S, gh = L_.gem[3] * S
      ctx.drawImage(lay.gem, (L_.gem[0] - GX) * S, (L_.gem[1] - GY) * S, gw, gh)
      ctx.globalCompositeOperation = 'lighter'; const g = glow(this.T1); ctx.globalAlpha = Math.max(0, gm.a) * 0.6
      if (g) ctx.drawImage(g, -gw * 0.7, -gw * 0.7, gw * 1.4, gw * 1.4)
      ctx.restore(); ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1
    }
    // rewards: the cards rising from the box, then the medallions of the summary
    this.drawCards(time, S, sl)
    this.drawSummary(time, S, sl)
    this.drawParticles(dt)
    this.drawMotes(t, S, false)
    // shockwave rings
    ctx.globalCompositeOperation = 'lighter'
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i]
      r.r += r.v * dt; r.v *= Math.pow(0.93, dt); r.a *= Math.pow(0.9, dt)
      if (r.a < 0.03) { this.rings.splice(i, 1); continue }
      const rs = ringSprite(r.rgb)
      ctx.globalAlpha = Math.min(1, r.a * r.w)
      if (rs) ctx.drawImage(rs, r.x - r.r, r.y - r.r * 0.42, r.r * 2, r.r * 0.84)
    }
    // flash: a tinted radial bloom, never plain white, ≤ 0.5
    this.flash *= Math.pow(0.84, dt)
    if (this.flash > 0.01) {
      const Rr = Math.max(w, h) * 0.7, g = glow(mix(WHITE, Lc, 0.6))
      ctx.globalAlpha = Math.min(0.4, this.flash)
      if (g) ctx.drawImage(g, mx - Rr, my - Rr, Rr * 2, Rr * 2)
    }
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'
  }

  /** Targets of the springs for the phase (charge, wind-up, open, done). */
  protected targets(t: number): HeroPose {
    const m = this.st.mode, L = Math.round(this.st.charge * 3)
    if (m === 'charge' || m === 'windup') {
      const wu = m === 'windup'
      const A = wu ? 0.065 : 0.016 + 0.015 * L + (this.rumble ? 0.012 : 0), om = TAU * (wu ? 10 : 5 + 1.6 * L)
      return {
        lift: wu ? 0 : 0.006, x: 0.3 * A * Math.sin(om * 1.3 * t), rot: A * Math.sin(om * t), sq: wu ? -0.1 : -0.022 - 0.009 * L, lid: 0,
        peek: wu ? 0.5 + 0.25 * Math.sin(t * 41) : 0.1 + 0.1 * L * (0.5 + 0.5 * Math.sin(t * 29)), seam: wu ? 1.3 : 0.35 + 0.25 * L,
        crystal: wu ? 1.25 : 0.7 + 0.12 * L, rays: wu ? 0.95 : 0.12 + 0.17 * L, bow: 0.025 * Math.sin(t * 21), glowIn: wu ? 0.6 : 0.12 * L,
      }
    }
    const done = m === 'done'
    return { lift: 0.02 + (done ? 0 : 0.008 * Math.sin(t * 1.8)), x: 0, rot: 0, sq: 0, lid: 1 + (done ? 0 : 0.012 * Math.sin(t * 1.6)), peek: 0, seam: 0.2, crystal: 0, rays: done ? 0.85 : 1, bow: done ? 0 : 0.012 * Math.sin(t * 2.2), glowIn: 1 }
  }

  /** The chest: body, lid (in front while it is low, behind the open box once it is up), bow, seam light, the lock gem. */
  protected drawBox(lay: HeroLayers, M0: M, S: number, t: number) {
    const ctx = this.ctx, dpr = this.dpr, p = this.pose, k = Math.max(0, p.lid)
    const set = (m: M) => ctx.setTransform(dpr * m[0], dpr * m[1], dpr * m[2], dpr * m[3], dpr * m[4], dpr * m[5])
    const pre = (m: M): M => mul(this.cam, m)
    const img = (im: Img, l: readonly number[]) => ctx.drawImage(im, l[0] * S, l[1] * S, l[2] * S, l[3] * S)
    const LM = mul(M0, this.lidM())
    const behind = k > 0.7
    const Lc = this.light()
    const drawLid = () => {
      if (behind) this.drawUnderside(pre(M0), pre(LM), S)
      set(pre(LM)); img(lay.lid, L_.lid)
      // the bow: a separate copy that bounces (it only stretches, so the lid's own bow never shows through)
      const b = Math.max(0, p.bow + (behind ? 0.02 * Math.sin(t * 9) * Math.max(0, 1.1 - k) : 0))
      if (b > 0.001) {
        const kx = KX * S, ky = (KY + 0.06) * S
        set(pre(mul(LM, mul(mul(T(kx, ky), Sc(1 + b * 0.35, 1 + b)), T(-kx, -ky))))); img(lay.bow, L_.bow)
      }
    }
    if (behind) drawLid()
    set(pre(M0)); img(lay.body, L_.body)
    // the light inside (pours out of the gap while the lid lifts, fills the open box)
    const inner = Math.min(1.2, p.glowIn + p.peek * 0.5 + k)
    if (inner > 0.02) {
      ctx.globalCompositeOperation = 'lighter'
      const g = glow(mix(Lc, this.T2, 0.35)), cx0 = MOUTH[0] * S, cy0 = MOUTH[1] * S, Rr = S * 0.42
      ctx.globalAlpha = Math.min(1, inner * 0.55)
      if (g) ctx.drawImage(g, cx0 - Rr, cy0 - Rr * 0.16, Rr * 2, Rr * 0.32)
      const g2 = glow(lite(Lc, 0.3)); ctx.globalAlpha = Math.min(1, inner * 0.45)
      if (g2) ctx.drawImage(g2, cx0 - Rr * 0.5, cy0 - Rr * 0.12, Rr, Rr * 0.24)
      if (k > 0.3) {
        const g3 = glow(mix(Lc, WHITE, 0.2)), hh = S * 0.22 * Math.min(1, k)
        ctx.globalAlpha = Math.min(1, (k - 0.3) * 0.9)
        if (g3) ctx.drawImage(g3, cx0 - Rr * 0.85, cy0 - hh * 1.1, Rr * 1.7, hh * 1.4)
      }
      ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1
    }
    if (!behind) drawLid()
    set(pre(M0))
    // the seam: light through the line between the lid and the body
    const seam = Math.min(1.4, p.seam) * (1 - cl(k * 2))
    if (seam > 0.02) {
      ctx.globalCompositeOperation = 'lighter'; ctx.lineJoin = 'round'; ctx.lineCap = 'round'
      const path = () => { ctx.beginPath(); SEAM.forEach(([x, y], i) => (i ? ctx.lineTo(x * S, y * S - p.peek * 0.012 * S) : ctx.moveTo(x * S, y * S - p.peek * 0.012 * S))) }
      for (const [lw, a, c] of [[0.04, 0.12, Lc], [0.018, 0.3, lite(Lc, 0.25)], [0.006, 0.8, lite(Lc, 0.85)]] as const) {
        path(); ctx.globalAlpha = Math.min(1, seam * a); ctx.strokeStyle = css(c); ctx.lineWidth = lw * S * (1 + p.peek * 0.5); ctx.stroke()
      }
      ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1
    }
    // the lock gem on the band, trembling while the energy builds; its crystal pulses
    if (this.gem.on) {
      const tr = this.st.mode === 'charge' ? 0.003 * this.st.charge : this.st.mode === 'windup' ? 0.006 : 0
      const jx = tr * S * Math.sin(t * 53), jy = tr * S * 0.6 * Math.cos(t * 47)
      set(pre(mul(M0, T(jx, jy)))); img(lay.gem, L_.gem)
      ctx.globalCompositeOperation = 'lighter'
      const c = Math.min(1.3, p.crystal), g = glow(this.T1), Rr = S * (0.045 + 0.03 * c)
      ctx.globalAlpha = Math.min(1, 0.25 + c * 0.55)
      if (g) ctx.drawImage(g, GX * S - Rr, GY * S - Rr, Rr * 2, Rr * 2)
      const tw = twinkle(lite(this.T1, 0.5)), q = S * 0.03 * c
      if (tw && c > 0.6) { ctx.globalAlpha = Math.min(1, (c - 0.6) * 1.5); ctx.drawImage(tw, GX * S - q * 0.4 - q, GY * S - q * 0.6 - q, q * 2, q * 2) }
      ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1
    }
    set(this.cam)
  }

  /** The inner side of the lid, seen once it tilts back: from its front edge down to the back rim of the box. */
  protected drawUnderside(B: M, LM: M, S: number) {
    const ctx = this.ctx, dpr = this.dpr, Lc = this.light()
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    const top = SEAM.map(([x, y]) => ap(LM, x * S, y * S))
    const bot = [BACK[1], BACK[0]].map(([x, y]) => ap(B, x * S, (y + 0.012) * S))
    let minY = 1e9, maxY = -1e9
    for (const [, y] of [...top, ...bot]) { minY = Math.min(minY, y); maxY = Math.max(maxY, y) }
    if (maxY - minY < 1) return
    const g = ctx.createLinearGradient(0, minY, 0, maxY)
    // lit from below by the light in the box: dark velvet at the lid's edge, bright where it faces the opening
    const vel = (c: RGB) => mapColor(c, this.vt.lac, LAC_CENTER)
    g.addColorStop(0, css(vel([30, 14, 70]))); g.addColorStop(0.45, css(mix(vel([76, 40, 160]), Lc, 0.15))); g.addColorStop(1, css(mix(vel([190, 160, 255]), Lc, 0.45)))
    ctx.fillStyle = g
    ctx.beginPath(); top.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); for (const [x, y] of bot) ctx.lineTo(x, y); ctx.closePath(); ctx.fill()
    // a silver lip along the front edge of the lid's inner side
    ctx.beginPath(); top.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)))
    ctx.strokeStyle = this.vt.metal ? css(mix([214, 214, 232], this.vt.metal, 0.7), 0.85) : 'rgba(214,214,232,0.85)'; ctx.lineWidth = Math.max(1, S * 0.008); ctx.stroke()
  }

  /** Analytic sparkles that drift up around the box (a function of the loop time, so the loop stays seamless). */
  protected drawMotes(t: number, S: number, back: boolean) {
    const ctx = this.ctx, n = this.compact ? 6 : this.quality === 'low' ? 10 : 18
    const P = this.motePeriod, u = ((t % P) + P) % P
    ctx.globalCompositeOperation = 'lighter'
    for (let i = 0; i < n; i++) {
      if ((i % 3 === 0) !== back) continue
      const m = 1 + (i % 2), f = (u * m / P + hash(i)) % 1
      const x = this.A.x + (hash(i + 40) - 0.5) * S * 1.15 + Math.sin(TAU * (f + hash(i + 7))) * S * 0.03
      const y = this.A.y - S * (0.08 + f * 0.85 + hash(i + 3) * 0.1)
      const a = Math.sin(Math.PI * f) ** 2 * (back ? 0.55 : 0.85), c: RGB = i % 3 === 1 ? this.T1 : i % 3 === 2 ? this.T2 : WHITE
      const s = S * (0.01 + 0.012 * hash(i + 9)) * (0.7 + 0.3 * Math.sin(TAU * f * 3 + i))
      ctx.globalAlpha = a
      const sp = i % 2 ? twinkle(c) : glow(c)
      if (sp) ctx.drawImage(sp, x - s * 1.6, y - s * 1.6, s * 3.2, s * 3.2)
    }
    ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1
  }

  /** Reward cards: rise out of the open box (clipped by its front rim), spring into place, glow; points count up. */
  protected drawCards(now: number, S: number, sl: Slot) {
    const ctx = this.ctx, Lc = this.light(), [mx, my] = this.mouth
    for (let i = this.cards.length - 1; i >= 0; i--) {
      const c = this.cards[i], e = (now - c.at) / 1000
      if (e < 0) continue // a rare reward waits for its entrance
      c.vy = (c.vy + (1 - c.y) * 0.08) * 0.76; c.y += c.vy
      c.vs = (c.vs + (1 - c.s) * 0.12) * 0.72; c.s += c.vs
      let a = Math.min(1, e * 5), lift = 0, shrink = 1
      if (c.out) { const o = (now - c.out) / 380; if (o >= 1) { this.cards.splice(i, 1); continue } a *= 1 - o; lift = o * o * S * 0.4; shrink = 1 - 0.3 * o }
      const cb = this.cardBox
      const cw = cb ? cb.w : Math.min(S * 0.6, sl.w * 0.6), ch = cw * 1.08
      const ty = cb ? cb.y : this.full ? sl.y + sl.h * 0.3 : my - S * 0.55
      const y = my + (ty - my) * c.y - lift, x = cb ? cb.x : mx
      const sc = Math.max(0.05, c.s) * shrink
      ctx.save()
      // inside the box until it rises above the front rim
      ctx.beginPath(); ctx.rect(-1e4, -1e4, 2e4, this.rimY + 1e4); ctx.clip()
      // the light it rises in: a soft halo and slow rays in the chest's turquoise (quiet, the card is the subject)
      ctx.globalCompositeOperation = 'lighter'
      const g = glow(mix(Lc, this.T2, 0.3)), Rr = cw * (1.15 + 0.05 * Math.sin(e * 3))
      ctx.globalAlpha = a * 0.55; if (g) ctx.drawImage(g, x - Rr, y - Rr, Rr * 2, Rr * 2)
      const rs = rays(Lc, 10, 3)
      if (rs) { ctx.save(); ctx.translate(x, y); ctx.rotate(e * 0.3); ctx.globalAlpha = a * 0.3; ctx.drawImage(rs, -Rr * 1.2, -Rr * 1.2, Rr * 2.4, Rr * 2.4); ctx.restore() }
      ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = a
      ctx.translate(x, y); ctx.scale(sc, sc)
      // a GiveMitz card: white surface, the card radius (--r), a hairline (--line), a soft low shadow, Polin type in the inks
      const W = cw, H = ch, r = CARD_RADIUS * Math.min(1, W / 200)
      ctx.save(); ctx.shadowColor = 'rgba(8,9,14,0.45)'; ctx.shadowBlur = W * 0.12; ctx.shadowOffsetY = W * 0.04
      ctx.fillStyle = css(PAL.white); ctx.beginPath(); ctx.roundRect?.(-W / 2, -H / 2, W, H, r); ctx.fill(); ctx.restore()
      ctx.lineWidth = Math.max(1, W * 0.006); ctx.strokeStyle = css(PAL.line); ctx.beginPath(); ctx.roundRect?.(-W / 2, -H / 2, W, H, r); ctx.stroke()
      // the top of the card: a soft brand band behind the emblem
      ctx.save(); ctx.beginPath(); ctx.roundRect?.(-W / 2, -H / 2, W, H, r); ctx.clip()
      const band = ctx.createLinearGradient(0, -H / 2, 0, H * 0.06)
      band.addColorStop(0, css(PAL.sparkSoft)); band.addColorStop(1, css(PAL.white))
      ctx.fillStyle = band; ctx.fillRect(-W / 2, -H / 2, W, H * 0.56); ctx.restore()
      emblem(ctx, c.r, 0, -H * 0.17, W * 0.2, PAL.sparkSoft, PAL.sparkInk, true)
      let [big] = cardText(c.r)
      const small = cardText(c.r)[1]
      if (c.r.kind === 'points') { const q = c.full ? 1 : cl((e - 0.35) / (BOX_MOTION.countUp / 1000)); big = `+${Math.round(c.r.amount * (1 - Math.pow(1 - q, 3)))}` }
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.direction = c.r.kind === 'points' ? 'ltr' : 'rtl'
      let fs = W * (big.length > 9 ? 0.12 : c.r.kind === 'points' ? 0.2 : 0.15)
      const FONT = canvasFont()
      ctx.font = `700 ${fs}px ${FONT}`
      while ((ctx.measureText?.(big)?.width ?? 0) > W * 0.84 && fs > W * 0.08) { fs *= 0.9; ctx.font = `700 ${fs}px ${FONT}` }
      ctx.fillStyle = css(c.r.kind === 'points' ? PAL.sparkInk : PAL.inkDeep); ctx.fillText(big, 0, H * 0.18)
      ctx.font = `500 ${W * 0.085}px ${FONT}`; ctx.fillStyle = css(PAL.muted); ctx.fillText(small, 0, H * 0.35)
      ctx.direction = 'inherit'
      if (c.rare) {
        // a rare reward: a gold frame (the brand's sun) with a soft glow, and a "פרס נדיר" tag over the top edge
        ctx.save(); ctx.shadowColor = css(PAL.sun, 0.8); ctx.shadowBlur = W * 0.08
        ctx.lineWidth = Math.max(2, W * 0.026); ctx.strokeStyle = css(PAL.sun); ctx.beginPath(); ctx.roundRect?.(-W / 2, -H / 2, W, H, r); ctx.stroke(); ctx.restore()
        const tw = W * 0.5, th = W * 0.12
        ctx.fillStyle = css(PAL.sun); ctx.beginPath(); ctx.roundRect?.(-tw / 2, -H / 2 - th / 2, tw, th, th / 2); ctx.fill()
        ctx.fillStyle = css(PAL.inkDeep); ctx.font = `700 ${th * 0.56}px ${canvasFont()}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.direction = 'rtl'
        ctx.fillText('פרס נדיר', 0, -H / 2 + th * 0.04); ctx.direction = 'inherit'
      }
      const sw = (e - 0.5) / 0.6
      if (sw > 0 && sw < 1) {
        ctx.beginPath(); ctx.roundRect?.(-W / 2, -H / 2, W, H, r); ctx.clip()
        const x0 = -W + sw * W * 2.2, gg = ctx.createLinearGradient(x0, -H / 2, x0 + W * 0.5, H / 2)
        gg.addColorStop(0, 'rgba(79,216,191,0)'); gg.addColorStop(0.5, 'rgba(79,216,191,0.16)'); gg.addColorStop(1, 'rgba(79,216,191,0)')
        ctx.fillStyle = gg; ctx.fillRect(-W / 2, -H / 2, W, H)
      }
      ctx.restore()
      if (c.r.kind === 'points' && !c.full && e > 0.35 && e < 0.35 + BOX_MOTION.countUp / 1000 && Math.random() < 0.3) this.emit(x + (Math.random() - 0.5) * W * 0.6, y - H * 0.5, 1, 'glint', { speed: 1.5, color: '#e6fffb' })
    }
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'
  }

  /** Summary: a medallion per reward in an arc over the open box, popping in one by one, then gently bobbing. */
  protected drawSummary(now: number, S: number, sl: Slot) {
    const n = this.sum.length
    if (!n) return
    const ctx = this.ctx, Lc = mix(this.light(), this.T2, 0.35), R0 = S * (n > 4 ? 0.075 : 0.095), [mx, my] = this.mouth
    const spread = Math.min(1.25, 0.42 * (n - 1))
    for (let i = 0; i < n; i++) {
      const it = this.sum[i], e = (now - it.at) / 1000
      if (e < 0) continue
      const k = Math.min(1, e / 0.42), pop = k < 1 ? 1 + Math.sin(k * Math.PI) * 0.3 - (1 - k) * (1 - k) : 1
      const th = n === 1 ? 0 : -spread / 2 + (spread * i) / (n - 1)
      const x = mx + Math.sin(th) * S * 0.48, y = Math.max(sl.y + R0 * 1.25, my - S * 0.42) + (1 - Math.cos(th)) * S * 0.33 + Math.sin(now / 520 + i) * S * 0.009
      ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = Math.min(1, e * 4) * 0.5
      const g = glow(Lc); if (g) ctx.drawImage(g, x - R0 * 2.2, y - R0 * 2.2, R0 * 4.4, R0 * 4.4)
      ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = Math.min(1, e * 4)
      ctx.save(); ctx.translate(x, y); ctx.scale(Math.max(0.01, pop), Math.max(0.01, pop)); emblem(ctx, it.r, 0, 0, R0, PAL.white, PAL.sparkInk, true); ctx.restore()
      if (e < 0.05) this.emit(x, y, 6, 'glint', { speed: 2.4, color: '#ffffff' })
    }
    ctx.globalAlpha = 1
  }

  protected drawParticles(dt: number) {
    const ctx = this.ctx, u = this.unit
    for (const p of this.pool) {
      if (!p.on) continue
      p.life += dt
      if (p.life > p.max) { p.on = false; continue }
      p.vx *= Math.pow(DRAG[p.kind], dt); p.vy = p.vy * Math.pow(DRAG[p.kind], dt) + GRAV[p.kind] * u * dt
      if (p.kind === 'confetti') p.vx += Math.sin(p.life * 0.12 + p.r2) * 0.04 * u * dt
      p.x += p.vx * dt; p.y += p.vy * dt; p.r += p.vr * dt; p.r2 += p.vr2 * dt
      const alpha = Math.min(1, (1 - p.life / p.max) * 1.6)
      if (alpha <= 0.01) continue
      if (p.kind === 'coin' || p.kind === 'heart') {
        // solid pieces: a coin turning on its edge (light rim, darker face), a small heart that sways
        ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = alpha
        ctx.save(); ctx.translate(p.x, p.y)
        if (p.kind === 'coin') {
          const turn = Math.cos(p.r2), sx = Math.max(0.12, Math.abs(turn)), s = p.size
          ctx.scale(sx, 1)
          ctx.fillStyle = css(dark(p.rgb, 0.35)); ctx.beginPath(); ctx.arc(0, 0, s, 0, Math.PI * 2); ctx.fill()
          ctx.fillStyle = css(turn > 0 ? p.rgb : lite(p.rgb, 0.2)); ctx.beginPath(); ctx.arc(0, 0, s * 0.8, 0, Math.PI * 2); ctx.fill()
          ctx.fillStyle = css(lite(p.rgb, 0.6), 0.9); ctx.beginPath(); ctx.arc(-s * 0.25, -s * 0.3, s * 0.22, 0, Math.PI * 2); ctx.fill()
        } else {
          const s = p.size
          ctx.rotate(Math.sin(p.life * 0.08 + p.r2) * 0.35)
          ctx.fillStyle = p.color; ctx.beginPath(); ctx.moveTo(0, s * 0.9)
          ctx.bezierCurveTo(-s * 1.3, -s * 0.1, -s * 0.6, -s * 1.1, 0, -s * 0.4); ctx.bezierCurveTo(s * 0.6, -s * 1.1, s * 1.3, -s * 0.1, 0, s * 0.9); ctx.fill()
        }
        ctx.restore()
        continue
      }
      if (p.kind === 'ember') p.vx += Math.sin(p.life * 0.15 + p.r2) * 0.03 * u * dt
      if (p.kind !== 'confetti') {
        ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = p.kind === 'ember' ? alpha * (0.7 + 0.3 * Math.sin(p.life * 0.6 + p.r2)) : alpha
        if (p.kind === 'ember') {
          const g = glow(p.rgb), s = p.size * 2.2
          if (g) ctx.drawImage(g, p.x - s, p.y - s, s * 2, s * 2)
        } else if (p.kind === 'spark') {
          const g = glow(p.rgb), sp = Math.hypot(p.vx, p.vy), len = Math.max(p.size * 2, sp * 3), wd = p.size * 1.5
          if (g) { ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(Math.atan2(p.vy, p.vx)); ctx.drawImage(g, -len, -wd, len * 2, wd * 2); ctx.restore() }
        } else {
          const tw = twinkle(p.rgb), s = p.size * (p.kind === 'glint' ? 1.6 : 1.9) * (0.65 + 0.35 * Math.sin(p.life * 0.35 + p.r2))
          if (tw) { ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r * 0.15); ctx.drawImage(tw, -s, -s, s * 2, s * 2); ctx.restore() }
        }
        continue
      }
      ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = alpha
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r)
      const ty = Math.cos(p.r2), tx = Math.cos(p.r2 * 0.7 + 1)
      ctx.scale(Math.abs(tx) < 0.08 ? 0.08 : tx, Math.abs(ty) < 0.08 ? 0.08 : ty)
      ctx.fillStyle = ty * tx < 0 ? css(dark(p.rgb, 0.3)) : p.color
      ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2)
      ctx.restore()
    }
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'
  }
}

let shadowImg: Img | null | undefined
export function shadow(): Img | null {
  if (shadowImg !== undefined) return shadowImg
  shadowImg = null
  try {
    const O = (globalThis as unknown as { OffscreenCanvas?: new (w: number, h: number) => OffscreenCanvas }).OffscreenCanvas
    const cv = O ? new O(128, 64) : typeof document !== 'undefined' ? Object.assign(document.createElement('canvas'), { width: 128, height: 64 }) : null
    const g = cv?.getContext('2d') as unknown as CanvasRenderingContext2D | null
    if (cv && g) {
      const r = g.createRadialGradient(64, 64, 0, 64, 64, 64); r.addColorStop(0, 'rgba(8,9,14,0.95)'); r.addColorStop(0.45, 'rgba(8,9,14,0.5)'); r.addColorStop(1, 'rgba(8,9,14,0)')
      g.setTransform(1, 0, 0, 0.5, 0, 0); g.fillStyle = r; g.fillRect(0, 0, 128, 128); shadowImg = cv
    }
  } catch { shadowImg = null }
  return shadowImg
}
