/**
 * The lights of the show: one canvas behind the game. Beams from the ceiling, a floor of lamps that rolls with the beat,
 * something floating in the air per theme, and sparks. Decorative only: every fact is also in the page.
 * Weak phones get fewer lights and a lower resolution; reduced motion gets one still picture.
 */
import { BEAT_MS, MOOD, type Dust } from './beat'
import type { Theme } from './engine'

export type Look = 'lobby' | 'listen' | 'question' | 'locked' | 'suspense' | 'right' | 'wrong' | 'board' | 'podium' | 'search' | 'winner'
interface Bit { x: number; y: number; vx: number; vy: number; g: number; born: number; life: number; s: number; r: number; vr: number; c: string; k: 0 | 1 }
interface Mote { x: number; y: number; z: number; p: number }

const TAU = Math.PI * 2
/** beams: how bright, how wide they swing, how fast; aim pulls them all to the middle */
const LOOKS: Record<Look, { light: number; swing: number; speed: number; aim: number; floor: number }> = {
  lobby: { light: 0.62, swing: 0.34, speed: 0.55, aim: 0, floor: 0.7 }, listen: { light: 0.3, swing: 0.08, speed: 0.3, aim: 0.75, floor: 0.35 },
  question: { light: 0.42, swing: 0.12, speed: 0.8, aim: 0.3, floor: 0.6 }, locked: { light: 0.12, swing: 0, speed: 0, aim: 0.9, floor: 0.2 },
  suspense: { light: 0.4, swing: 0.05, speed: 2.2, aim: 1, floor: 0.25 }, right: { light: 1, swing: 0.5, speed: 1.1, aim: 0, floor: 1 }, wrong: { light: 0.3, swing: 0.1, speed: 0.3, aim: 0.4, floor: 0.4 },
  board: { light: 0.6, swing: 0.3, speed: 1.1, aim: 0, floor: 0.9 }, podium: { light: 0.5, swing: 0.2, speed: 0.5, aim: 0.4, floor: 0.5 },
  search: { light: 0.8, swing: 0.62, speed: 1.7, aim: 0, floor: 0.15 }, winner: { light: 1, swing: 0.42, speed: 0.8, aim: 0.25, floor: 1 },
}

export class StageFx {
  look: Look = 'lobby'
  offset = 0
  private cur = { ...LOOKS.lobby }
  private flash = 0
  private bits: Bit[] = []
  private motes: Mote[] = []
  private raf = 0
  private last = 0
  private spin = 0
  private rainUntil = 0
  private w = 0; private h = 0; private dpr = 1
  private small = true
  private colors = { a: 'white', b: 'white', lamp: 'white' }
  private slow = 0
  private readonly g: CanvasRenderingContext2D | null
  private readonly cv: HTMLCanvasElement
  private readonly still: boolean
  private dust: Dust = 'dust'

  constructor(cv: HTMLCanvasElement, still: boolean) {
    this.cv = cv; this.still = still
    this.g = cv.getContext('2d')
    this.size()
  }
  size() {
    this.w = this.cv.clientWidth; this.h = this.cv.clientHeight
    this.small = this.w < 700
    this.dpr = Math.min(window.devicePixelRatio || 1, this.small ? 1.25 : 1)
    this.cv.width = Math.max(1, Math.round(this.w * this.dpr)); this.cv.height = Math.max(1, Math.round(this.h * this.dpr))
    const n = this.small ? 22 : 60
    this.motes = Array.from({ length: n }, () => ({ x: Math.random(), y: Math.random(), z: 0.3 + Math.random() * 0.7, p: Math.random() * TAU }))
  }
  theme(t: Theme) { this.dust = MOOD[t].dust }
  /** the frame colours of this phase come from the stylesheet */
  paint() {
    const cs = getComputedStyle(this.cv)
    this.colors = { a: cs.getPropertyValue('--qz-neon').trim() || 'white', b: cs.getPropertyValue('--qz-neon-2').trim() || 'white', lamp: cs.getPropertyValue('--qz-lamp').trim() || 'white' }
    if (this.still) { this.cur = { ...LOOKS[this.look] }; this.draw(0) }
  }
  go(l: Look) {
    if (l === this.look) return
    this.look = l
    if (l === 'right' || l === 'winner') this.flash = 1
  }
  start() { if (!this.still && !this.raf) { this.last = performance.now(); this.raf = requestAnimationFrame(this.loop) } }
  stop() { cancelAnimationFrame(this.raf); this.raf = 0 }
  /** x and y are 0..1 of the stage */
  burst(x: number, y: number, colors: string[], n = 60, power = 1) {
    if (this.still) return
    const now = performance.now(), k = this.small ? 0.55 : 1, m = Math.min(this.w, this.h)
    for (let i = 0; i < n * k; i++) {
      const a = Math.random() * TAU, v = (0.25 + Math.random()) * m * 0.0011 * power
      this.bits.push({ x: x * this.w, y: y * this.h, vx: Math.cos(a) * v, vy: Math.sin(a) * v - m * 0.0006 * power, g: m * 0.0000016, born: now, life: 900 + Math.random() * 1100, s: 3 + Math.random() * 6, r: Math.random() * TAU, vr: (Math.random() - 0.5) * 0.02, c: colors[i % colors.length], k: i % 3 ? 1 : 0 })
    }
    if (this.bits.length > 700) this.bits.splice(0, this.bits.length - 700)
  }
  /** paper rain for `ms` */
  rain(ms: number) { if (!this.still) this.rainUntil = performance.now() + ms }

  private loop = (t: number) => {
    const dt = Math.min(t - this.last, 60)
    // a phone that cannot keep up gets a coarser picture instead of a stuttering one
    if (t - this.last > 30) { if (++this.slow === 40 && this.dpr > 0.45) { this.dpr *= 0.7; this.cv.width = Math.round(this.w * this.dpr); this.cv.height = Math.round(this.h * this.dpr); this.slow = 0 } } else this.slow = Math.max(0, this.slow - 1)
    this.last = t
    this.draw(dt)
    this.raf = requestAnimationFrame(this.loop)
  }
  private draw(dt: number) {
    const g = this.g
    if (!g || !this.w) return
    const { w, h, cur } = this, to = LOOKS[this.look], e = 1 - Math.exp(-dt / 260)
    for (const k of Object.keys(cur) as (keyof typeof cur)[]) cur[k] += (to[k] - cur[k]) * e
    this.spin += dt * 0.001 * cur.speed
    this.flash *= Math.exp(-dt / 420)
    const now = Date.now() + this.offset, beat = this.still ? 0.3 : 1 - (now % BEAT_MS) / BEAT_MS, pulse = beat * beat
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0)
    g.clearRect(0, 0, w, h)
    g.globalCompositeOperation = 'lighter'
    const n = this.small ? 4 : 7, len = h * 1.15
    for (let i = 0; i < n; i++) {
      const ox = w * ((i + 0.5) / n), home = (0.5 - (i + 0.5) / n) * 1.15 * cur.aim * (w / h)
      const a = home + Math.sin(this.spin * (1 + (i % 3) * 0.23) + i * 1.9) * cur.swing, wide = (this.small ? 0.085 : 0.06) + cur.light * 0.03
      const grad = g.createLinearGradient(ox, 0, ox + Math.sin(a) * len, Math.cos(a) * len)
      const c = i % 2 ? this.colors.a : this.colors.b
      grad.addColorStop(0, c); grad.addColorStop(1, 'transparent')
      g.globalAlpha = Math.min(1, cur.light * (0.5 + pulse * 0.2) + this.flash * 0.4); g.fillStyle = grad
      g.beginPath(); g.moveTo(ox - 3, -4); g.lineTo(ox + 3, -4); g.lineTo(ox + Math.sin(a + wide) * len, Math.cos(a + wide) * len); g.lineTo(ox + Math.sin(a - wide) * len, Math.cos(a - wide) * len); g.closePath(); g.fill()
      g.globalAlpha = Math.min(1, cur.light + this.flash); g.beginPath(); g.arc(ox, 0, this.small ? 5 : 9, 0, TAU); g.fill()
    }
    // the floor: rows of lamps, a wave of light runs through them on every bar
    const rows = this.small ? 4 : 6, wave = this.still ? 0.4 : (now % (BEAT_MS * 4)) / (BEAT_MS * 4)
    for (let r = 0; r < rows; r++) {
      const d = (r + 1) / rows, y = h * (0.86 + 0.14 * d * d), cols = this.small ? 7 : 15, gap = (w / cols) * (0.62 + d * 0.66)
      for (let i = 0; i < cols; i++) {
        const u = i - (cols - 1) / 2, x = w / 2 + u * gap, far = Math.abs(u) / cols + (1 - d) * 0.3
        const on = Math.max(0, 1 - Math.abs(((far - wave + 1.5) % 1) - 0.5) * 5)
        g.globalAlpha = Math.min(1, cur.floor * (0.2 + on * 0.75) + this.flash * 0.4); g.fillStyle = (i + r) % 3 ? this.colors.a : this.colors.lamp
        g.beginPath(); g.ellipse(x, y, gap * 0.2, gap * 0.05 + 1, 0, 0, TAU); g.fill()
      }
    }
    this.air(dt)
    g.globalCompositeOperation = 'source-over'
    this.paper(dt)
    g.globalAlpha = 1
  }
  private air(dt: number) {
    const g = this.g!, { w, h } = this, t = this.last / 1000
    for (const m of this.motes) {
      const s = m.z * (this.small ? 2 : 3)
      if (this.dust === 'embers' || this.dust === 'bubbles') m.y -= dt * 0.00004 * (this.dust === 'embers' ? 1.8 : 1) * m.z
      else if (this.dust === 'leaves' || this.dust === 'flags') m.y += dt * 0.00005 * m.z
      else if (this.dust === 'stars') m.x -= dt * 0.000012 * m.z
      else m.y -= dt * 0.000012 * m.z
      if (m.y < -0.03) m.y = 1.03; if (m.y > 1.03) m.y = -0.03; if (m.x < -0.03) m.x = 1.03
      const x = (m.x + (this.dust === 'stars' ? 0 : Math.sin(t * 0.5 + m.p) * 0.012)) * w, y = m.y * h
      g.globalAlpha = (this.dust === 'stars' ? 0.35 + 0.5 * Math.abs(Math.sin(t * 0.8 + m.p)) : 0.4) * m.z
      g.fillStyle = this.dust === 'embers' ? this.colors.lamp : this.dust === 'dust' || this.dust === 'stars' ? 'white' : this.colors.a
      if (this.dust === 'leaves' || this.dust === 'flags') { g.save(); g.translate(x, y); g.rotate(m.p + t * 0.7 * m.z); g.beginPath(); if (this.dust === 'leaves') g.ellipse(0, 0, s * 2, s * 0.9, 0, 0, TAU); else { g.moveTo(-s * 1.4, -s); g.lineTo(s * 1.4, -s); g.lineTo(0, s * 1.6); g.closePath() } g.fill(); g.restore() }
      else if (this.dust === 'bubbles') { g.strokeStyle = 'white'; g.lineWidth = 1; g.beginPath(); g.arc(x, y, s * 2.4, 0, TAU); g.stroke() }
      else { g.beginPath(); g.arc(x, y, s * 0.6, 0, TAU); g.fill() }
    }
  }
  private paper(dt: number) {
    const g = this.g!, now = performance.now()
    if (now < this.rainUntil && this.bits.length < (this.small ? 130 : 320)) for (let i = 0; i < (this.small ? 1 : 3); i++) this.bits.push({ x: Math.random() * this.w, y: -12, vx: (Math.random() - 0.5) * 0.06, vy: this.h * (0.00018 + Math.random() * 0.00016), g: 0, born: now, life: 5200, s: 6 + Math.random() * 7, r: Math.random() * TAU, vr: (Math.random() - 0.5) * 0.012, c: RAIN[Math.floor(Math.random() * RAIN.length)], k: 1 })
    this.bits = this.bits.filter((b) => now - b.born < b.life && b.y < this.h + 30)
    for (const b of this.bits) {
      b.vy += b.g * dt; b.x += b.vx * dt; b.y += b.vy * dt; b.r += b.vr * dt
      const left = 1 - (now - b.born) / b.life
      g.globalAlpha = Math.min(1, left * 3); g.fillStyle = b.c
      if (b.k) { g.save(); g.translate(b.x, b.y); g.rotate(b.r); g.scale(1, Math.cos(b.r * 1.7)); g.fillRect(-b.s / 2, -b.s * 0.32, b.s, b.s * 0.64); g.restore() }
      else { g.beginPath(); g.arc(b.x, b.y, b.s * 0.42 * left + 0.4, 0, TAU); g.fill() }
    }
  }
}
/** paper colours (artwork, like the characters) */
export const RAIN = ['#ffd84d', '#ff5d7a', '#5b8def', '#3cc37c', '#b26ef0', '#ff8a3d', '#ffffff']
