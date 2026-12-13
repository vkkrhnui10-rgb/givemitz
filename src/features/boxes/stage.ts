/**
 * GiveMitz box stage (ws-boxes2): an original Canvas 2D renderer, no library. Bevelled 3D geometry is projected with
 * perspective and drawn in a stylised 2.5D "toy" look: crisp ink outlines per part, three-tone cel light with soft falloff,
 * smooth shading on round parts, glossy speculars, a rim light, material textures (wood, kraft, brushed gold, satin), a glass
 * shell with fresnel and refraction highlights, a glowing interior, a two-layer contact shadow. Light and particles are
 * pre-rendered sprites drawn additively. The rewards (decided by the server) rise out of the box on a beam as glowing cards.
 * Motion is springs and impulses, so every tap answers within one frame. Flashes are capped (photosensitivity).
 */
import type { BoxDesign, RevealItem } from '../../api/boxes'
import { add, avg, cross, css, dark, dot, hex, lite, mix, mul, norm, rot, sub, type Face, type RGB, type V } from './geo'
import { buildDesign, type DesignSpec, type Look, type PKind, type Part } from './designs'
import { glow, offscreen, rays, ring as ringSprite, texture, twinkle, type Img } from './fx'
import { Backdrop } from './backdrop'
import { EMBLEMS, type Mood } from './emblem'
import { canvasFont } from './palette'

export { hex, buildDesign }
export type { Look, DesignSpec }

// ---------- motion tokens (ms; tuned by eye on rendered clips, after the motion reference written for this feature) ----------
export const BOX_MOTION = {
  drop: 420, breathe: 1800, autoStep: 650, minStep: 220, windup: 300, burst: 520, finalPause: 420, hintAfter: 1300, countUp: 650, revealGap: 220,
} as const

/** "Size of the good deed" (not rarity, not chance): derived for display from the server's content. */
export type Tier = 1 | 2 | 3 | 4 | 5
export const TIERS: Record<Tier, { name: string; icon: string; rgb: RGB }> = {
  1: { name: 'ניצוץ', icon: '✦', rgb: [255, 232, 176] },
  2: { name: 'אור', icon: '☀️', rgb: [255, 210, 110] },
  3: { name: 'להבה', icon: '🔥', rgb: [255, 150, 74] },
  4: { name: 'כוכב', icon: '⭐', rgb: [96, 226, 206] },
  5: { name: 'מאור גדול', icon: '🌟', rgb: [206, 164, 255] },
}
/** Weight of one revealed item (display only). Points count by size, a physical prize counts most. */
export function itemWeight(r: { kind: string; amount?: number }): number {
  switch (r.kind) {
    case 'prize': return 5
    case 'code': return 3.2
    case 'points': return Math.min(4.5, 0.6 + (r.amount ?? 0) / 60)
    case 'badge': return 2.2
    case 'ticket': return 4
    case 'unlock_mission': return 2
    case 'content': return 1
    default: return 0.6
  }
}
/** A rare reward: a physical prize or a code (never points, however many). It gets its own entrance on the gift's reward screen.
 *  "Rare" says the reward is special, not how likely it was: every reward in a box is set in advance and given in full. */
export const isRare = (r: { kind: string }) => r.kind === 'prize' || r.kind === 'code'
export function tierOf(items: { kind: string; amount?: number }[]): Tier {
  const s = items.reduce((a, r) => a + itemWeight(r), 0)
  return s < 1.5 ? 1 : s < 3 ? 2 : s < 5 ? 3 : s < 8 ? 4 : 5
}

// ---------- light model ----------
const PITCH = -0.5, KEY = norm([-0.5, 0.78, -0.55]), RIM = norm([0.75, 0.3, 0.8]), WHITE: RGB = [255, 255, 255], COOL: RGB = [70, 60, 140]
const MAT: Record<string, [gloss: number, shin: number]> = { paint: [0.42, 26], satin: [0.5, 12], metal: [0.62, 34], iron: [0.45, 18], wood: [0.1, 10], paper: [0.04, 8], gem: [1.2, 46], glow: [0, 1], glass: [1, 60] }
const smooth = (x: number, a: number, b: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t) }
const TEX_A: Record<string, number> = { wood: 0.75, kraft: 0.55, brushed: 0.45, satin: 0.35, dots: 0.9 }

// ---------- particles ----------
interface Pt { on: boolean; x: number; y: number; vx: number; vy: number; life: number; max: number; size: number; color: string; rgb: RGB; kind: PKind; r: number; vr: number; r2: number; vr2: number; back: boolean; floor: number }
const GRAV: Partial<Record<PKind, number>> = { bubble: -0.05, ember: -0.06, mote: -0.012, glint: 0, heart: -0.02, star: 0.05 }
const DRAG: Partial<Record<PKind, number>> = { confetti: 0.962, paper: 0.958, curl: 0.962, streamer: 0.965, mote: 0.99, star: 0.95, spark: 0.955 }
const ADD = new Set<PKind>(['spark', 'ember', 'star', 'glint', 'mote'])

export interface StageState { mode: 'idle' | 'charge' | 'windup' | 'open' | 'done'; charge: number }
interface Ring { r: number; v: number; a: number; rgb: RGB; w: number }
interface Card { r: RevealItem; at: number; y: number; vy: number; s: number; vs: number; out: number; full: boolean }
export interface Slot { x: number; y: number; w: number; h: number }
type Pt2 = [number, number]

/** Low-end device guess (fewer particles, no camera shake). Runtime frame timing can also switch it on. */
const lowEnd = () => { const n = globalThis.navigator as (Navigator & { deviceMemory?: number }) | undefined; return !!n && ((n.hardwareConcurrency ?? 8) <= 4 || (n.deviceMemory ?? 8) <= 2) }
const rgbOf = (s: string): RGB => { if (s[0] === '#') return hex(s); const m = /(\d+)\D+(\d+)\D+(\d+)/.exec(s); return m ? [+m[1], +m[2], +m[3]] : [255, 255, 255] }

/** Short words for a reward card (the full text is in the page, read by screen readers). */
export function cardText(r: RevealItem): [string, string] {
  switch (r.kind) {
    case 'points': return [`+${r.amount}`, 'נקודות']
    case 'prize': return [r.name, 'פרס']
    case 'code': return [r.label, 'קוד מימוש']
    case 'badge': return [r.name, 'תג חדש']
    case 'ticket': return [`מספר ${r.number}`, `כרטיס הגרלה: ${r.label}`]
    case 'unlock_mission': return ['משימת בונוס', 'נפתחה לך']
    case 'content': return [r.title, 'לקריאה']
    case 'greeting': return ['ברכה', 'אישית בשבילך']
    default: return ['מילה טובה', 'בשבילך']
  }
}

/**
 * One stage per canvas. The caller drives the clock: `frame(now, dt)` draws everything (dt in 60 fps units).
 * Phase API used by the opener: enter() → tap(level) ×3 (+ upgrade(tier)) → windup() → burst(tier) → reveal(item) per reward →
 * summary(items); settle() jumps to the opened pose, reset() back to closed.
 * `full`: the canvas covers the whole screen behind the page and the box sits in the `slot` rectangle (set by the host);
 * otherwise the box fills the canvas (shelf thumbnails, owner preview).
 */
export class Stage {
  ctx: CanvasRenderingContext2D
  spec: DesignSpec
  parts: Part[]
  pool: Pt[]
  w = 0; h = 0; dpr = 1
  st: StageState = { mode: 'idle', charge: 0 }
  k = 0; kv = 0 // lid (0 closed, 1 open)
  sq = 0; sqv = 0 // squash (negative = squashed)
  wob = 0; wobv = 0 // wobble (radians, z)
  zoom = 1; zoomv = 0
  rattle = 0
  flash = 0; glow = 0; rays = 0; beam = 0; tierRgb: RGB | null = null; tier: Tier = 2; rings: Ring[] = []
  shakeAmp = 0; lift = 0; yaw = -0.4; t0 = 0; tNow = 0
  enterAt = 0; hint = false; rumble = false; rain = false; candles = 0
  quality: 'high' | 'low'
  compact: boolean
  full: boolean
  canvas: HTMLCanvasElement
  top: Pt2 = [0, 0]
  slot: Slot | null = null
  cards: Card[] = []
  sum: { r: RevealItem; at: number }[] = []
  private A = { x: 0, y: 0, s: 0, rv: 0, sv: 0 }
  private litAt: number[] = []
  private flashes: number[] = []
  private moteClock = 0
  private perf = { n: 0, sum: 0 }
  private geo: { gy: number; ty: number; fr: number }
  private pc: V[] = []
  private bd = new Backdrop()
  private solid: boolean[]
  private ow = 2
  private em: (g: CanvasRenderingContext2D, m: Mood) => void
  mood: Mood = { blink: 0, joy: 0, squint: 0, look: 0, t: 0 }
  constructor(canvas: HTMLCanvasElement, design: BoxDesign, look: Look, opts: { compact?: boolean; full?: boolean } = {}) {
    this.canvas = canvas
    this.em = EMBLEMS[design] ?? EMBLEMS.gift
    this.ctx = canvas.getContext('2d')!
    this.spec = buildDesign(design, look)
    this.parts = Array.from({ length: this.spec.parts }, () => ({ pivot: [0, 0, 0] as V, rx: 0, ry: 0, rz: 0, t: [0, 0, 0] as V, s: 1, alpha: 1 }))
    this.compact = !!opts.compact
    this.full = !!opts.full
    this.quality = lowEnd() ? 'low' : 'high'
    this.pool = Array.from({ length: this.compact ? 48 : 180 }, () => ({ on: false, x: 0, y: 0, vx: 0, vy: 0, life: 0, max: 1, size: 1, color: '#fff', rgb: WHITE, kind: 'spark' as PKind, r: 0, vr: 0, r2: 0, vr2: 0, back: false, floor: 1e9 }))
    // ground, mouth and footprint of the body (part 0)
    let gy = 9, ty = -9, fr = 0
    for (const f of this.spec.mesh.faces) if (f.part === 0) for (const p of f.pts) { gy = Math.min(gy, p[1]); ty = Math.max(ty, p[1]); fr = Math.max(fr, Math.hypot(p[0], p[2])) }
    this.geo = { gy, ty, fr }
    this.solid = this.parts.map((_, i) => !this.spec.mesh.faces.some((f) => f.part === i && f.mat === 'glass'))
    // rest centre of every part (parts are drawn far to near by it)
    this.pc = this.parts.map((_, i) => { const ps = this.spec.mesh.faces.filter((f) => f.part === i).flatMap((f) => f.pts); return ps.length ? avg(ps) : [0, 0, 0] })
    this.resize()
  }
  resize() {
    const r = this.canvas.getBoundingClientRect()
    this.dpr = Math.min(this.compact ? 1.5 : 2, globalThis.window?.devicePixelRatio || 1)
    this.w = Math.max(1, r.width); this.h = Math.max(1, r.height)
    this.canvas.width = Math.round(this.w * this.dpr); this.canvas.height = Math.round(this.h * this.dpr)
  }
  /** Where the box should sit (CSS px, relative to the canvas). The stage eases toward it. */
  setSlot(s: Slot | null) { this.slot = s }
  get scale() { return this.A.s || this.targetScale() }
  get cy() { return this.A.y || this.h * 0.56 }
  private targetScale() {
    if (!this.full || !this.slot) return Math.min(this.w, this.h) * (this.compact ? 0.5 : 0.42)
    return Math.min(this.slot.w * 0.46, this.slot.h * 0.42)
  }
  /** Is anything still moving? (lets a host stop its loop) */
  get busy() { return this.st.mode !== 'done' || this.flash > 0.01 || this.rings.length > 0 || this.pool.some((p) => p.on) || this.cards.length > 0 || this.sum.length > 0 }
  private get unit() { return this.scale / 150 }

  emit(x: number, y: number, n: number, kind: PKind, o: { spread?: number; speed?: number; back?: boolean; color?: string; up?: number } = {}) {
    const cols = this.spec.colors, u = this.unit
    const cap = (this.compact ? 0.35 : 1) * (this.quality === 'low' ? 0.5 : 1)
    const count = Math.max(n > 0 ? 1 : 0, Math.round(n * cap))
    let made = 0
    for (const p of this.pool) {
      if (made >= count) break
      if (p.on) continue
      const spread = o.spread ?? (kind === 'bubble' || kind === 'ember' ? 1.2 : 2.7)
      const a = -Math.PI / 2 + (Math.random() - 0.5) * spread
      const sp = (o.speed ?? (kind === 'coin' ? 6.5 : kind === 'spark' ? 10 : kind === 'mote' || kind === 'glint' ? 0.5 : 7.5)) * (0.45 + Math.random()) * u
      p.on = true; p.x = x; p.y = y; p.vx = Math.cos(a) * sp; p.vy = Math.sin(a) * sp - (o.up ?? (kind === 'streamer' ? 3 : 0)) * u; p.life = 0
      p.max = kind === 'mote' ? 110 + Math.random() * 90 : kind === 'glint' ? 34 + Math.random() * 20 : kind === 'spark' ? 30 + Math.random() * 30 : 65 + Math.random() * 70
      p.size = ((kind === 'coin' ? 8.5 : kind === 'streamer' ? 5 : kind === 'mote' ? 2 : kind === 'heart' ? 6 : kind === 'star' ? 7 : 4) + Math.random() * (kind === 'mote' ? 2 : 4)) * u
      p.color = o.color ?? (kind === 'coin' ? '#ffcc3a' : kind === 'ember' ? (Math.random() < 0.5 ? '#ffb347' : '#ffe08a') : kind === 'paper' ? (Math.random() < 0.6 ? '#d9a868' : '#fff3dc') : cols[made % cols.length])
      p.rgb = rgbOf(p.color)
      p.kind = kind; p.r = Math.random() * 6; p.vr = (Math.random() - 0.5) * 0.35; p.r2 = Math.random() * 6; p.vr2 = 0.08 + Math.random() * 0.22; p.back = !!o.back
      p.floor = kind === 'coin' ? this.groundY() + (Math.random() - 0.3) * this.scale * 0.25 : 1e9
      made++
    }
  }
  private groundY() { return this.cy - this.geo.gy * Math.cos(PITCH) * this.scale * 3.3 / 4.2 }
  private flashTo(v: number) {
    // never more than 3 flashes a second, never brighter than 0.6, never plain white (photosensitivity)
    const now = this.tNow; this.flashes = this.flashes.filter((x) => now - x < 1000)
    if (this.flashes.length >= 3) return
    this.flashes.push(now); this.flash = Math.max(this.flash, Math.min(0.6, v))
  }
  private ring(rgb: RGB, v = 1, w = 1) { if (this.rings.length < 6) this.rings.push({ r: this.scale * 0.3, v: this.scale * 0.06 * v, a: 1, rgb, w }) }
  private light(): RGB { return this.tierRgb ?? this.spec.light }

  // ---------- phase API ----------
  /** Entrance: the box drops in from above and lands with a squash and a bounce. */
  enter() { this.enterAt = this.tNow || -1 }
  /** One knock (level 1..3): instant squash, wobble, lid rattle, a short glow on the box; light grows per level. */
  tap(level: number) {
    const L = Math.max(1, Math.min(3, level))
    if (this.st.mode !== 'charge') this.st.mode = 'charge'
    this.st.charge = L / 3; this.hint = false
    this.sqv -= 0.08 + 0.025 * L
    this.wobv += (L % 2 ? 1 : -1) * (0.05 + 0.03 * L)
    this.rattle = 1; this.zoomv += 0.004 * L
    this.flashTo(0.12 + 0.05 * L)
    if (this.spec.candles) this.lightCandles([0, 3, 6, 8][L])
    const [x, y] = this.top
    this.emit(x, y, 4 + L * 4, 'spark', { speed: 4 + L, spread: 2.4 })
    if (L >= 2) this.emit(x, y, L * 2, 'glint', { speed: 3, color: css(this.light()) })
    this.ring(this.light(), 0.45 + 0.15 * L, 0.6)
  }
  /** The good deed is bigger than it looked: the glow changes colour with a flash and a shockwave ring (before the reveal). */
  upgrade(tier: Tier) {
    this.tier = tier; this.tierRgb = TIERS[tier].rgb
    this.flashTo(0.5); this.ring(this.tierRgb, 1.3, 1.4); this.ring(WHITE, 0.9, 0.6); this.sqv -= 0.12; this.wobv += 0.08
    const [x, y] = this.top; this.emit(x, y, 24, 'star', { color: css(this.tierRgb), speed: 6 })
  }
  /** Wind-up before the burst: the box sinks and squashes like a pressed spring; the camera leans in. */
  windup() { this.st.mode = 'windup'; this.rumble = false }
  /** The box bursts open: flash, light column, rings, a camera push-in, shake, design particles scaled by the tier. */
  burst(tier: Tier = this.tier) {
    this.tier = tier
    if (tier >= 4 && !this.tierRgb) this.tierRgb = TIERS[tier].rgb
    this.st.mode = 'open'; this.st.charge = 1; this.rumble = false
    this.kv = 0.1 + this.spec.lid[0] * 0.6; this.sqv += 0.24; this.zoomv += 0.035
    this.flashTo(0.38 + 0.045 * tier); this.beam = 1; this.glow = 1.2
    this.ring(this.light(), 1.1, 1.6); if (tier >= 3) this.ring(WHITE, 1.7, 0.7)
    if (!this.compact && this.quality === 'high') this.shakeAmp = [0, 3, 5, 7, 9][tier - 1] * this.unit
    if (this.spec.candles) this.lightCandles(8)
    const mult = [0.5, 0.68, 0.85, 1, 1.15][tier - 1]
    const [x, y] = this.top
    const before = this.pool.filter((p) => p.on).length
    this.spec.burst(x, y + this.scale * 0.1, this)
    const made = this.pool.filter((p) => p.on).length - before, keep = Math.round(made * mult)
    let drop = made - keep
    for (let i = this.pool.length - 1; i >= 0 && drop > 0; i--) if (this.pool[i].on && this.pool[i].life === 0) { this.pool[i].on = false; drop-- }
    this.emit(x, y, 14 + tier * 4, 'spark', { speed: 12, color: css(lite(this.light(), 0.4)) })
    this.emit(x, y, 6 + tier * 2, 'glint', { speed: 3, color: '#ffffff' })
    this.rain = tier >= 5
  }
  /** A reward rises out of the box on the beam as a glowing card (the previous one floats away). */
  reveal(r: RevealItem) {
    for (const c of this.cards) if (!c.out) c.out = this.tNow || 1
    const big = itemWeight(r) >= 2.2
    this.cards.push({ r, at: this.tNow || 1, y: 0, vy: -0.02, s: 0.15, vs: 0, out: 0, full: false })
    this.beam = Math.max(this.beam, 0.75); this.glow = Math.max(this.glow, 1)
    const [x, y] = this.top
    this.emit(x, y - this.scale * 0.2, big ? 22 : 12, big ? 'star' : 'glint', { speed: big ? 5.5 : 3.5, color: css(lite(this.light(), 0.3)) })
    this.ring(this.light(), big ? 1 : 0.7, big ? 1.1 : 0.6)
    if (big) this.flashTo(0.22)
  }
  /** Compatibility: a small sparkle (no card). */
  pop(big = false) { const [x, y] = this.top; this.emit(x, y - this.scale * 0.3, big ? 22 : 12, big ? 'star' : 'glint', { speed: big ? 5 : 3.5 }) }
  /** Points on the current card: show the final amount now (the participant tapped). */
  completeCard() { const c = this.cards[this.cards.length - 1]; if (c) c.full = true }
  /** Everything that came out, as small medallions in an arc over the open box. */
  summary(items: RevealItem[], instant = false) {
    const at = instant ? -1e6 : this.tNow || 1
    for (const c of this.cards) if (!c.out) c.out = this.tNow || 1
    if (instant) this.cards = []
    this.sum = items.map((r, i) => ({ r, at: at + i * 80 }))
  }
  /** Jump straight to the opened pose (skip / reduced motion). */
  settle() {
    this.st.mode = 'done'; this.st.charge = 1; this.k = 1; this.kv = 0; this.rays = 1; this.glow = 1; this.flash = 0; this.beam = 0; this.rings = []
    this.sq = this.sqv = this.wob = this.wobv = this.zoomv = 0; this.zoom = 1; this.shakeAmp = 0; this.rumble = false; this.enterAt = 0
    for (const p of this.pool) p.on = false
    if (this.spec.candles) { this.candles = 8; this.litAt = Array(9).fill(-1e6) }
    this.cards = []
  }
  /** Back to the closed idle pose (owner preview). */
  reset() { this.settle(); this.st = { mode: 'idle', charge: 0 }; this.k = 0; this.rays = 0; this.glow = 0; this.candles = 0; this.litAt = []; this.tierRgb = null; this.rain = false; this.sum = [] }
  private lightCandles(n: number) {
    for (let i = this.candles; i < n; i++) this.litAt[i + 1] = (this.tNow || 1) + (i - this.candles) * 70
    this.candles = Math.max(this.candles, n)
  }

  /** Lit colour of a face for a view-space normal `n`; `v` points from the face to the camera. */
  private shade(f: Face, n: V, v: V): RGB {
    const [gloss, shin] = MAT[f.mat] ?? MAT.paint
    let d = dot(n, KEY); if (f.two) d = Math.abs(d)
    // three tones with soft steps (cel), the shadow tone shifted cool
    const s = smooth(d, -0.08, 0.1) * 0.5 + smooth(d, 0.4, 0.56) * 0.5
    let c = mul(f.c as unknown as V, 0.6 + 0.46 * s + 0.08 * Math.max(0, dot(n, v))) as unknown as RGB
    c = mix(c, COOL, (1 - s) * 0.16)
    if (f.mat === 'metal' || f.mat === 'iron') {
      // a fake environment: bright sky above the horizon of the reflection, dark floor below
      const ry = 2 * dot(n, v) * n[1] - v[1]
      c = mix(dark(f.c, f.mat === 'iron' ? 0.55 : 0.42), lite(f.c, 0.06), smooth(ry, -0.25, 0.35))
      c = mix(c, COOL, (1 - s) * 0.12)
    }
    if (f.edge && d > 0.15) c = lite(c, 0.16)
    if (n[1] > 0.3 && f.mat !== 'metal' && f.mat !== 'gem') c = lite(c, (n[1] - 0.3) * 0.3) // the top face reads lighter (toy look)
    const rimK = Math.pow(1 - Math.max(0, dot(n, v)), 3) * Math.max(0, dot(n, RIM) + 0.35)
    if (rimK > 0.01) c = mix(c, lite(this.light(), 0.35), Math.min(0.75, rimK * 0.9))
    if (gloss > 0) {
      const hv = norm(add(KEY, v)), sp = Math.pow(Math.max(0, dot(n, hv)), shin) * gloss
      if (sp > 0.004) c = mix(c, [255, 252, 240], Math.min(0.92, sp))
    }
    return c
  }

  /** Draw one frame. `dt` in 60 fps units. */
  frame(time: number, dt = 1) {
    const { ctx, w, h, dpr } = this
    if (!this.t0) this.t0 = time
    this.tNow = time
    const t = (time - this.t0) / 1000
    const mode = this.st.mode, opened = mode === 'open' || mode === 'done', charging = mode === 'charge', idle = mode === 'idle'
    if (dt > 0 && !this.compact && this.quality === 'high' && this.perf.n < 60) { this.perf.n++; this.perf.sum += dt; if (this.perf.n === 60 && this.perf.sum / 60 > 1.4) this.quality = 'low' }
    if (this.enterAt === -1) this.enterAt = time

    // --- springs ---
    const [ks, kd] = this.spec.lid
    this.kv = (this.kv + ((opened ? 1 : 0) - this.k) * ks * dt) * Math.pow(kd, dt); this.k += this.kv * dt
    if (mode === 'done' && Math.abs(1 - this.k) < 0.002) { this.k = 1; this.kv = 0 }
    const sqT = mode === 'windup' ? -0.14 : charging ? -0.025 * this.st.charge : 0
    this.sqv = (this.sqv + (sqT - this.sq) * 0.32 * dt) * Math.pow(0.72, dt); this.sq += this.sqv * dt
    // anticipation: a quick side-to-side wiggle in the wind-up (and a nervous one at full charge) before it bursts
    const wobT = mode === 'windup' ? Math.sin(t * 24) * 0.07 : charging && this.st.charge > 0.9 ? Math.sin(t * 15) * 0.025 : 0
    this.wobv = (this.wobv + (wobT - this.wob) * 0.28 * dt) * Math.pow(0.8, dt); this.wob += this.wobv * dt
    const live = this.cards.some((c) => !c.out)
    const zT = mode === 'windup' ? 1.07 : mode === 'open' && !live && !this.sum.length ? 1.05 : 1
    this.zoomv = (this.zoomv + (zT - this.zoom) * 0.12 * dt) * Math.pow(0.72, dt); this.zoom += this.zoomv * dt
    this.rattle *= Math.pow(0.86, dt)
    this.flash *= Math.pow(0.84, dt); this.beam += ((live ? 0.7 : 0) - this.beam) * 0.04 * dt; this.shakeAmp *= Math.pow(0.86, dt)
    const glowT = opened ? 0.85 : mode === 'windup' ? 1 : charging ? [0.2, 0.45, 0.72, 1][Math.round(this.st.charge * 3)] : idle ? 0.16 : 0
    this.glow += (glowT - this.glow) * 0.1 * dt
    const raysT = opened ? 1 : mode === 'windup' ? 0.9 : charging ? (this.st.charge > 0.6 ? 0.62 : this.st.charge > 0.3 ? 0.34 : 0.08) : 0
    this.rays += (raysT - this.rays) * 0.07 * dt
    if (this.rumble || mode === 'windup') this.wobv += (Math.random() - 0.5) * 0.022 * dt
    // the character: blinks and glances while waiting, squeezes its eyes at a knock and in the wind-up, beams once open
    const bph = t % 3.4, M = this.mood
    M.t = t; M.blink = dt && bph < 0.16 ? Math.sin((bph / 0.16) * Math.PI) : 0; M.joy = opened ? 1 : 0
    M.squint = mode === 'windup' || this.rattle > 0.25 ? 1 : 0; M.look = idle && dt ? Math.sin(t * 0.7) * 0.8 : 0

    // --- where the box sits (it makes room for the cards, then for the summary) ---
    const A = this.A, sl = this.full && this.slot ? this.slot : { x: 0, y: 0, w, h }
    A.rv += ((live ? 1 : 0) - A.rv) * Math.min(1, 0.1 * dt); A.sv += ((this.sum.length ? 1 : 0) - A.sv) * Math.min(1, 0.1 * dt)
    const tS = this.targetScale() * (1 - 0.3 * A.rv - 0.12 * A.sv)
    const tY = sl.y + sl.h * (this.compact ? 0.56 : 0.58 + 0.16 * A.rv + 0.1 * A.sv)
    const tX = sl.x + sl.w / 2
    if (!A.s || !dt) { A.s = tS; A.x = tX; A.y = tY } else { const e = Math.min(1, 0.14 * dt); A.s += (tS - A.s) * e; A.x += (tX - A.x) * e; A.y += (tY - A.y) * e }
    const S = A.s, cx = A.x, cy = A.y

    // entrance drop (accelerating fall, then a squash on landing and a puff of dust)
    let drop = 0
    if (this.enterAt > 0) {
      const e = (time - this.enterAt) / BOX_MOTION.drop
      if (e < 1) drop = (1 - e * e * e) * 1.9
      else { this.enterAt = 0; this.sqv -= 0.18; this.wobv += 0.03; this.emit(cx, this.groundY(), 8, 'mote', { speed: 2.5, spread: 3, color: css(lite(this.spec.light, 0.3)) }) }
    }
    const breathe = idle ? 0.015 * (1 + Math.sin((t * Math.PI * 2 * 1000) / BOX_MOTION.breathe)) : 0
    let float = idle ? Math.sin(t * 1.6) * 0.05 : 0
    if (idle && this.spec.hop) { const ph = t % 2.6; if (ph < 0.35) { float += Math.sin((ph / 0.35) * Math.PI) * 0.12; if (ph < 0.02) this.sqv -= 0.05 } }
    if (this.spec.spin && mode !== 'done') this.yaw += this.spec.spin * (charging ? 3 + this.st.charge * 5 : mode === 'windup' ? 9 : opened ? 2 : 1) * 0.016 * dt
    else this.yaw += ((idle ? -0.4 + Math.sin(t * 0.7) * 0.13 : -0.34) - this.yaw) * 0.04 * dt
    this.lift += ((opened ? -0.22 : mode === 'windup' ? -0.06 : 0) - this.lift) * 0.08 * dt
    for (const p of this.parts) { p.pivot = [0, 0, 0]; p.rx = p.ry = p.rz = 0; p.t = [0, 0, 0]; p.s = 1; p.alpha = 1 }
    const k = Math.max(-0.05, this.k)
    this.spec.open(Math.max(k, 0), t, this.parts)
    if (k < 0.02 && (idle || charging)) this.spec.idle(t, this.parts)
    // a solid part that leaves (a lid flying off) shrinks away instead of turning see-through (no ghosted outlines)
    for (let i = 1; i < this.parts.length; i++) { const p = this.parts[i]; if (this.solid[i] && p.alpha < 1) { p.s *= 0.25 + 0.75 * p.alpha; p.alpha = p.alpha > 0.12 ? 1 : 0 } }
    const chatter = (this.rattle * 0.07 + (charging ? this.st.charge * 0.012 : 0) + (mode === 'windup' ? 0.02 : 0)) * (k < 0.2 ? 1 : 0)
    for (let i = 1; i < this.parts.length; i++) { this.parts[i].t[1] += chatter * Math.abs(Math.sin(t * 47 + i * 1.7)); this.parts[i].rz += chatter * 0.6 * Math.sin(t * 39 + i) }

    // --- camera (push-in at the burst, shake) ---
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, w, h)
    if (!this.compact) this.bd.draw(ctx, w, h, dt, this.spec.bg, rgbOf(this.spec.bg[0]), this.light(), cx, cy - S * 0.35, S, this.glow + (charging ? this.st.charge * 0.4 : 0), this.zoom, this.quality === 'low')
    const sh = this.shakeAmp > 0.2 ? this.shakeAmp : 0
    const jitter = charging && this.st.charge > 0.9 && this.quality === 'high' && !this.compact ? 2.2 * this.unit : 0
    const ox = sh * Math.sin(time * 0.061) * Math.cos(time * 0.023) + (jitter ? (Math.random() - 0.5) * jitter : 0), oy = sh * Math.cos(time * 0.053) * Math.sin(time * 0.031)
    const fy = cy - S * 0.3
    ctx.translate(cx + ox, fy + oy); ctx.scale(this.zoom, this.zoom); ctx.translate(-cx, -fy)
    const L = this.light(), Ls = css(L)
    const lift0 = float + this.lift + drop
    const f = S * 3.3, D = 4.2, pitch = PITCH
    const s1 = 1 + breathe, sx = s1 * (1 - this.sq * 0.6), sy = s1 * (1 + this.sq), tilt = this.wob, gy0 = this.geo.gy
    const tf = (p: V, part: Part): V => {
      let q = add(rot(sub(p, part.pivot), part.rx, part.ry, part.rz), part.pivot)
      if (part.s !== 1) q = mul(q, part.s)
      q = add(q, part.t)
      q = [q[0] * sx, (q[1] - gy0) * sy + gy0 + lift0, q[2] * sx]
      return rot(rot(rot(q, 0, 0, tilt), 0, this.yaw, 0), pitch, 0, 0)
    }
    const tn = (n: V, part: Part): V => rot(rot(rot(rot(n, part.rx, part.ry, part.rz), 0, 0, tilt), 0, this.yaw, 0), pitch, 0, 0)
    const proj = (v: V): Pt2 => { const z = v[2] + D; return [cx + (v[0] * f) / z, cy - (v[1] * f) / z] }
    const tp = proj(tf([0, this.geo.ty, 0], this.parts[0])); this.top = [tp[0], tp[1]]
    const mouth = this.top

    // --- light behind the box: a wide halo, then god rays (two counter-rotating wheels) ---
    ctx.globalCompositeOperation = 'lighter'
    if (this.glow > 0.02) {
      const g = glow(L), R = S * (1.7 + 0.6 * this.glow + (opened ? 0.5 : 0))
      ctx.globalAlpha = Math.min(1, this.glow * 0.5)
      if (g) ctx.drawImage(g, cx - R, mouth[1] - R * 0.92, R * 2, R * 2)
    }
    if (this.rays > 0.01) {
      const R = Math.min(Math.max(w, h) * 0.75, S * 4.2), layers: [number, number, number, number][] = this.quality === 'low' ? [[14, 0.12, 1, 1]] : [[14, 0.12, 1, 1], [9, -0.08, 0.7, 2]]
      for (const [n, speed, a, seed] of layers) {
        const sp = rays(L, n, seed), spin = t * speed * (charging ? 1 + this.st.charge * 2.5 : mode === 'windup' ? 4 : 1)
        ctx.save(); ctx.translate(mouth[0], mouth[1] - S * 0.1); ctx.rotate(spin); ctx.globalAlpha = Math.min(1, this.rays * a * (opened ? 1 : 0.8))
        if (sp) ctx.drawImage(sp, -R, -R, R * 2, R * 2)
        ctx.restore()
      }
    }
    // the floor: a soft pool of light under the box
    const gy = this.groundY(), fr = this.geo.fr * f / D
    {
      const g = glow(mix(L, this.spec.light, 0.5)), R = fr * (2 + this.glow * 0.8)
      ctx.globalAlpha = 0.14 + this.glow * 0.22
      if (g) ctx.drawImage(g, cx - R, gy - R * 0.32, R * 2, R * 0.64)
    }
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'
    // ambient motes (behind the box) while idle or charging; a slow rain of light for the biggest deeds
    if (!opened || this.rain) {
      this.moteClock += dt
      const every = this.rain ? 4 : this.compact ? 46 : idle ? 22 : 9
      if (this.moteClock >= every) {
        this.moteClock = 0
        if (this.rain) this.emit(cx + (Math.random() - 0.5) * w * 0.95, -8, 1, 'glint', { speed: 0.4, color: Ls, spread: 0.4 })
        else this.emit(cx + (Math.random() - 0.5) * S * 2, cy + S * (0.1 + Math.random() * 0.4), 1, this.spec.mote, { back: true, color: this.spec.moteColor, speed: 0.6 })
      }
    }
    this.drawParticles(dt, true)
    if (this.spec.candles) this.drawCandles(t, cx, mouth[1] - S * 0.62 - lift0 * f / D * 0.3, S)

    // contact shadow: a wide soft penumbra and a tight dark core (both shrink while the box floats)
    {
      const up = Math.max(0, lift0), a = Math.max(0.15, 1 - up * 1.6), sc = 1 - Math.min(0.45, up * 0.5)
      const sh0 = shadowSprite()
      if (sh0) {
        ctx.globalAlpha = 0.55 * a; ctx.drawImage(sh0, cx - fr * 1.5 * sc, gy - fr * 0.42 * sc, fr * 3 * sc, fr * 0.84 * sc)
        ctx.globalAlpha = 0.75 * a; ctx.drawImage(sh0, cx - fr * 0.95 * sc, gy - fr * 0.2 * sc, fr * 1.9 * sc, fr * 0.4 * sc)
        ctx.globalAlpha = 1
      }
      if (this.hint && idle && !this.compact) {
        const ph = (t * 0.9) % 1
        ctx.save(); ctx.translate(cx, gy); ctx.scale(1, 0.3)
        ctx.globalAlpha = 0.6 * (1 - ph); ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 7
        ctx.beginPath(); ctx.arc(0, 0, fr * (1.1 + ph * 0.6), 0, Math.PI * 2); ctx.stroke(); ctx.restore(); ctx.globalAlpha = 1
      }
    }

    // --- the box: parts far to near (glass last), each with an ink outline under its lit faces ---
    type Drawn = { f: Face; P: Pt2[]; z: number; n: V; v: V }
    const byPart = this.parts.map((_, i) => ({ i, z: 0, glass: false, list: [] as Drawn[] }))
    for (const face of this.spec.mesh.faces) {
      const part = this.parts[face.part]
      if (part.alpha <= 0.02) continue
      const p = face.pts.map((q) => tf(q, part))
      const c = avg(p), view: V = [c[0], c[1], c[2] + D]
      const n = face.n ? norm(tn(face.n, part)) : norm(cross(sub(p[1], p[0]), sub(p[2], p[0])))
      if (!face.two && face.mat !== 'glass' && dot(n, view) >= 0) continue
      const bp = byPart[face.part]
      if (face.mat === 'glass') bp.glass = true
      bp.list.push({ f: face, P: p.map(proj), z: c[2], n, v: norm(mul(view, -1)) })
    }
    for (const bp of byPart) bp.z = tf(this.pc[bp.i], this.parts[bp.i])[2] + (this.spec.zb?.[bp.i] ?? 0)
    const order = byPart.filter((b) => b.list.length).sort((a, b) => (a.glass === b.glass ? b.z - a.z : a.glass ? 1 : -1))
    const ow = (this.ow = Math.max(2, S * 0.03)), ink = css(this.spec.ink)
    for (const bp of order) {
      const part = this.parts[bp.i]
      bp.list.sort((a, b) => b.z - a.z)
      if (bp.glass) { this.drawGlass(bp.list.map((x) => x.P), part.alpha, S); continue }
      ctx.globalAlpha = part.alpha
      ctx.beginPath()
      for (const d of bp.list) { const P = d.P; ctx.moveTo(P[0][0], P[0][1]); for (let i = 1; i < P.length; i++) ctx.lineTo(P[i][0], P[i][1]); ctx.closePath() }
      ctx.lineJoin = 'round'; ctx.lineWidth = ow * 2; ctx.strokeStyle = ink; ctx.stroke()
      for (const d of bp.list) this.drawFace(d.f, d.P, d.n, d.v, part, tn)
      if (this.spec.em.part === bp.i && !this.spec.em.late) this.drawEmblem(part, tf, tn, proj, t)
    }
    if (this.spec.em.late) this.drawEmblem(this.parts[this.spec.em.part], tf, tn, proj, t)
    ctx.globalAlpha = 1

    // the light inside: a glow pouring out of the open box, and a soft column rising from it
    ctx.globalCompositeOperation = 'lighter'
    if (k > 0.05) {
      const g = glow(lite(L, 0.2)), R = fr * (1.25 + 0.2 * Math.sin(t * 3))
      ctx.globalAlpha = Math.min(1, k) * (0.55 + this.glow * 0.3)
      if (g) { ctx.drawImage(g, mouth[0] - R, mouth[1] - R * 0.5, R * 2, R); ctx.drawImage(g, mouth[0] - R * 0.6, mouth[1] - R * 0.6, R * 1.2, R * 1.2) }
    }
    if (this.beam > 0.02) {
      const bw = fr * (0.55 + this.beam * 0.35), top = mouth[1] - h
      ctx.globalAlpha = 1
      for (const [wk, a] of [[1, 0.35], [0.45, 0.6]] as const) {
        const g = ctx.createLinearGradient(0, mouth[1], 0, top)
        g.addColorStop(0, css(lite(L, 0.5), a * this.beam)); g.addColorStop(0.35, css(L, a * 0.5 * this.beam)); g.addColorStop(1, css(L, 0))
        ctx.fillStyle = g
        ctx.beginPath(); ctx.moveTo(mouth[0] - bw * 0.5 * wk, mouth[1]); ctx.lineTo(mouth[0] + bw * 0.5 * wk, mouth[1]); ctx.lineTo(mouth[0] + bw * 1.3 * wk, top); ctx.lineTo(mouth[0] - bw * 1.3 * wk, top); ctx.closePath(); ctx.fill()
      }
    }
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'
    if (charging || mode === 'windup') {
      const rate = (mode === 'windup' ? 0.7 : 0.08 + this.st.charge * 0.32) * dt
      if (Math.random() < rate) this.emit(mouth[0] + (Math.random() - 0.5) * fr * 1.6, mouth[1] + S * 0.04, 1, 'spark', { speed: 2.5, spread: 1.4, color: css(lite(L, 0.3)) })
    }
    // rewards: the cards on the beam, then the medallions of the summary
    this.drawCards(time, S, cx, mouth, sl)
    this.drawSummary(time, S, cx, mouth, sl)
    this.drawParticles(dt, false)
    // shockwave rings
    ctx.globalCompositeOperation = 'lighter'
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i]
      r.r += r.v * dt; r.v *= Math.pow(0.93, dt); r.a *= Math.pow(0.91, dt)
      if (r.a < 0.03) { this.rings.splice(i, 1); continue }
      const rs = ringSprite(r.rgb), R = r.r
      ctx.globalAlpha = Math.min(1, r.a * r.w)
      if (rs) ctx.drawImage(rs, mouth[0] - R, mouth[1] + S * 0.05 - R * 0.42, R * 2, R * 0.84)
    }
    // flash: a tinted radial bloom (no hard edges, never plain white), capped at 0.6
    if (this.flash > 0.01) {
      const R = Math.max(w, h) * 0.8, g = glow(mix(WHITE, L, 0.35))
      ctx.globalAlpha = Math.min(0.6, this.flash)
      if (g) ctx.drawImage(g, mouth[0] - R, mouth[1] - R, R * 2, R * 2)
    }
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'
  }

  /** The character emblem, mapped onto its surface (affine) or facing the camera; it bobs while idle and pops at a knock. */
  private drawEmblem(part: Part, tf: (p: V, q: Part) => V, tn: (n: V, q: Part) => V, proj: (v: V) => Pt2, t: number) {
    const E = this.spec.em, ctx = this.ctx, a = tf(E.at, part), A = proj(a)
    let al = part.alpha
    if (!E.bill) { const c = dot(norm(tn(E.n, part)), norm([a[0], a[1], a[2] + 4.2])); if (c > -0.12) return; al *= Math.min(1, (-c - 0.12) * 6) }
    const X = proj(E.bill ? add(a, [E.ex[0], 0, 0]) : tf(add(E.at, E.ex), part)), Y = E.bill ? [A[0], A[1] + X[0] - A[0]] : proj(tf(add(E.at, E.ey), part))
    const ph = t % 2.6, hop = this.st.mode === 'idle' && ph < 0.3 ? Math.sin((ph / 0.3) * Math.PI) * 0.09 : 0, k = 1 + hop + this.rattle * 0.14
    ctx.save(); ctx.globalAlpha = al
    ctx.transform((X[0] - A[0]) / 50, (X[1] - A[1]) / 50, (Y[0] - A[0]) / 50, (Y[1] - A[1]) / 50, A[0], A[1])
    ctx.translate(0, -hop * 40); ctx.scale(k, k)
    this.em(ctx, this.mood)
    ctx.restore()
  }

  /** One face: lit fill with falloff (or smooth shading across round parts), the material texture, gloss and a decal. */
  private drawFace(f: Face, P: Pt2[], n: V, v: V, part: Part, tn: (n: V, p: Part) => V) {
    const ctx = this.ctx
    const path = () => { ctx.beginPath(); ctx.moveTo(P[0][0], P[0][1]); for (let i = 1; i < P.length; i++) ctx.lineTo(P[i][0], P[i][1]); ctx.closePath() }
    let minx = 1e9, maxx = -1e9, miny = 1e9, maxy = -1e9
    for (const [x, y] of P) { if (x < minx) minx = x; if (x > maxx) maxx = x; if (y < miny) miny = y; if (y > maxy) maxy = y }
    const area = (maxx - minx) * (maxy - miny)
    let fill: string | CanvasGradient
    if (f.mat === 'glow') {
      // the light inside: hot centre, saturated body, a darker inner rim (depth)
      const L = this.light(), x0 = (minx + maxx) / 2, y0 = (miny + maxy) / 2, R = Math.max(1, Math.max(maxx - minx, maxy - miny) * 0.62)
      const g = ctx.createRadialGradient(x0, y0, 0, x0, y0, R), k = Math.min(1, 0.45 + this.glow * 0.6 + this.k * 0.3)
      g.addColorStop(0, css(mix(lite(L, 0.75), WHITE, k * 0.6))); g.addColorStop(0.55, css(mix(dark(L, 0.25), lite(L, 0.2), k))); g.addColorStop(1, css(dark(mix(L, f.c, 0.4), 0.45)))
      fill = g
    } else if (f.vn && area > 60) {
      // smooth: shade at both side edges and the middle, blended across the face
      const nA = norm(tn(f.vn[0], part)), nB = norm(tn(f.vn[1], part)), nM = norm(add(nA, nB))
      const g = ctx.createLinearGradient((P[0][0] + P[3][0]) / 2, (P[0][1] + P[3][1]) / 2, (P[1][0] + P[2][0]) / 2, (P[1][1] + P[2][1]) / 2)
      g.addColorStop(0, css(this.shade(f, nA, v))); g.addColorStop(0.5, css(this.shade(f, nM, v))); g.addColorStop(1, css(this.shade(f, nB, v)))
      fill = g
    } else {
      const c = this.shade(f, n, v)
      if (area > 500) {
        // falloff: vertical faces darken toward the bottom (occlusion), top faces from the light corner to the far one
        const vert = Math.abs(n[1]) < 0.55
        const g = vert ? ctx.createLinearGradient(0, miny, 0, maxy) : ctx.createLinearGradient(minx, miny, maxx, maxy)
        g.addColorStop(0, css(lite(c, vert ? 0.07 : 0.1))); g.addColorStop(1, css(dark(c, vert ? 0.2 : 0.1)))
        fill = g
      } else fill = css(c)
    }
    path(); ctx.fillStyle = fill; ctx.fill(); ctx.strokeStyle = fill; ctx.lineWidth = 0.8; ctx.stroke()
    if (P.length < 4 || area < 120) return
    const tex = f.tex && this.quality === 'high' ? texture(f.tex) : null
    if (tex || f.dec) {
      const [p0, p1, , p3] = P
      ctx.save(); path(); ctx.clip()
      ctx.transform((p1[0] - p0[0]) / 100, (p1[1] - p0[1]) / 100, (p3[0] - p0[0]) / 100, (p3[1] - p0[1]) / 100, p0[0], p0[1])
      const ga = ctx.globalAlpha
      if (tex) {
        ctx.globalCompositeOperation = f.tex === 'dots' ? 'source-over' : 'multiply'; ctx.globalAlpha = ga * (TEX_A[f.tex!] ?? 0.5)
        ctx.drawImage(tex, 0, 0, 100, 100)
        ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = ga
      }
      f.dec?.(ctx)
      ctx.restore()
    }
    // a glossy streak across big shiny faces that face the light; a soft inner glow along the edges of big faces
    const gl = area > 900 && (f.mat === 'paint' || f.mat === 'metal' || f.mat === 'satin') && dot(n, KEY) > 0.25
    const ig = area > 900 && this.quality === 'high' && f.mat !== 'glow' && f.mat !== 'gem'
    if (gl || ig) {
      ctx.save(); path(); ctx.clip()
      if (gl) {
        const g = ctx.createLinearGradient(minx, miny, maxx, maxy), o = 0.25 + 0.1 * Math.sin(this.yaw * 3)
        g.addColorStop(Math.max(0, o - 0.12), 'rgba(255,255,255,0)'); g.addColorStop(o, `rgba(255,255,255,${f.mat === 'metal' ? 0.32 : 0.2})`); g.addColorStop(o + 0.08, 'rgba(255,255,255,0)')
        ctx.fillStyle = g; ctx.fillRect(minx, miny, maxx - minx, maxy - miny)
      }
      if (ig) { ctx.strokeStyle = css(lite(this.shade(f, n, v), 0.55), 0.3); ctx.lineWidth = this.ow * 1.8; ctx.stroke() }
      ctx.restore()
    }
  }

  /** Glass shell: one silhouette with fresnel edges, a crescent highlight, a sharp glint and a refracted caustic. */
  private drawGlass(polys: Pt2[][], alpha: number, S: number) {
    const ctx = this.ctx, H = hull(polys.flat())
    if (H.length < 3) return
    let minx = 1e9, maxx = -1e9, miny = 1e9, maxy = -1e9
    for (const [x, y] of H) { minx = Math.min(minx, x); maxx = Math.max(maxx, x); miny = Math.min(miny, y); maxy = Math.max(maxy, y) }
    const cx = (minx + maxx) / 2, cy = (miny + maxy) / 2, R = Math.max(maxx - minx, maxy - miny) / 2
    const path = () => { ctx.beginPath(); ctx.moveTo(H[0][0], H[0][1]); for (const p of H) ctx.lineTo(p[0], p[1]); ctx.closePath() }
    ctx.save(); ctx.globalAlpha = alpha
    const g = ctx.createRadialGradient(cx - R * 0.15, cy - R * 0.1, R * 0.1, cx, cy, R * 1.02)
    g.addColorStop(0, 'rgba(220,240,255,0.05)'); g.addColorStop(0.7, 'rgba(200,228,255,0.1)'); g.addColorStop(0.93, 'rgba(225,242,255,0.42)'); g.addColorStop(1, 'rgba(255,255,255,0.6)')
    path(); ctx.fillStyle = g; ctx.fill()
    ctx.lineWidth = Math.max(1.2, S * 0.012); ctx.strokeStyle = css(this.spec.ink, 0.8); ctx.stroke()
    ctx.clip()
    ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'round'
    ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.lineWidth = R * 0.09
    ctx.beginPath(); ctx.ellipse(cx + R * 0.05, cy + R * 0.12, R * 0.78, R * 0.82, 0, Math.PI * 1.08, Math.PI * 1.42); ctx.stroke()
    ctx.strokeStyle = 'rgba(255,255,255,0.28)'; ctx.lineWidth = R * 0.04
    ctx.beginPath(); ctx.ellipse(cx + R * 0.05, cy + R * 0.12, R * 0.64, R * 0.68, 0, Math.PI * 1.12, Math.PI * 1.32); ctx.stroke()
    ctx.strokeStyle = css(lite(this.light(), 0.3), 0.45); ctx.lineWidth = R * 0.035
    ctx.beginPath(); ctx.ellipse(cx, cy + R * 0.08, R * 0.8, R * 0.84, 0, Math.PI * 0.12, Math.PI * 0.36); ctx.stroke()
    const tw = twinkle([210, 236, 255]), q = R * 0.22
    if (tw) ctx.drawImage(tw, cx - R * 0.5 - q, cy - R * 0.42 - q, q * 2, q * 2)
    ctx.restore()
  }

  /** Hanukkah: eight candles and the shamash in an arc behind the box; one more lights with each knock, all eight at the burst. */
  private drawCandles(t: number, cx: number, y: number, S: number) {
    const ctx = this.ctx, span = S * 1.95, now = this.tNow
    ctx.save()
    for (let i = 0; i < 9; i++) {
      const sham = i === 4, idx = i < 4 ? i + 1 : i
      const x = cx - span / 2 + (span / 8) * i, arc = Math.pow((i - 4) / 4, 2) * S * 0.18
      const ch = S * (sham ? 0.36 : 0.27), cw = S * 0.075, by = y + arc + (sham ? 0 : S * 0.09)
      const at = sham ? -1e6 : this.litAt[idx] ?? 0, lit = sham || (idx <= this.candles && at !== 0 && now >= at)
      const g = ctx.createLinearGradient(x - cw / 2, 0, x + cw / 2, 0)
      g.addColorStop(0, '#eef2ff'); g.addColorStop(0.35, '#ffffff'); g.addColorStop(1, '#b8c4ee')
      ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1
      ctx.fillStyle = g; ctx.strokeStyle = css(this.spec.ink); ctx.lineWidth = Math.max(1, S * 0.012)
      ctx.beginPath(); ctx.roundRect?.(x - cw / 2, by - ch, cw, ch, cw * 0.3); ctx.fill(); ctx.stroke()
      ctx.strokeStyle = 'rgba(60,40,30,0.8)'; ctx.lineWidth = Math.max(1, S * 0.01); ctx.beginPath(); ctx.moveTo(x, by - ch); ctx.lineTo(x, by - ch - S * 0.03); ctx.stroke()
      if (!lit) continue
      const e = Math.min(1, (now - at) / 260), pop = e < 1 ? 1.25 * Math.sin(e * Math.PI * 0.62) / Math.sin(Math.PI * 0.62) : 1
      const fl = (0.9 + Math.sin(t * 13 + i * 2.1) * 0.07 + Math.sin(t * 23 + i) * 0.05) * pop, fh = S * 0.11 * fl, fx = x + Math.sin(t * 5 + i) * S * 0.006, fyy = by - ch - S * 0.035
      ctx.globalCompositeOperation = 'lighter'
      const gs = glow([255, 170, 70]), r = S * 0.2 * fl
      if (gs) { ctx.globalAlpha = 0.75; ctx.drawImage(gs, fx - r, fyy - fh * 0.6 - r, r * 2, r * 2) }
      ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1
      const fg = ctx.createRadialGradient(fx, fyy - fh * 0.25, 0, fx, fyy - fh * 0.35, fh * 0.75)
      fg.addColorStop(0, '#ffffff'); fg.addColorStop(0.35, '#fff2b0'); fg.addColorStop(0.75, '#ffb347'); fg.addColorStop(1, 'rgba(255,120,40,0.6)')
      ctx.fillStyle = fg; ctx.beginPath(); ctx.moveTo(fx, fyy - fh); ctx.quadraticCurveTo(fx + fh * 0.42, fyy - fh * 0.2, fx, fyy); ctx.quadraticCurveTo(fx - fh * 0.42, fyy - fh * 0.2, fx, fyy - fh); ctx.fill()
      if (e < 1 && e > 0.05 && Math.random() < 0.35) this.emit(fx, fyy - fh * 0.5, 1, 'ember', { speed: 1.6, color: '#ffd27a' })
    }
    ctx.restore()
  }

  /** Reward cards: rise from the box with a spring, flip once, glow in the tier colour; points count up. */
  private drawCards(now: number, S: number, cx: number, mouth: Pt2, sl: Slot) {
    const ctx = this.ctx, L = this.light()
    for (let i = this.cards.length - 1; i >= 0; i--) {
      const c = this.cards[i]
      const e = (now - c.at) / 1000
      c.vy = (c.vy + (1 - c.y) * 0.1) * 0.74; c.y += c.vy
      c.vs = (c.vs + (1 - c.s) * 0.14) * 0.7; c.s += c.vs
      let a = Math.min(1, e * 6), lift = 0, shrink = 1
      if (c.out) { const o = (now - c.out) / 380; if (o >= 1) { this.cards.splice(i, 1); continue } a *= 1 - o; lift = o * o * S * 0.9; shrink = 1 - 0.3 * o }
      const cw = Math.min(S * 1.25, sl.w * 0.62), ch = cw * 1.12
      const ty = this.full ? sl.y + sl.h * 0.34 : mouth[1] - S * 1.05
      const y = mouth[1] + (ty - mouth[1]) * c.y - lift, x = cx
      const fx = Math.cos(Math.max(0, 1 - e / 0.42) * Math.PI), back = fx < 0
      const sc = Math.max(0.05, c.s) * shrink
      ctx.globalCompositeOperation = 'lighter'
      const g = glow(L), R = cw * (1.35 + 0.08 * Math.sin(e * 4))
      ctx.globalAlpha = a * 0.85; if (g) ctx.drawImage(g, x - R, y - R, R * 2, R * 2)
      const rs = rays(L, 10, 3)
      if (rs) { ctx.save(); ctx.translate(x, y); ctx.rotate(e * 0.5); ctx.globalAlpha = a * 0.7; ctx.drawImage(rs, -R * 1.2, -R * 1.2, R * 2.4, R * 2.4); ctx.restore() }
      ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = a
      ctx.save(); ctx.translate(x, y); ctx.scale(Math.max(0.02, Math.abs(fx)) * sc, sc)
      const W = cw, H = ch, r = W * 0.12
      const bg = ctx.createLinearGradient(0, -H / 2, 0, H / 2)
      bg.addColorStop(0, css(mix(dark(L, 0.35), [40, 24, 80], 0.45))); bg.addColorStop(1, css(mix(dark(L, 0.75), [16, 10, 36], 0.6)))
      ctx.fillStyle = back ? css(dark(L, 0.2)) : bg
      ctx.beginPath(); ctx.roundRect?.(-W / 2, -H / 2, W, H, r); ctx.fill()
      ctx.lineWidth = Math.max(2, W * 0.035); ctx.strokeStyle = css(this.spec.ink); ctx.stroke()
      ctx.lineWidth = Math.max(1.5, W * 0.022); ctx.strokeStyle = '#ffd166'; ctx.beginPath(); ctx.roundRect?.(-W / 2 + W * 0.04, -H / 2 + W * 0.04, W * 0.92, H - W * 0.08, r * 0.7); ctx.stroke()
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
      if (!back) {
        const ig = ctx.createRadialGradient(0, -H * 0.16, 0, 0, -H * 0.16, W * 0.55); ig.addColorStop(0, css(L, 0.55)); ig.addColorStop(1, css(L, 0))
        ctx.fillStyle = ig; ctx.fillRect(-W / 2, -H / 2, W, H)
        emblem(ctx, c.r, 0, -H * 0.16, W * 0.26, L, this.spec.ink)
        let [big] = cardText(c.r)
        const small = cardText(c.r)[1]
        if (c.r.kind === 'points') { const q = c.full ? 1 : Math.min(1, Math.max(0, (e - 0.35) / (BOX_MOTION.countUp / 1000))); big = `+${Math.round(c.r.amount * (1 - Math.pow(1 - q, 3)))}` }
        let fs = W * (big.length > 9 ? 0.13 : 0.2)
        ctx.font = `800 ${fs}px ${canvasFont()}`
        while ((ctx.measureText?.(big)?.width ?? 0) > W * 0.84 && fs > W * 0.08) { fs *= 0.9; ctx.font = `800 ${fs}px ${canvasFont()}` }
        ctx.lineJoin = 'round'; ctx.lineWidth = fs * 0.16; ctx.strokeStyle = css(this.spec.ink); ctx.strokeText(big, 0, H * 0.2)
        ctx.fillStyle = '#ffffff'; ctx.fillText(big, 0, H * 0.2)
        ctx.font = `700 ${W * 0.095}px ${canvasFont()}`; ctx.fillStyle = css(lite(L, 0.55)); ctx.fillText(small, 0, H * 0.36)
        const sw = (e - 0.5) / 0.6
        if (sw > 0 && sw < 1) {
          ctx.save(); ctx.beginPath(); ctx.roundRect?.(-W / 2, -H / 2, W, H, r); ctx.clip()
          const x0 = -W + sw * W * 2.2, gg = ctx.createLinearGradient(x0, -H / 2, x0 + W * 0.5, H / 2)
          gg.addColorStop(0, 'rgba(255,255,255,0)'); gg.addColorStop(0.5, 'rgba(255,255,255,0.32)'); gg.addColorStop(1, 'rgba(255,255,255,0)')
          ctx.globalCompositeOperation = 'lighter'; ctx.fillStyle = gg; ctx.fillRect(-W / 2, -H / 2, W, H); ctx.restore()
        }
      } else {
        ctx.fillStyle = css(lite(L, 0.4)); ctx.font = `800 ${W * 0.3}px ${canvasFont()}`; ctx.fillText('✦', 0, 0)
      }
      ctx.restore()
      if (c.r.kind === 'points' && !c.full && e > 0.35 && e < 0.35 + BOX_MOTION.countUp / 1000 && Math.random() < 0.3) this.emit(x + (Math.random() - 0.5) * W * 0.6, y + H * 0.2, 1, 'glint', { speed: 1.5, color: '#fff1b8' })
    }
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'
  }

  /** Summary: medallions of everything that came out, popping in one by one in an arc over the box, then gently bobbing. */
  private drawSummary(now: number, S: number, cx: number, mouth: Pt2, sl: Slot) {
    const n = this.sum.length
    if (!n) return
    const ctx = this.ctx, L = this.light(), R = S * (n > 4 ? 0.2 : 0.26)
    const spread = Math.min(1.25, 0.42 * (n - 1))
    for (let i = 0; i < n; i++) {
      const it = this.sum[i], e = (now - it.at) / 1000
      if (e < 0) continue
      const k = Math.min(1, e / 0.42), pop = k < 1 ? 1 + Math.sin(k * Math.PI) * 0.3 - (1 - k) * (1 - k) : 1
      const th = n === 1 ? 0 : -spread / 2 + (spread * i) / (n - 1)
      const x = cx + Math.sin(th) * S * 1.3, y = Math.max(sl.y + R * 1.25, mouth[1] - S * 1.05) + (1 - Math.cos(th)) * S * 0.9 + Math.sin(now / 520 + i) * S * 0.025
      ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = Math.min(1, e * 4) * 0.8
      const g = glow(L); if (g) ctx.drawImage(g, x - R * 2.2, y - R * 2.2, R * 4.4, R * 4.4)
      ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = Math.min(1, e * 4)
      ctx.save(); ctx.translate(x, y); ctx.scale(Math.max(0.01, pop), Math.max(0.01, pop)); emblem(ctx, it.r, 0, 0, R, L, this.spec.ink); ctx.restore()
      if (e < 0.05) this.emit(x, y, 6, 'glint', { speed: 2.4, color: '#ffffff' })
    }
    ctx.globalAlpha = 1
  }

  private drawParticles(dt: number, back: boolean) {
    const ctx = this.ctx, u = this.unit
    for (const p of this.pool) {
      if (!p.on || p.back !== back) continue
      p.life += dt
      if (p.life > p.max) { p.on = false; continue }
      const drag = DRAG[p.kind] ?? 0.985
      p.vx *= Math.pow(drag, dt); p.vy = p.vy * Math.pow(drag, dt) + (GRAV[p.kind] ?? 0.22) * u * dt
      if (p.kind === 'ember' || p.kind === 'confetti' || p.kind === 'paper') p.vx += Math.sin(p.life * 0.12 + p.r2) * 0.04 * u * dt
      p.x += p.vx * dt; p.y += p.vy * dt; p.r += p.vr * dt; p.r2 += p.vr2 * dt
      if (p.y > p.floor && p.vy > 0) { p.y = p.floor; p.vy *= -0.42; p.vx *= 0.7; if (Math.abs(p.vy) < 0.8) p.vy = 0 }
      const a = 1 - p.life / p.max
      const alpha = Math.min(1, p.kind === 'mote' ? Math.sin(Math.PI * (p.life / p.max)) : a * 1.6)
      if (alpha <= 0.01) continue
      if (ADD.has(p.kind)) {
        ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = alpha
        if (p.kind === 'spark') {
          // a motion streak: the glow stretched along the velocity
          const g = glow(p.rgb), sp = Math.hypot(p.vx, p.vy), len = Math.max(p.size * 2, sp * 3.2), wd = p.size * 1.6
          if (g) { ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(Math.atan2(p.vy, p.vx)); ctx.drawImage(g, -len, -wd, len * 2, wd * 2); ctx.restore() }
        } else if (p.kind === 'star' || p.kind === 'glint') {
          const tw = twinkle(p.rgb), s = p.size * (p.kind === 'glint' ? 1.6 : 1.9) * (0.65 + 0.35 * Math.sin(p.life * 0.35 + p.r2))
          if (tw) { ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r * 0.15); ctx.drawImage(tw, -s, -s, s * 2, s * 2); ctx.restore() }
        } else {
          const g = glow(p.rgb), s = p.size * (p.kind === 'ember' ? 1.6 + 0.5 * Math.sin(p.life * 0.9 + p.r2) : 1.8)
          if (g) ctx.drawImage(g, p.x - s, p.y - s, s * 2, s * 2)
        }
        continue
      }
      ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = alpha
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r)
      switch (p.kind) {
        case 'confetti': case 'paper': {
          // 3D tumble: two spins; the back side is darker
          const ty = Math.cos(p.r2), tx = Math.cos(p.r2 * 0.7 + 1)
          ctx.scale(Math.abs(tx) < 0.08 ? 0.08 : tx, Math.abs(ty) < 0.08 ? 0.08 : ty)
          ctx.fillStyle = ty * tx < 0 ? css(dark(p.rgb, 0.3)) : p.color
          if (p.kind === 'paper') { ctx.beginPath(); ctx.moveTo(-p.size * 0.6, -p.size * 0.4); ctx.lineTo(p.size * 0.7, -p.size * 0.3); ctx.lineTo(p.size * 0.5, p.size * 0.45); ctx.lineTo(-p.size * 0.5, p.size * 0.35); ctx.fill() }
          else ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2)
          break
        }
        case 'streamer': { ctx.strokeStyle = p.color; ctx.lineWidth = p.size * 0.6; ctx.lineCap = 'round'; ctx.beginPath(); for (let s = 0; s < 7; s++) ctx.lineTo(s * p.size, Math.sin(s * 0.9 + p.life * 0.25) * p.size * 1.2); ctx.stroke(); break }
        case 'curl': ctx.strokeStyle = p.color; ctx.lineWidth = p.size * 0.5; ctx.lineCap = 'round'; ctx.beginPath(); ctx.arc(0, 0, p.size, 0, Math.PI * 1.4); ctx.stroke(); break
        case 'coin': {
          const sx = Math.cos(p.r2 * 1.6), r = p.size
          ctx.scale(Math.abs(sx) < 0.12 ? 0.12 : Math.abs(sx), 1)
          ctx.fillStyle = '#a86f08'; ctx.beginPath(); ctx.arc(r * 0.12, 0, r, 0, Math.PI * 2); ctx.fill()
          ctx.fillStyle = sx > 0 ? '#ffc83a' : '#f0a81e'; ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill()
          ctx.strokeStyle = '#fff2b0'; ctx.lineWidth = r * 0.16; ctx.beginPath(); ctx.arc(0, 0, r * 0.66, Math.PI * 1.1, Math.PI * 1.8); ctx.stroke()
          ctx.strokeStyle = '#6b4304'; ctx.lineWidth = Math.max(1, r * 0.12); ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.stroke()
          break
        }
        case 'bubble': ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = Math.max(1, p.size * 0.16); ctx.beginPath(); ctx.arc(0, 0, p.size, 0, Math.PI * 2); ctx.stroke(); ctx.fillStyle = 'rgba(255,255,255,0.8)'; ctx.beginPath(); ctx.arc(-p.size * 0.35, -p.size * 0.35, p.size * 0.22, 0, Math.PI * 2); ctx.fill(); break
        case 'heart': { const s = p.size / 6; ctx.fillStyle = p.color; ctx.beginPath(); ctx.moveTo(0, 2.4 * s); ctx.bezierCurveTo(-4 * s, -0.5 * s, -2 * s, -3.4 * s, 0, -1.2 * s); ctx.bezierCurveTo(2 * s, -3.4 * s, 4 * s, -0.5 * s, 0, 2.4 * s); ctx.fill(); break }
      }
      ctx.restore()
    }
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'
  }
}

let shadowImg: Img | null | undefined
function shadowSprite(): Img | null {
  if (shadowImg !== undefined) return shadowImg
  const o = offscreen(128, 64)
  if (o) { const g = o.g.createRadialGradient(64, 64, 0, 64, 64, 64); g.addColorStop(0, 'rgba(0,0,0,0.9)'); g.addColorStop(0.45, 'rgba(0,0,0,0.5)'); g.addColorStop(1, 'rgba(0,0,0,0)'); o.g.setTransform(1, 0, 0, 0.5, 0, 0); o.g.fillStyle = g; o.g.fillRect(0, 0, 128, 128) }
  shadowImg = o?.cv ?? null
  return shadowImg
}

/** Convex hull (monotone chain). */
function hull(pts: Pt2[]): Pt2[] {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1])
  const cr = (o: Pt2, a: Pt2, b: Pt2) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
  const lo: Pt2[] = [], up: Pt2[] = []
  for (const q of p) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q) }
  for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q) }
  return lo.slice(0, -1).concat(up.slice(0, -1))
}

/** A round medallion with an original vector icon per kind of reward. */
export function emblem(g: CanvasRenderingContext2D, r: RevealItem, x: number, y: number, R: number, L: RGB, ink: RGB, flat = false) {
  if (flat) {
    // the GiveMitz look (hero box cards): a flat disc in L with a thin ring in the ink, no gloss
    g.fillStyle = css(L); g.strokeStyle = css(ink, 0.35); g.lineWidth = Math.max(1, R * 0.05)
    g.beginPath(); g.arc(x, y, R, 0, Math.PI * 2); g.fill(); g.stroke()
  } else {
    const bg = g.createRadialGradient(x - R * 0.35, y - R * 0.4, R * 0.1, x, y, R)
    bg.addColorStop(0, css(lite(L, 0.75))); bg.addColorStop(0.55, css(mix(L, [255, 196, 64], 0.35))); bg.addColorStop(1, css(dark(L, 0.45)))
    g.fillStyle = bg; g.strokeStyle = css(ink); g.lineWidth = Math.max(1.5, R * 0.1)
    g.beginPath(); g.arc(x, y, R, 0, Math.PI * 2); g.fill(); g.stroke()
    g.strokeStyle = 'rgba(255,255,255,0.55)'; g.lineWidth = R * 0.06; g.beginPath(); g.arc(x, y, R * 0.8, Math.PI * 1.05, Math.PI * 1.7); g.stroke()
  }
  g.save(); g.translate(x, y); g.scale(R / 50, R / 50)
  g.fillStyle = '#ffffff'; g.strokeStyle = css(ink); g.lineWidth = flat ? 5 : 6; g.lineJoin = 'round'
  const done = () => { g.fill(); g.stroke() }
  switch (r.kind) {
    case 'points': g.beginPath(); for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i / 10) * Math.PI * 2, rr = i % 2 ? 13 : 30; g.lineTo(Math.cos(a) * rr, Math.sin(a) * rr + 2) } g.closePath(); done(); break
    case 'prize': g.beginPath(); g.rect(-22, -4, 44, 28); done(); g.beginPath(); g.rect(-26, -16, 52, 13); done(); g.fillStyle = '#ff5a6e'; g.beginPath(); g.rect(-5, -16, 10, 40); done(); g.beginPath(); g.ellipse(-10, -22, 10, 6, -0.4, 0, Math.PI * 2); done(); g.beginPath(); g.ellipse(10, -22, 10, 6, 0.4, 0, Math.PI * 2); done(); break
    case 'code': g.beginPath(); g.moveTo(-30, -16); g.lineTo(30, -16); g.lineTo(30, -6); g.arc(30, 0, 6, -Math.PI / 2, Math.PI / 2, true); g.lineTo(30, 16); g.lineTo(-30, 16); g.lineTo(-30, 6); g.arc(-30, 0, 6, Math.PI / 2, -Math.PI / 2, true); g.closePath(); done(); g.setLineDash?.([4, 4]); g.beginPath(); g.moveTo(10, -12); g.lineTo(10, 12); g.stroke(); g.setLineDash?.([]); break
    case 'badge': g.font = '42px "Noto Color Emoji", "Apple Color Emoji", "Segoe UI Emoji", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(r.icon || '🏅', 0, 3); break
    case 'unlock_mission': g.beginPath(); g.arc(-12, 0, 13, 0, Math.PI * 2); g.moveTo(0, -4); g.lineTo(30, -4); g.lineTo(30, 10); g.lineTo(23, 10); g.lineTo(23, 4); g.lineTo(16, 4); g.lineTo(16, 10); g.lineTo(9, 10); g.lineTo(9, 4); g.lineTo(0, 4); done(); g.fillStyle = css(ink); g.beginPath(); g.arc(-12, 0, 5, 0, Math.PI * 2); g.fill(); break
    case 'content': g.beginPath(); g.rect(-20, -26, 40, 52); done(); g.lineWidth = 4; for (const yy of [-12, -2, 8, 18]) { g.beginPath(); g.moveTo(-12, yy); g.lineTo(12, yy); g.stroke() } break
    default: g.fillStyle = '#ff6b9a'; g.beginPath(); g.moveTo(0, 26); g.bezierCurveTo(-34, 4, -18, -30, 0, -10); g.bezierCurveTo(18, -30, 34, 4, 0, 26); done()
  }
  g.restore()
}

/** Colours of a campaign for the "brand" design, read from the page's CSS custom properties. */
export function campaignLook(opts: { color?: string; name?: string; logoUrl?: string }): Look {
  const cs = typeof document !== 'undefined' ? getComputedStyle(document.documentElement) : null
  const v = (n: string, f: string) => (cs?.getPropertyValue(n).trim() || f)
  const primary = hex(v(`--${opts.color ?? 'spark'}`, '#7c4dff'), [124, 77, 255])
  let logo: HTMLImageElement | null = null
  if (opts.logoUrl && typeof Image !== 'undefined') { logo = new Image(); logo.decoding = 'async'; logo.src = opts.logoUrl }
  return { primary, secondary: mix(primary, [255, 255, 255], 0.45), accent: [255, 209, 102], initial: [...(opts.name ?? 'G').trim()][0] ?? 'G', logo }
}
