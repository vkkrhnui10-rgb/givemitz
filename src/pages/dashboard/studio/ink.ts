/**
 * What is really seen of a layer. A text's box is wider and taller than its letters, so picking, framing and lining up
 * by the box caught the wrong line; everything the hand touches goes by the letters themselves.
 */
import { formats } from 'gm/studio/editor-model.mjs'
import { textFor } from 'gm/studio/pro-model.mjs'
import type { ProDoc, ProLayer, ProText } from '../../../domain/studio'
import { BACKDROP } from './proEdit'
import { layoutText, type ProResources } from './proRender'

/** Pixels of the flyer, from the middle of the layer, before its rotation. `size` is the size the letters are drawn at. */
export interface Ink { x0: number; y0: number; x1: number; y1: number; size: number }
export type InkOf = (l: ProLayer) => Ink | null
export type Box = { x0: number; y0: number; x1: number; y1: number }

let ctx: CanvasRenderingContext2D | null | undefined
const pen = () => (ctx === undefined ? (ctx = (() => { try { return document.createElement('canvas').getContext('2d') } catch { return null } })()) : ctx)
const kept = new Map<string, Ink>()
export const boxInk = (d: ProDoc, l: ProLayer): Ink => { const [W, H] = formats[d.base.format]; return { x0: (-l.w * W) / 2, y0: (-l.h * H) / 2, x1: (l.w * W) / 2, y1: (l.h * H) / 2, size: l.kind === 'text' ? l.size : 0 } }
const familyOf = (l: ProText, res: ProResources) => (l.font === 'number' ? res.numberFont : res.font)

/** Null when nothing of the layer is seen: an empty text, a picture that is not there. */
export function inkOf(d: ProDoc, l: ProLayer, facts: Record<string, unknown>, res: ProResources): Ink | null {
  const [W, H] = formats[d.base.format], w = l.w * W, h = l.h * H, box = boxInk(d, l)
  if (l.kind === 'shape') return box
  if (l.kind === 'image') {
    const im = res.imgs[l.source]
    if (!im) return null
    if (l.fit !== 'contain' || !im.width) return box
    const k = Math.min(w / im.width, h / im.height) * l.zoom, iw = Math.min(w, im.width * k) / 2, ih = Math.min(h, im.height * k) / 2
    return { x0: -iw, y0: -ih, x1: iw, y1: ih, size: 0 }
  }
  const t = textFor(d, facts, l), c = pen()
  if (!String(t ?? '').trim()) return null
  if (!c) return box
  const font = familyOf(l, res), key = [t, font, w, h, l.size, l.weight, l.align, l.direction, l.spacing, l.lineHeight].join('|')
  const had = kept.get(key)
  if (had) return had
  const lay = layoutText(c, l, t, w, h, font), x = l.align === 'left' ? -w / 2 : l.align === 'right' ? w / 2 : 0
  const n: Ink = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity, size: lay.size }
  lay.lines.forEach((line, i) => {
    if (!line.trim()) return
    const m = c.measureText(line), y = (i - (lay.lines.length - 1) / 2) * lay.size * l.lineHeight
    n.x0 = Math.min(n.x0, x - m.actualBoundingBoxLeft); n.x1 = Math.max(n.x1, x + m.actualBoundingBoxRight)
    n.y0 = Math.min(n.y0, y - m.actualBoundingBoxAscent); n.y1 = Math.max(n.y1, y + m.actualBoundingBoxDescent)
  })
  if (![n.x0, n.x1, n.y0, n.y1].every(Number.isFinite)) return box
  const out: Ink = { x0: Math.max(box.x0, n.x0), y0: Math.max(box.y0, n.y0), x1: Math.min(box.x1, n.x1), y1: Math.min(box.y1, n.y1), size: n.size }
  if (kept.size > 400) kept.clear()
  // A face that is still loading measures as another one: what was measured then is not kept.
  if (typeof document !== 'undefined' && document.fonts?.check?.(`${l.weight} 20px "${font}"`) !== false) kept.set(key, out)
  return out
}

/** A step in the layer's own directions, as a new middle (0..1). */
export function shift(d: ProDoc, l: ProLayer, dx: number, dy: number): { x: number; y: number } {
  const [W, H] = formats[d.base.format], a = (l.rotation * Math.PI) / 180
  return { x: l.x + (dx * Math.cos(a) - dy * Math.sin(a)) / W, y: l.y + (dx * Math.sin(a) + dy * Math.cos(a)) / H }
}
/** A point of the flyer (0..1), in the layer's own pixels. */
export function local(d: ProDoc, l: ProLayer, x: number, y: number) {
  const [W, H] = formats[d.base.format], a = (-l.rotation * Math.PI) / 180, dx = (x - l.x) * W, dy = (y - l.y) * H
  return { x: dx * Math.cos(a) - dy * Math.sin(a), y: dx * Math.sin(a) + dy * Math.cos(a) }
}

/** A frame is a transparent shape with a line: only its line is a target, so taps inside it reach what is inside. */
const isFrame = (l: ProLayer) => l.kind === 'shape' && l.gradient?.fromOpacity === 0 && l.gradient?.toOpacity === 0 && l.strokeWidth > 0
const away = (n: Ink, p: { x: number; y: number }) => Math.hypot(Math.max(n.x0 - p.x, 0, p.x - n.x1), Math.max(n.y0 - p.y, 0, p.y - n.y1))

/** The layer the hand means. The topmost thing under the point; a word or a picture that is only just missed (within `near`
 *  pixels of the flyer) still wins over the shape behind it. */
export function hitAt(d: ProDoc, x: number, y: number, ink: InkOf, near = 0): string | null {
  let under: string | null = null, best: string | null = null, gap = Infinity
  for (const l of [...d.scene].reverse()) {
    if (!l.visible || l.locked || !l.opacity || BACKDROP.has(l.id)) continue
    const n = ink(l)
    if (!n) continue
    const p = local(d, l, x, y), g = away(n, p), slop = l.kind === 'shape' && l.shape === 'line' ? Math.max(14, near) : 0
    if (l.kind !== 'shape') {
      if (g === 0) return best && l.kind === 'image' ? best : l.id
      if (g <= near && g < gap) { best = l.id; gap = g }
      continue
    }
    if (g > slop) continue
    if (isFrame(l) && p.x > n.x0 + 28 && p.x < n.x1 - 28 && p.y > n.y0 + 28 && p.y < n.y1 - 28) continue
    under = l.id
    break
  }
  return best ?? under
}
/** Whether a point is on a layer's frame, `pad` pixels around what is seen. */
export const onLayer = (d: ProDoc, l: ProLayer, x: number, y: number, n: Ink, pad: number) => away(n, local(d, l, x, y)) <= pad

/** The upright box around what is seen of a layer, rotation included (0..1 of the flyer). */
export function seenBox(d: ProDoc, l: ProLayer, n: Ink): Box {
  const ps = [[n.x0, n.y0], [n.x1, n.y0], [n.x0, n.y1], [n.x1, n.y1]].map(([x, y]) => shift(d, l, x, y))
  return { x0: Math.min(...ps.map((p) => p.x)), y0: Math.min(...ps.map((p) => p.y)), x1: Math.max(...ps.map((p) => p.x)), y1: Math.max(...ps.map((p) => p.y)) }
}

/** Moving with a pull towards the page's middle and margins, and the edges and middles of what is seen of the others. */
export function snapSeen(d: ProDoc, id: string, x: number, y: number, ink: InkOf, pull: number) {
  const l = d.scene.find((q) => q.id === id)!, at = { ...l, x, y } as ProLayer, b = seenBox(d, at, ink(l) ?? boxInk(d, l))
  const others = d.scene.filter((o) => o.id !== id && o.visible && !BACKDROP.has(o.id)).flatMap((o) => { const n = ink(o); return n ? [seenBox(d, o, n)] : [] })
  const one = (lo: 'x0' | 'y0', hi: 'x1' | 'y1') => {
    let best = pull, by = 0, guide: number[] = []
    const mine = [(b[lo] + b[hi]) / 2, b[lo], b[hi]]
    for (const t of [0.5, 0, 0.05, 0.95, 1, ...others.flatMap((o) => [(o[lo] + o[hi]) / 2, o[lo], o[hi]])]) for (const m of mine) if (Math.abs(t - m) < best - 1e-9) { best = Math.abs(t - m); by = t - m; guide = [t] }
    return { by, guide }
  }
  const h = one('x0', 'x1'), v = one('y0', 'y1')
  return { x: x + h.by, y: y + v.by, guides: { x: h.guide, y: v.guide } }
}

const PAGE = 0.97
/** The letters at exactly this size: the box grows with them, so a bigger number is always bigger letters. */
export function sized(d: ProDoc, l: ProText, want: number, facts: Record<string, unknown>, res: ProResources): Partial<ProText> {
  const [W, H] = formats[d.base.format], c = pen(), t = String(textFor(d, facts, l) ?? ''), now = inkOf(d, l, facts, res)
  let size = Math.max(10, Math.min(600, Math.round(want)))
  if (!c || !t.trim() || !now) return { size }
  const font = familyOf(l, res), most = Math.max(l.w * W, PAGE * W)
  const wide = (words: string[], s: number) => { layoutText(c, { ...l, size: s }, words[0] || 'א', 1e6, 1e6, font); return Math.max(...words.map((x) => c.measureText(x).width)) }
  const word = wide(t.split(/\s+/).filter(Boolean), size)
  if (word > most) size = Math.max(10, Math.floor((size * most) / word))
  const w = Math.min(most, Math.max(l.w * W, wide(t.split('\n'), now.size) <= l.w * W + 1 ? wide(t.split('\n'), size) + 4 : ((l.w * W) / now.size) * size))
  const lay = layoutText(c, { ...l, size }, t, w, 1e6, font), h = Math.max(l.h * H, lay.height + 2)
  const side = l.align === 'right' ? (l.w * W - w) / 2 : l.align === 'left' ? (w - l.w * W) / 2 : 0
  return { size, w: Math.min(2, w / W), h: Math.min(2, h / H), ...shift(d, l, side, 0) }
}

/** Dragging a corner: everything grows from the opposite corner of what is seen. */
export function scaled(d: ProDoc, l: ProLayer, n: Ink, h: 'nw' | 'ne' | 'sw' | 'se', x: number, y: number): Partial<ProLayer> {
  const p = local(d, l, x, y), ax = h.includes('w') ? n.x1 : n.x0, ay = h.includes('n') ? n.y1 : n.y0
  const cx = h.includes('w') ? n.x0 : n.x1, cy = h.includes('n') ? n.y0 : n.y1
  // Along the diagonal, so the corner stays under the hand whichever way it goes.
  const vx = cx - ax, vy = cy - ay, len = vx * vx + vy * vy || 1
  let f = Math.max(0.05, Math.min(12, ((p.x - ax) * vx + (p.y - ay) * vy) / len))
  f = Math.min(f, 2 / l.w, 2 / l.h); f = Math.max(f, 0.01 / l.w, 0.006 / l.h)
  if (l.kind === 'text') f = Math.max(10 / n.size, Math.min(600 / n.size, f))
  const out: Partial<ProLayer> = { w: l.w * f, h: l.h * f, ...shift(d, l, ax * (1 - f), ay * (1 - f)) }
  if (l.kind === 'text') (out as Partial<ProText>).size = Math.max(10, Math.floor(n.size * f + 1e-6))
  return out
}

/** Dragging a side. A text keeps its size and breaks into lines; anything else gets wider or narrower. */
export function widened(d: ProDoc, l: ProLayer, n: Ink, h: 'w' | 'e', x: number, y: number, facts: Record<string, unknown>, res: ProResources): Partial<ProLayer> {
  const [W, H] = formats[d.base.format], p = local(d, l, x, y), fixed = h === 'e' ? n.x0 : n.x1, dir = h === 'e' ? 1 : -1
  let w = Math.max(0.03 * W, Math.min(2 * W, (p.x - fixed) * dir))
  if (l.kind !== 'text') return { w: w / W, ...shift(d, l, fixed + (dir * w) / 2, 0) }
  const c = pen(), t = String(textFor(d, facts, l) ?? '')
  if (!c || !t.trim()) return {}
  const font = familyOf(l, res), at = { ...l, size: n.size }
  layoutText(c, at, 'א', 1e6, 1e6, font)
  w = Math.max(w, ...t.split(/\s+/).filter(Boolean).map((q) => c.measureText(q).width + 3))
  const lay = layoutText(c, at, t, w, 1e6, font)
  return { size: n.size, w: Math.min(2, w / W), h: Math.min(2, (lay.height + 2) / H), ...shift(d, l, fixed + (dir * w) / 2, 0) } as Partial<ProText>
}

/** Where the rotation handle stands: the first side with no other layer under it. None is better than one in the way. */
export function freeSide(d: ProDoc, l: ProLayer, n: Ink, ink: InkOf, gap: number): 'bottom' | 'top' | 'left' | 'right' | null {
  const spots = { bottom: [(n.x0 + n.x1) / 2, n.y1 + gap], top: [(n.x0 + n.x1) / 2, n.y0 - gap], left: [n.x0 - gap, (n.y0 + n.y1) / 2], right: [n.x1 + gap, (n.y0 + n.y1) / 2] } as const
  const rest = { ...d, scene: d.scene.filter((o) => o.id !== l.id && o.kind !== 'shape') }
  for (const k of ['bottom', 'top', 'left', 'right'] as const) {
    const p = shift(d, l, spots[k][0], spots[k][1])
    if (p.x > 0.02 && p.x < 0.98 && p.y > 0.02 && p.y < 0.98 && !hitAt(rest, p.x, p.y, ink, gap * 0.7)) return k
  }
  return null
}
