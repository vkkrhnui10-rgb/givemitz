/** The lights of the finale: one canvas, one pool of particles that flies from shape to shape. Decorative: every fact is also in the DOM. */
import { useEffect, useRef } from 'react'
import { columnsOf, isLit, lightsFor, type Act, type Contender } from './finale'

export const LIGHTS_MS = 7000
export const lightLimit = (w: number) => (w < 700 ? 1500 : 3200)
export const reducedMotion = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

const PALETTE = ['spark', 'sky', 'coral', 'sun', 'white'] as const
const WHITE = 4
const TAU = Math.PI * 2

interface Light {
  x: number; y: number; a: number; c: number; s: number
  fx: number; fy: number; fa: number; fs: number
  tx: number; ty: number; ta: number; tc: number; ts: number
  /** orbit: radius, start angle, speed (0 = stands still) */
  r: number; q: number; v: number; sq: number
  delay: number; dur: number; bend: number; ph: number
}
interface Spark { x: number; y: number; vx: number; vy: number; born: number; life: number; c: number }

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2)

function sprites(host: HTMLElement): HTMLCanvasElement[] {
  const probe = document.createElement('i')
  host.append(probe)
  const out = PALETTE.map((name) => {
    probe.style.color = `var(--${name})`
    const color = getComputedStyle(probe).color
    const k = document.createElement('canvas'); k.width = k.height = 64
    const g = k.getContext('2d')
    if (g) {
      const halo = g.createRadialGradient(32, 32, 0, 32, 32, 32)
      halo.addColorStop(0, color); halo.addColorStop(0.22, color); halo.addColorStop(1, 'transparent')
      g.globalAlpha = 0.42; g.fillStyle = halo; g.fillRect(0, 0, 64, 64)
      g.globalAlpha = 1; g.fillStyle = color; g.beginPath(); g.arc(32, 32, 9, 0, TAU); g.fill()
      g.globalAlpha = 0.75; g.fillStyle = 'white'; g.beginPath(); g.arc(32, 32, 4.5, 0, TAU); g.fill()
    }
    return k
  })
  probe.remove()
  return out
}

/** Evenly spaced points inside the letters, as many as fit in `n`. */
function textPoints(text: string, font: string, w: number, h: number, cy: number, n: number): { pts: [number, number][]; step: number; cuts: number[] } {
  const k = document.createElement('canvas'); k.width = Math.ceil(w); k.height = Math.ceil(h)
  const g = k.getContext('2d', { willReadFrequently: true })
  if (!g) return { pts: [], step: 6, cuts: [] }
  g.direction = /[֐-׿]/.test(text) ? 'rtl' : 'ltr'
  g.textAlign = 'center'; g.textBaseline = 'middle'
  g.font = `800 100px ${font}`
  const size = Math.min((100 * w * 0.86) / Math.max(1, g.measureText(text).width), h * 0.42)
  g.font = `800 ${size}px ${font}`
  g.fillText(text, w / 2, cy)
  // where each letter ends, so a colour never changes inside a letter
  const total = g.measureText(text).width, rtl = g.direction === 'rtl'
  const cuts = [...text].map((_, i, all) => { const u = g.measureText(all.slice(0, i + 1).join('')).width; return rtl ? w / 2 + total / 2 - u : w / 2 - total / 2 + u })
  const d = g.getImageData(0, 0, k.width, k.height).data
  let area = 0
  for (let i = 3; i < d.length; i += 4) if (d[i] > 128) area++
  for (let step = Math.max(2, Math.sqrt(area / n)); ; step *= 1.04) {
    const pts: [number, number][] = []
    for (let row = 0, y = step / 2; y < k.height; y += step, row++) {
      for (let x = row % 2 ? step : step / 2; x < k.width; x += step) if (d[((y | 0) * k.width + (x | 0)) * 4 + 3] > 128) pts.push([x, y])
    }
    if (pts.length <= n) return { pts, step, cuts }
  }
}

export interface StageProps {
  act: Act; approved: number; approvedText: string; goalPart: number | null; contenders: Contender[]; size: { w: number; h: number }
  /** called while the lights come on, with how many deeds are lit so far */
  onCount: (n: number) => void
}

export function FinaleStage({ act, approved, approvedText, goalPart, contenders, size, onCount }: StageProps) {
  const ref = useRef<HTMLCanvasElement>(null)
  const pool = useRef<Light[]>([])
  const sparks = useRef<Spark[]>([])
  const art = useRef<HTMLCanvasElement[]>([])
  const count = useRef(onCount)
  useEffect(() => { count.current = onCount })

  useEffect(() => {
    const cv = ref.current, g = cv?.getContext?.('2d')
    if (act.kind === 'lights' && (!g || reducedMotion())) count.current(approved)
    if (!cv || !g || !cv.parentElement || !size.w) return
    const { w, h } = size, still = reducedMotion()
    let dpr = Math.min(window.devicePixelRatio || 1, 1.5)
    const fit = () => { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr) }
    fit()
    if (!art.current.length) art.current = sprites(cv.parentElement)
    const limit = lightLimit(w), P = pool.current
    while (P.length < limit) {
      const i = P.length
      P.push({ x: Math.random() * w, y: h + 20, a: 0, c: i % 4, s: 1, fx: 0, fy: 0, fa: 0, fs: 1, tx: 0, ty: 0, ta: 0, tc: i % 4, ts: 1, r: 0, q: 0, v: 0, sq: 1, delay: 0, dur: 1, bend: 0, ph: Math.random() * TAU })
    }
    const unit = Math.max(7, Math.min(w, h) / 90)
    const { lights, per } = lightsFor(approved, limit)
    const cols = columnsOf(contenders, w, h)
    let dead = false, raf = 0, fireUntil = 0, nextFire = 0
    const spots: [number, number, number][] = [] // where fireworks start: x, y, colour

    const aim = (font: string) => {
      for (const p of P) { // by default a light stays as faint dust
        p.fx = p.x; p.fy = p.y; p.fa = p.a; p.fs = p.s
        p.r = 0; p.v = 0; p.sq = 1; p.tc = p.c
        p.tx = Math.random() * w; p.ty = Math.random() * h; p.ta = 0; p.ts = unit * 0.7
        p.delay = Math.random() * 500; p.dur = 1300 + Math.random() * 900; p.bend = (Math.random() - 0.5) * Math.min(w, h) * 0.5
      }
      const dust = Math.min(110, P.length)
      for (let i = P.length - dust; i < P.length; i++) P[i].ta = 0.1 + Math.random() * 0.22
      const orbit = (p: Light, x: number, y: number, r: number, q: number, v: number, sq = 1) => { p.tx = x; p.ty = y; p.r = r; p.q = q; p.v = v; p.sq = sq }
      const word = (text: string, cy: number) => {
        const rtl = /[֐-׿]/.test(text)
        const { pts, step, cuts } = textPoints(text, font, w, h, cy, P.length - dust)
        pts.forEach(([x, y], i) => { const p = P[i]; p.tx = x; p.ty = y; p.ta = 1; p.ts = Math.max(3.5, step * 1.55); p.tc = Math.max(0, cuts.findIndex((u) => (rtl ? x >= u : x <= u))) % 4 })
      }
      if (act.kind === 'start') {
        for (let i = 0; i < Math.min(lights, 260); i++) { P[i].ta = 0.12 + Math.random() * 0.3; orbit(P[i], w / 2, h / 2, Math.min(w, h) * (0.3 + Math.random() * 0.75), Math.random() * TAU, 0.02 + Math.random() * 0.03, w > h ? 0.62 : 1) }
      } else if (act.kind === 'lights') {
        const rx = w * 0.465, sq = (h * 0.455) / rx, hole = 0.5 // an ellipse that fits the screen: every light stays visible
        for (let i = 0; i < lights; i++) {
          const p = P[i], k = Math.sqrt(hole * hole + (1 - hole * hole) * ((i + 0.5) / lights))
          p.fx = w / 2 + (Math.random() - 0.5) * w * 0.3; p.fy = h + 30; p.fa = 0
          orbit(p, w / 2, h / 2, rx * k, i * 2.39996, 0.05 - 0.03 * k, sq)
          p.ta = 0.95; p.ts = unit * (lights < 400 ? 3 : lights < 1200 ? 2.2 : 1.6)
          p.delay = (i / lights) * (LIGHTS_MS - 1200); p.dur = 1200; p.tc = i % 4
        }
      } else if (act.kind === 'number') {
        word(approvedText, h * 0.46)
      } else if (act.kind === 'goal') {
        const R = Math.min(w * 0.4, h * 0.31), n = P.length - dust, part = Math.min(1, goalPart ?? 0)
        for (let i = 0; i < n; i++) {
          const p = P[i], q = i / n, lit = q <= part
          const rr = R * (1 + (Math.random() - 0.5) * 0.17)
          p.tx = w / 2 + Math.cos(-Math.PI / 2 - q * TAU) * rr; p.ty = h * 0.48 + Math.sin(-Math.PI / 2 - q * TAU) * rr // fills to the left, like Hebrew
          p.ta = lit ? 0.95 : 0.1; p.ts = unit * (lit ? 1.7 : 1); p.tc = lit ? 0 : WHITE; p.delay = lit ? 300 + (q / Math.max(0.01, part)) * 1500 : 0
        }
        if (part >= 1) for (let i = 0; i < 6; i++) spots.push([w * (0.12 + 0.152 * i), h * (0.2 + 0.12 * (i % 2)), i % 4])
      } else if (act.kind === 'thanks') {
        word('תודה', h * 0.44)
        for (let i = 0; i < 5; i++) spots.push([w * (0.1 + 0.2 * i), h * (0.16 + 0.06 * (i % 2)), i % 4])
      } else {
        const n = P.length - dust, total = cols.reduce((s, c) => s + c.height, 0)
        let i = 0
        cols.forEach((col, k) => {
          const x = contenders[k], lit = isLit(act, x.rank), tc = PALETTE.indexOf(x.color)
          const now = lit && ((act.kind === 'race' && act.rank === x.rank) || (act.kind === 'winner' && x.rank === 1))
          const share = Math.floor((n * col.height) / total)
          for (let j = 0; j < share; j++, i++) {
            const p = P[i]
            if (lit) {
              const u = Math.random()
              p.tx = col.x + (Math.random() - 0.5) * col.width; p.ty = col.base - u * col.height
              p.ta = act.kind === 'drum' ? 0.4 : 0.92; p.ts = unit * 1.5; p.tc = tc; if (now) { p.delay = u * 1300; p.dur = 1000 }
            } else if (act.kind === 'drum' && x.rank === 1) {
              if (j > (w < 700 ? 110 : 320)) continue
              orbit(p, col.x, col.base - h * 0.2, Math.min(col.width * 0.72, h * 0.16) * (0.55 + Math.random() * 0.6), Math.random() * TAU, 2.6 + Math.random() * 1.4, 1)
              p.ta = 0.85; p.ts = unit * 1.3; p.tc = WHITE
            } else if (j < 70) { // not revealed: a low bed of white embers, the same for everyone
              p.tx = col.x + (Math.random() - 0.5) * col.width; p.ty = col.base - Math.random() * h * 0.03; p.ta = 0.4; p.ts = unit * 1.1; p.tc = WHITE
            }
          }
          if (now) spots.push([col.x, col.base - col.height, tc])
        })
        if (act.kind === 'winner') for (let k = 0; k < 4; k++) spots.push([w * (0.12 + 0.25 * k), h * (0.14 + 0.08 * (k % 2)), k % 4])
      }
    }

    const fire = (t: number, [x, y, c]: [number, number, number]) => {
      const n = w < 700 ? 34 : 64, pow = Math.min(w, h) * 0.00042
      for (let i = 0; i < n; i++) { const q = Math.random() * TAU, v = pow * (0.35 + Math.random() * 0.9); sparks.current.push({ x, y, vx: Math.cos(q) * v, vy: Math.sin(q) * v, born: t, life: 1100 + Math.random() * 900, c: Math.random() < 0.25 ? WHITE : c }) }
    }

    const t0 = performance.now()
    let last = t0, slow = 0, shown = -1, k = 0
    const place = (p: Light, el: number) => {
      const e = still ? 1 : ease(Math.min(1, Math.max(0, (el - p.delay) / p.dur)))
      let tx = p.tx, ty = p.ty
      if (p.r) { const q = p.q + (still ? 0 : (el / 1000) * p.v); tx += Math.cos(q) * p.r; ty += Math.sin(q) * p.r * p.sq }
      const dx = tx - p.fx, dy = ty - p.fy, len = Math.hypot(dx, dy) || 1, b = Math.sin(e * Math.PI) * p.bend
      p.x = p.fx + dx * e - (dy / len) * b; p.y = p.fy + dy * e + (dx / len) * b
      p.a = p.fa + (p.ta - p.fa) * e; p.s = p.fs + (p.ts - p.fs) * e
      if (e > 0.5) p.c = p.tc
      return e
    }
    const draw = (t: number) => {
      const el = t - t0
      g.setTransform(dpr, 0, 0, dpr, 0, 0)
      g.globalCompositeOperation = 'source-over'; g.clearRect(0, 0, w, h)
      g.globalCompositeOperation = 'lighter'
      for (const p of P) {
        place(p, el)
        if (p.a < 0.02) continue
        g.globalAlpha = p.a * (still ? 1 : 0.86 + 0.14 * Math.sin(p.ph + el / 420))
        g.drawImage(art.current[p.c], p.x - p.s, p.y - p.s, p.s * 2, p.s * 2)
      }
      if (still) return
      if (spots.length && el > 1500 && t < fireUntil && t > nextFire) { fire(t, spots[k++ % spots.length]); nextFire = t + 420 }
      const dt = Math.min(50, t - last)
      sparks.current = sparks.current.filter((s) => t - s.born < s.life)
      for (const s of sparks.current) {
        s.vy += dt * 0.00022; s.vx *= 0.985; s.vy *= 0.985; s.x += s.vx * dt; s.y += s.vy * dt
        g.globalAlpha = 1 - (t - s.born) / s.life
        g.drawImage(art.current[s.c], s.x - unit, s.y - unit, unit * 2, unit * 2)
      }
      if (act.kind === 'lights') {
        const lit = Math.min(approved, Math.round(Math.min(1, el / LIGHTS_MS) * lights) * per)
        if (lit !== shown) { shown = lit; count.current(lit) }
      }
      // a weak computer behind the projector: fewer pixels rather than a stuttering show
      slow = dt > 30 ? slow + 1 : Math.max(0, slow - 1)
      if (slow > 40 && dpr > 0.75) { dpr = dpr > 1 ? 1 : 0.75; slow = 0; fit() }
      last = t
    }
    const loop = (t: number) => { if (dead) return; draw(Math.max(t, t0)); raf = requestAnimationFrame(loop) }

    const font = getComputedStyle(cv.parentElement).fontFamily
    const begin = () => { if (dead) return; aim(font); fireUntil = t0 + (act.kind === 'winner' ? 14000 : 6500); if (still) draw(t0); else raf = requestAnimationFrame(loop) }
    const words = act.kind === 'number' ? approvedText : act.kind === 'thanks' ? 'תודה' : ''
    if (words && document.fonts?.load) document.fonts.load(`800 100px ${font}`, words).then(begin, begin)
    else begin()
    return () => { dead = true; cancelAnimationFrame(raf) }
  }, [act, approved, approvedText, goalPart, contenders, size])

  return <canvas ref={ref} className="fin__sky" aria-hidden="true" />
}
