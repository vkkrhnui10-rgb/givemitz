/**
 * Working with several layers at once, and the ready-made text designs ("combos").
 *
 * The S47 scene has no groups, so a selection of several layers lives only in the editor: the layers move, align,
 * spread out, copy and go together, and each one stays an ordinary layer in the saved design.
 */
import { formats } from 'gm/studio/editor-model.mjs'
import type { ColorRef, ProDoc, ProGradient, ProImage, ProLayer, ProShape, ProText } from '../../../domain/studio'
import { newId, shape, text } from './compose'
import { BACKDROP, isFact, removeLayer } from './proEdit'

export type Box = { x0: number; y0: number; x1: number; y1: number }
export type Edge = 'right' | 'centerX' | 'left' | 'top' | 'centerY' | 'bottom'

/** The upright box around one layer, rotation included (0..1 of the flyer). */
export function boxOf(d: ProDoc, l: ProLayer): Box {
  const [W, H] = formats[d.base.format]
  const a = (l.rotation * Math.PI) / 180, c = Math.abs(Math.cos(a)), s = Math.abs(Math.sin(a))
  const hw = (l.w * W) / 2, hh = (l.h * H) / 2
  const bw = (hw * c + hh * s) / W, bh = (hw * s + hh * c) / H
  return { x0: l.x - bw, y0: l.y - bh, x1: l.x + bw, y1: l.y + bh }
}
/** The box around several layers. */
export function boxAround(d: ProDoc, ids: string[]): Box | null {
  const ls = d.scene.filter((l) => ids.includes(l.id))
  if (!ls.length) return null
  const bs = ls.map((l) => boxOf(d, l))
  return { x0: Math.min(...bs.map((b) => b.x0)), y0: Math.min(...bs.map((b) => b.y0)), x1: Math.max(...bs.map((b) => b.x1)), y1: Math.max(...bs.map((b) => b.y1)) }
}
/** Layers whose middle is inside a box: what a drag on an empty part of the flyer picks. */
export function layersIn(d: ProDoc, b: Box): string[] {
  const x0 = Math.min(b.x0, b.x1), x1 = Math.max(b.x0, b.x1), y0 = Math.min(b.y0, b.y1), y1 = Math.max(b.y0, b.y1)
  return d.scene.filter((l) => l.visible && !l.locked && !BACKDROP.has(l.id) && l.x >= x0 && l.x <= x1 && l.y >= y0 && l.y <= y1).map((l) => l.id)
}
/** Everything that can be picked: what Ctrl+A selects. */
export const pickable = (d: ProDoc) => d.scene.filter((l) => l.visible && !l.locked && !BACKDROP.has(l.id)).map((l) => l.id)

const map = (d: ProDoc, ids: string[], f: (l: ProLayer) => Partial<ProLayer> | null): ProDoc =>
  ({ ...d, scene: d.scene.map((l) => { if (!ids.includes(l.id) || l.locked) return l; const p = f(l); return p ? ({ ...l, ...p } as ProLayer) : l }) })

export const moveMany = (d: ProDoc, ids: string[], dx: number, dy: number): ProDoc =>
  map(d, ids, (l) => ({ x: Math.max(-0.5, Math.min(1.5, l.x + dx)), y: Math.max(-0.5, Math.min(1.5, l.y + dy)) }))

/** One layer lines up with the flyer; several line up with each other (the box around them). */
export function align(d: ProDoc, ids: string[], edge: Edge): ProDoc {
  const g = ids.length > 1 ? boxAround(d, ids) : { x0: 0, y0: 0, x1: 1, y1: 1 }
  if (!g) return d
  return map(d, ids, (l) => {
    const b = boxOf(d, l)
    switch (edge) {
      case 'left': return { x: l.x + (g.x0 - b.x0) }
      case 'right': return { x: l.x + (g.x1 - b.x1) }
      case 'centerX': return { x: l.x + ((g.x0 + g.x1) / 2 - (b.x0 + b.x1) / 2) }
      case 'top': return { y: l.y + (g.y0 - b.y0) }
      case 'bottom': return { y: l.y + (g.y1 - b.y1) }
      case 'centerY': return { y: l.y + ((g.y0 + g.y1) / 2 - (b.y0 + b.y1) / 2) }
    }
  })
}

/** Even gaps between three or more layers, the first and last stay put. */
export function distribute(d: ProDoc, ids: string[], axis: 'x' | 'y'): ProDoc {
  const ls = d.scene.filter((l) => ids.includes(l.id) && !l.locked)
  if (ls.length < 3) return d
  const lo = axis === 'x' ? 'x0' : 'y0', hi = axis === 'x' ? 'x1' : 'y1'
  const items = ls.map((l) => ({ l, b: boxOf(d, l) })).sort((a, b) => a.b[lo] + a.b[hi] - (b.b[lo] + b.b[hi]))
  const span = items[items.length - 1].b[hi] - items[0].b[lo]
  const sizes = items.reduce((s, i) => s + (i.b[hi] - i.b[lo]), 0)
  const gap = (span - sizes) / (items.length - 1)
  let at = items[0].b[lo]
  const moves = new Map<string, number>()
  for (const i of items) { moves.set(i.l.id, at - i.b[lo]); at += i.b[hi] - i.b[lo] + gap }
  return map(d, ids, (l) => (moves.has(l.id) ? { [axis]: l[axis] + moves.get(l.id)! } : null))
}

/** Template texts, numbers, the logo and the background picture hide; everything else goes. */
export function removeMany(d: ProDoc, ids: string[]): ProDoc {
  let n = d
  for (const id of ids) {
    const l = n.scene.find((x) => x.id === id)
    if (!l || l.locked) continue
    if ((l.kind === 'text' && l.binding) || l.id === 'logo' || l.id === 'photo') n = { ...n, scene: n.scene.map((x) => (x.id === id ? { ...x, visible: false } : x)) }
    else n = removeLayer(n, id)
  }
  return n
}

/* ---------- copy and paste ---------- */
export type Clip = { layers: ProLayer[]; assets: { id: string; data: string }[] }
/** What a copy keeps: numbers are never copied (they come from the server); a template text becomes free text. */
export function copyOf(d: ProDoc, ids: string[]): Clip {
  const layers = d.scene.filter((l) => ids.includes(l.id) && !isFact(l)).map((l): ProLayer =>
    l.kind === 'text' && l.binding ? { ...l, binding: null, text: d.base.content[l.binding as 'title'] ?? '' } : { ...l })
  const srcs = new Set(layers.filter((l): l is ProImage => l.kind === 'image').map((l) => l.source))
  return { layers, assets: d.assets.filter((a) => srcs.has(a.id)) }
}
/** Pastes above everything, a little lower and to the side; returns the new ids. */
export function paste(d: ProDoc, clip: Clip, offset = 0.03): { doc: ProDoc; ids: string[]; skipped: number } {
  const assets = [...d.assets]
  let skipped = 0
  const out: ProLayer[] = []
  for (const l of clip.layers) {
    if (l.kind === 'image' && (l.source === 'logo' || l.source === 'background')) { skipped++; continue }
    if (l.kind === 'image' && !assets.some((a) => a.id === l.source)) {
      const a = clip.assets.find((x) => x.id === l.source)
      if (!a || assets.length >= 12) { skipped++; continue }
      assets.push(a)
    }
    out.push({ ...l, id: newId(), x: l.x + offset, y: l.y + offset, locked: false, visible: true } as ProLayer)
  }
  return { doc: { ...d, assets, scene: [...d.scene, ...out] }, ids: out.map((l) => l.id), skipped }
}

/* ---------- copy style ---------- */
export type Style = { kind: ProLayer['kind']; p: Partial<ProLayer> }
const TEXT_STYLE = ['color', 'size', 'weight', 'align', 'font', 'spacing', 'lineHeight', 'shadow', 'gradient', 'scrim', 'opacity'] as const
const SHAPE_STYLE = ['fill', 'stroke', 'strokeWidth', 'radius', 'gradient', 'opacity'] as const
const IMAGE_STYLE = ['radius', 'opacity', 'fit'] as const
export function styleOf(l: ProLayer): Style {
  const keys: readonly string[] = l.kind === 'text' ? TEXT_STYLE : l.kind === 'shape' ? SHAPE_STYLE : IMAGE_STYLE
  const p = Object.fromEntries(keys.filter((k) => k in l).map((k) => [k, structuredClone((l as unknown as Record<string, unknown>)[k])]))
  return { kind: l.kind, p: p as Partial<ProLayer> }
}
/** A style goes only on the same kind of layer; a line keeps being a line. */
export function canTakeStyle(s: Style, l: ProLayer) { return s.kind === l.kind && !l.locked }
export function applyStyle(d: ProDoc, ids: string[], s: Style): ProDoc {
  return map(d, ids, (l) => {
    if (!canTakeStyle(s, l)) return null
    if (l.kind === 'shape' && l.shape === 'line') { const p = s.p as Partial<ProShape>; return { stroke: p.stroke === undefined ? l.stroke : p.fill ?? p.stroke, fill: p.fill ?? l.fill, strokeWidth: Math.max(2, p.strokeWidth || l.strokeWidth), opacity: p.opacity ?? l.opacity } }
    return s.p
  })
}

/** Hex colours already used in the design, newest look first, for "colours in this design". */
export function usedColors(d: ProDoc, max = 8): string[] {
  const out: string[] = []
  const add = (c: ColorRef | undefined) => { if (c && /^#[0-9a-f]{6}$/i.test(c) && !out.includes(c.toLowerCase())) out.push(c.toLowerCase()) }
  for (const l of [...d.scene].reverse()) {
    if (l.kind === 'text') { add(l.color); add(l.gradient?.from); add(l.gradient?.to) }
    if (l.kind === 'shape') { add(l.fill); if (l.strokeWidth) add(l.stroke); add(l.gradient?.from); add(l.gradient?.to) }
  }
  return out.slice(0, max)
}

/* ---------- ready-made text designs ---------- */
export type ComboId = 'pair' | 'rule' | 'tag' | 'badge' | 'quote' | 'when' | 'cta' | 'stamp'
export const COMBOS: { id: ComboId; label: string }[] = [
  { id: 'pair', label: 'כותרת וכותרת משנה' },
  { id: 'rule', label: 'כותרת עם קו' },
  { id: 'tag', label: 'תגית' },
  { id: 'badge', label: 'עיגול הדגשה' },
  { id: 'quote', label: 'ציטוט' },
  { id: 'when', label: 'מתי ואיפה' },
  { id: 'cta', label: 'כפתור קריאה' },
  { id: 'stamp', label: 'חותמת' },
]
const clear: ProGradient = { from: '@bg', to: '@bg', angle: 0, fromOpacity: 0, toOpacity: 0 }
/** The layers of a ready-made text design, around the middle of the flyer. */
export function combo(id: ComboId, format: ProDoc['base']['format'], at = { x: 0.5, y: 0.5 }): ProLayer[] {
  const [W, H] = formats[format], ar = W / H
  const { x, y } = at
  const T = (p: Partial<ProText> & { x: number; y: number; w: number; h: number }) => text(newId(), { direction: 'rtl', color: '@fg', ...p })
  switch (id) {
    case 'pair': return [
      T({ x, y: y - 0.045, w: 0.84, h: 0.12, text: 'כותרת גדולה', size: 120, weight: 900 }),
      T({ x, y: y + 0.06, w: 0.78, h: 0.07, text: 'וכאן מוסיפים עוד כמה מילים', size: 54, weight: 400, opacity: 0.85 }),
    ]
    case 'rule': return [
      T({ x, y: y - 0.02, w: 0.84, h: 0.12, text: 'כותרת גדולה', size: 116, weight: 900 }),
      shape(newId(), { x, y: y + 0.06, w: 0.22, h: 0.012, shape: 'line', fill: '@accent', stroke: '@accent', strokeWidth: 10 }),
    ]
    case 'tag': return [
      shape(newId(), { x, y, w: 0.42, h: 0.085 * ar, fill: '@accent', radius: 0.5 }),
      T({ x, y, w: 0.36, h: 0.06 * ar, text: 'חדש במבצע!', size: 58, weight: 900, color: '@onAccent' }),
    ]
    case 'badge': return [
      shape(newId(), { x, y, w: 0.34, h: 0.34 * ar, shape: 'ellipse', fill: '@accent' }),
      T({ x, y: y - 0.045 * ar, w: 0.26, h: 0.05 * ar, text: 'רק', size: 50, weight: 700, color: '@onAccent' }),
      T({ x, y: y + 0.025 * ar, w: 0.28, h: 0.1 * ar, text: 'השבוע', size: 92, weight: 900, color: '@onAccent' }),
    ]
    case 'quote': return [
      T({ x: x + 0.3, y: y - 0.09, w: 0.16, h: 0.12, text: '”', size: 260, weight: 900, color: '@accent', direction: 'ltr' }),
      T({ x, y, w: 0.76, h: 0.14, text: 'מעשה טוב אחד מביא עוד אחד', size: 74, weight: 700, lineHeight: 1.2 }),
      T({ x, y: y + 0.1, w: 0.6, h: 0.05, text: 'שם הכותב', size: 42, weight: 400, opacity: 0.8 }),
    ]
    case 'when': return [
      T({ x, y: y - 0.04, w: 0.8, h: 0.075, text: 'יום חמישי, 20:00', size: 76, weight: 900, color: '@highlight' }),
      shape(newId(), { x, y, w: 0.5, h: 0.006, shape: 'line', fill: '@fg', stroke: '@fg', strokeWidth: 3, opacity: 0.5 }),
      T({ x, y: y + 0.04, w: 0.8, h: 0.06, text: 'באולם הסניף', size: 54, weight: 400 }),
    ]
    case 'cta': return [
      shape(newId(), { x, y, w: 0.6, h: 0.09 * ar, fill: '@fg', radius: 0.22 }),
      T({ x, y, w: 0.54, h: 0.06 * ar, text: 'מצטרפים בקישור', size: 58, weight: 900, color: '@bg' }),
    ]
    case 'stamp': return [
      shape(newId(), { x, y, w: 0.6, h: 0.13 * ar, fill: '@bg', stroke: '@accent', strokeWidth: 6, radius: 0.06, gradient: clear, rotation: -6 }),
      T({ x, y, w: 0.54, h: 0.08 * ar, text: 'מעשים טובים', size: 72, weight: 900, color: '@accent', spacing: 6, rotation: -6 }),
    ]
  }
}
