/**
 * The flyer as layers (S47 schema 2 "pro" document): a schema-1 base plus a scene of text, image and shape layers.
 * compose() turns a template (look + layout, see render.ts and layouts.ts) into layers, so every ornament of the
 * look is an ordinary shape that can be selected, recoloured, moved or removed, and the person can add their own
 * text, shapes, stickers and pictures. Colours that follow the palette are tokens (@bg, @accent, @fg...), so a new
 * palette recolours the whole flyer at once.
 *
 * Saving: when the server accepts schema 2 the whole scene is saved; otherwise syncBase() keeps what schema 1 can
 * hold (the nine template parts, their places, sizes, colours) and the editor says plainly what waits.
 */
import { formats, normalizeLayer, validateDocument } from 'gm/studio/editor-model.mjs'
import { resolveColor, validatePro } from 'gm/studio/pro-model.mjs'
import { textColor } from 'gm/studio/brand-model.mjs'
import type { ColorRef, FlyerDoc, LayerId, ProDoc, ProImage, ProLayer, ProShape, ProText, TextBinding } from '../../../domain/studio'
import { LOOKS } from './render'

const GOLD_LOOKS: string[] = ['premium', 'torah', 'night']
const GOLD_HI = '#f0d878'
const GOLD_LO = '#b8863a'
export type Has = Partial<Record<'value' | 'unit' | 'second' | 'third', boolean>>
const TEXT_IDS: TextBinding[] = ['title', 'headline', 'value', 'unit', 'second', 'third', 'footer', 'badge']
const common = { rotation: 0, opacity: 1, visible: true, locked: false }

export const shape = (id: string, p: Partial<ProShape> & { x: number; y: number; w: number; h: number }): ProShape =>
  ({ id, kind: 'shape', ...common, shape: 'rect', fill: '@accent', stroke: '@fg', strokeWidth: 0, radius: 0, gradient: null, ...p })
export const text = (id: string, p: Partial<ProText> & { x: number; y: number; w: number; h: number }): ProText =>
  ({ id, kind: 'text', ...common, binding: null, text: '', color: '@fg', size: 64, weight: 700, align: 'center', direction: 'auto', font: 'brand', spacing: 0, lineHeight: 1.1, shadow: null, gradient: null, ...p })
export const image = (id: string, p: Partial<ProImage> & { x: number; y: number; w: number; h: number }): ProImage =>
  ({ id, kind: 'image', ...common, source: 'background', fit: 'cover', cropX: 0.5, cropY: 0.5, zoom: 1, radius: 0, ...p })

/** A colour from the base document as a palette token where it is one, so it follows palette changes. */
function token(hex: string, d: FlyerDoc): ColorRef {
  const h = hex.toLowerCase(), p = d.palette
  if (h === p.accent.toLowerCase()) return '@accent'
  if (h === textColor(p.bg).toLowerCase()) return '@fg'
  if (h === p.bg.toLowerCase()) return '@bg'
  return hex
}

/** Template → layers. `has` says which numbers the server has for this flyer type (empty ones get no ornament). */
export function compose(base: FlyerDoc, has: Has = { value: true, unit: true }): ProDoc {
  const d: FlyerDoc = validateDocument(base)
  const [W, H] = formats[d.format]
  const ar = W / H // a circle's height in relative units is its width * W/H
  const L = (id: LayerId) => d.layers.find((l) => l.id === id)!
  const on = (id: LayerId) => L(id).visible && (id === 'value' || id === 'unit' || id === 'second' || id === 'third' ? !!has[id] : id === 'logo' ? !!d.logo : !!d.content[id as 'title'])
  const s: ProLayer[] = []
  if (d.background) {
    s.push(image('photo', { x: 0.5, y: 0.5, w: 1, h: 1, source: 'background' }))
    // The photo shows through at the top and fades into the colour below, where the text sits.
    s.push(shape('o-veil', { x: 0.5, y: 0.5, w: 1, h: 1, fill: '@bg', gradient: { from: '@bg', to: '@bg', angle: 90, fromOpacity: 0.5, toOpacity: 0.95 } }))
  }
  const circle = (id: string, x: number, y: number, r: number, fill: ColorRef, opacity = 1) => s.push(shape(id, { x, y, w: Math.max(0.006, r * 2), h: Math.max(0.006, r * 2 * ar), shape: 'ellipse', fill, opacity }))
  switch (LOOKS[d.theme]?.mark) {
    case 'blob': circle('o-blob', 0.94, 0.04 * 1, 0.17, '@accent', 0.9); circle('o-blob2', 0.06, 0.97, 0.11, '#ffffff', 0.55); break
    case 'stars': ([[0.08, 0.06, 5], [0.17, 0.11, 3], [0.88, 0.07, 4], [0.93, 0.15, 2.5], [0.79, 0.04, 2.5], [0.06, 0.9, 3], [0.94, 0.93, 4]] as const).forEach(([x, y, r], i) => circle(`o-star${i}`, x, y, Math.max(3, r) / W, '@accent', 0.75)); break
    case 'frame': s.push(shape('o-frame', { x: 0.5, y: 0.5, w: 1 - 80 / W, h: 1 - 80 / H, fill: '@bg', stroke: '@accent', strokeWidth: 2, radius: 0.006, gradient: { from: '@bg', to: '@bg', angle: 0, fromOpacity: 0, toOpacity: 0 } })); break
    case 'double':
      s.push(shape('o-frame', { x: 0.5, y: 0.5, w: 1 - 72 / W, h: 1 - 72 / H, fill: '@bg', stroke: '@accent', strokeWidth: 3, radius: 0.01, gradient: { from: '@bg', to: '@bg', angle: 0, fromOpacity: 0, toOpacity: 0 } }))
      s.push(shape('o-frame2', { x: 0.5, y: 0.5, w: 1 - 100 / W, h: 1 - 100 / H, fill: '@bg', stroke: '@accent', strokeWidth: 1.2, radius: 0.006, gradient: { from: '@bg', to: '@bg', angle: 0, fromOpacity: 0, toOpacity: 0 } }))
      break
    case 'leaf':
      s.push(shape('o-leaf', { x: 0.04, y: 0.95, w: 0.6, h: 0.32 * ar, shape: 'ellipse', fill: '@accent', opacity: 0.2, rotation: -34 }))
      s.push(shape('o-leaf2', { x: 0.98, y: 0.05, w: 0.48, h: 0.24 * ar, shape: 'ellipse', fill: '@accent', opacity: 0.2, rotation: -34 }))
      break
    case 'dots': ([[0.08, 0.08], [0.15, 0.05], [0.9, 0.1], [0.94, 0.04], [0.06, 0.93], [0.92, 0.94], [0.85, 0.97]] as const).forEach(([x, y], i) => circle(`o-dot${i}`, x, y, 0.012, '#ffffff', 0.16)); break
    case 'rule': s.push(shape('o-rule', { x: 0.5, y: 7 / H, w: 1, h: 14 / H, fill: '@accent' })); break
    default: break
  }
  const box = (id: LayerId) => { const l = L(id); return { x0: l.x - l.w / 2, y0: l.y - l.h / 2, x1: l.x + l.w / 2, y1: l.y + l.h / 2 } }
  const cellIds = (['value', 'unit'] as LayerId[]).filter(on)
  if (cellIds.length) {
    const bs = cellIds.map(box), padX = 28 / W, padY = 28 / H
    const x0 = Math.max(24 / W, Math.min(...bs.map((b) => b.x0)) - padX), x1 = Math.min(1 - 24 / W, Math.max(...bs.map((b) => b.x1)) + padX)
    const y0 = Math.max(24 / H, Math.min(...bs.map((b) => b.y0)) - padY), y1 = Math.min(1 - 24 / H, Math.max(...bs.map((b) => b.y1)) + padY)
    s.push(shape('o-cell', { x: (x0 + x1) / 2, y: (y0 + y1) / 2, w: x1 - x0, h: y1 - y0, fill: '@fg', opacity: 0.08, radius: 0.18 }))
  }
  for (const id of ['second', 'third'] as LayerId[]) if (on(id)) { const l = L(id); s.push(shape(`o-${id}`, { x: l.x, y: l.y, w: l.w, h: l.h, fill: '@fg', opacity: 0.08, radius: 0.5 })) }
  if (on('title')) { const b = box('title'); s.push(shape('o-tick', { x: (b.x0 + b.x1) / 2, y: b.y1 + 14 / H, w: 72 / W, h: Math.max(0.005, 8 / H), fill: '@accent', radius: 0.5 })) }
  if (on('badge')) { const l = L('badge'); s.push(shape('o-badge', { x: l.x, y: l.y, w: l.w, h: l.h, fill: token(l.color, d), radius: 0.5 })) }
  if (on('footer')) { const b = box('footer'); s.push(shape('o-footer', { x: (b.x0 + b.x1) / 2, y: b.y0 - 13 / H, w: (b.x1 - b.x0) * 0.6, h: 0.005, shape: 'line', fill: '@fg', stroke: '@fg', strokeWidth: 2, opacity: 0.18 })) }
  for (const id of TEXT_IDS) {
    const l = L(id)
    s.push(text(id, {
      binding: id, x: l.x, y: l.y, w: l.w, h: l.h, size: l.size, weight: id === 'value' ? 900 : l.weight, align: l.align, visible: l.visible,
      color: id === 'badge' ? '@onAccent' : token(l.color, d), font: id === 'value' ? 'number' : 'brand', direction: id === 'value' ? 'ltr' : 'rtl',
      lineHeight: id === 'headline' || id === 'footer' ? 1.12 : 1.05,
      // Gold looks: the number is gold leaf, light at one end and deep at the other.
      gradient: id === 'value' && GOLD_LOOKS.includes(d.theme) ? { from: GOLD_HI, to: GOLD_LO, angle: 0, fromOpacity: 1, toOpacity: 1 } : null,
    }))
  }
  const lg = L('logo')
  s.push(image('logo', { x: lg.x, y: lg.y, w: lg.w, h: lg.h, source: 'logo', fit: 'contain', visible: lg.visible && !!d.logo }))
  return { schema: 2, base: d, scene: s, assets: [] }
}

/** Re-apply a template's layers while keeping everything the person added (layers whose id starts with "u-"). */
export function recompose(pro: ProDoc, base: FlyerDoc, has: Has): ProDoc {
  const next = compose(base, has)
  const extras = pro.scene.filter((l) => l.id.startsWith('u-') && l.id !== 'u-bggrad')
  // The background blend stays right above the background picture; everything else added stays on top.
  const bg = pro.scene.filter((l) => l.id === 'u-bggrad')
  const floor = next.scene.filter((l) => l.id === 'photo' || l.id === 'o-veil').length
  return { ...next, scene: [...next.scene.slice(0, floor), ...bg, ...next.scene.slice(floor), ...extras], assets: pro.assets.filter((a) => extras.some((l) => l.kind === 'image' && l.source === a.id)) }
}

/** What schema 1 can keep: the nine template parts as they are now placed and coloured. */
export function syncBase(pro: ProDoc): FlyerDoc {
  const b = pro.base
  const layers = b.layers.map((l) => {
    const s = pro.scene.find((x) => (l.id === 'logo' ? x.id === 'logo' : x.kind === 'text' && x.binding === l.id))
    if (!s) return l
    const n = { ...l, x: s.x, y: s.y, w: Math.min(1, s.w), h: Math.min(0.6, s.h), visible: s.visible }
    // The badge's colour in schema 1 is its pill; every other part's is its text.
    const pill = pro.scene.find((x) => x.id === 'o-badge')
    const col = s.id === 'badge' ? (pill?.kind === 'shape' ? pill.fill : '@accent') : s.kind === 'text' ? s.color : l.color
    if (s.kind === 'text') Object.assign(n, { size: Math.round(Math.max(18, Math.min(360, s.size))), color: resolveColor(col, b.palette) ?? l.color, align: s.align, weight: s.weight })
    return normalizeLayer(n)
  })
  return validateDocument({ ...b, layers })
}

const round = (v: unknown): unknown => (typeof v === 'number' ? Math.round(v * 1000) / 1000 : Array.isArray(v) ? v.map(round) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, round(x)])) : v)
/** True when the design holds more than schema 1 can keep (added layers, rotation, effects, changed ornaments...). */
export function hasExtras(pro: ProDoc, has: Has): boolean {
  if (pro.scene.some((l) => l.id.startsWith('u-'))) return true
  const plain = compose(syncBase(pro), has)
  return JSON.stringify(round(plain.scene)) !== JSON.stringify(round(pro.scene))
}

export const isPro = (d: { schema: number }): d is ProDoc => d.schema === 2
export function checkPro(d: ProDoc): ProDoc { return validatePro(d) }
export const newId = () => `u-${Math.random().toString(36).slice(2, 9)}`
