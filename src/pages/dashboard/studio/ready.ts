/**
 * Ready designs for moments of a campaign: a look, a layout and a few decorations (a tag, stickers, a stamp).
 * The decorations are ordinary added layers (ids "u-rd-..."), so they can be moved, changed or removed, and a
 * second ready design replaces the first one's decorations instead of piling up.
 *
 * Every ready design moves the layout's texts a little so the tag has its own place (`place`, `tag.y`), and
 * stickers go to corners that no text covers. So a decoration does not sit on a number, a title or a line.
 */
import { formats } from 'gm/studio/editor-model.mjs'
import type { LayerId, ProDoc, ProLayer, ProText, StudioTheme } from '../../../domain/studio'
import type { Has } from './compose'
import { recompose, shape, text } from './compose'
import { applyLayout, type Box, type LayoutId } from './layouts'
import { applyLook } from './render'

export type ReadyId = 'launch' | 'lastday' | 'thanks' | 'record' | 'hanukkah' | 'shabbat'
/** `place` moves the layout's parts so the tag has its own room (`tag.y`, square coordinates); nothing is squeezed between two texts. */
export interface Ready { id: ReadyId; label: string; look: StudioTheme; layout: LayoutId; tag: { text: string; kind: 'pill' | 'stamp'; y: number }; place: Partial<Record<LayerId, Box>>; stickers: string[] }
export const READY: Ready[] = [
  { id: 'launch', label: 'יוצאים לדרך', look: 'school', layout: 'hero', tag: { text: 'יוצאים לדרך!', kind: 'pill', y: 0.2 }, stickers: ['🎉'],
    place: { title: [0.5, 0.085, 0.52, 0.055, 44], value: [0.5, 0.395, 0.9, 0.25, 280], unit: [0.5, 0.545, 0.85, 0.07, 62], headline: [0.5, 0.675, 0.86, 0.12, 84], second: [0.5, 0.785, 0.82, 0.055, 42], third: [0.5, 0.845, 0.82, 0.05, 38] } },
  { id: 'lastday', label: 'יום אחרון', look: 'bright', layout: 'poster', tag: { text: 'יום אחרון!', kind: 'stamp', y: 0.405 }, stickers: ['⏰'],
    place: { headline: [0.5, 0.25, 0.9, 0.22, 112], value: [0.5, 0.59, 0.88, 0.17, 185], unit: [0.5, 0.71, 0.85, 0.065, 56], second: [0.5, 0.785, 0.82, 0.05, 40], third: [0.5, 0.84, 0.82, 0.045, 36] } },
  { id: 'thanks', label: 'תודה', look: 'community', layout: 'headline', tag: { text: 'תודה לכל מי שהשתתף', kind: 'pill', y: 0.8 }, stickers: ['❤️', '🙏'],
    place: { headline: [0.5, 0.17, 0.84, 0.18, 112], value: [0.5, 0.41, 0.88, 0.24, 250], unit: [0.5, 0.565, 0.85, 0.075, 62], second: [0.5, 0.65, 0.82, 0.055, 44], third: [0.5, 0.71, 0.82, 0.05, 40], title: [0.5, 0.88, 0.62, 0.045, 38], footer: [0.5, 0.94, 0.62, 0.04, 34] } },
  { id: 'record', label: 'שיא חדש', look: 'premium', layout: 'top', tag: { text: 'שיא חדש!', kind: 'stamp', y: 0.515 }, stickers: ['🏆', '✨'],
    place: { title: [0.5, 0.09, 0.56, 0.05, 40], value: [0.5, 0.265, 0.88, 0.23, 260], unit: [0.5, 0.418, 0.85, 0.06, 56], headline: [0.5, 0.665, 0.84, 0.13, 90], second: [0.5, 0.77, 0.82, 0.05, 42], third: [0.5, 0.825, 0.82, 0.045, 38], footer: [0.5, 0.915, 0.62, 0.05, 38] } },
  { id: 'hanukkah', label: 'חנוכה', look: 'night', layout: 'classic', tag: { text: 'חג אורים שמח', kind: 'pill', y: 0.82 }, stickers: ['🕎', '✨'],
    place: { title: [0.5, 0.1, 0.56, 0.055, 46], headline: [0.5, 0.225, 0.86, 0.12, 96], value: [0.5, 0.425, 0.88, 0.24, 240], unit: [0.5, 0.58, 0.85, 0.075, 62], second: [0.5, 0.665, 0.82, 0.055, 44], third: [0.5, 0.725, 0.82, 0.05, 40], footer: [0.5, 0.92, 0.6, 0.05, 40] } },
  { id: 'shabbat', label: 'שבת', look: 'torah', layout: 'side', tag: { text: 'שבת שלום', kind: 'pill', y: 0.125 }, stickers: ['🕯️', '🕯️'],
    place: { title: [0.5, 0.215, 0.8, 0.055, 44, 'right'], headline: [0.5, 0.345, 0.8, 0.14, 94, 'right'], value: [0.5, 0.535, 0.8, 0.21, 230, 'right'], unit: [0.5, 0.675, 0.8, 0.07, 60, 'right'], second: [0.5, 0.755, 0.8, 0.05, 42, 'right'], third: [0.5, 0.81, 0.8, 0.045, 38, 'right'], footer: [0.6, 0.9, 0.6, 0.05, 38, 'right'] } },
]
/** A ready design without a number: the message in the middle and the tag under it. */
const WORDS: Partial<Record<LayerId, Box>> = { title: [0.5, 0.14, 0.6, 0.055, 44], headline: [0.5, 0.42, 0.84, 0.32, 150], footer: [0.5, 0.92, 0.6, 0.05, 40] }
const WORDS_TAG = 0.7
export const isReadyLayer = (l: ProLayer) => l.id.startsWith('u-rd-')
let n = 0
const rid = () => `u-rd-${(++n).toString(36)}${Math.random().toString(36).slice(2, 6)}`

type Rect = { x0: number; y0: number; x1: number; y1: number }
const boxes = (d: ProDoc): Rect[] => d.scene
  .filter((l) => l.visible && ((l.kind === 'text' && !!(l as ProText).binding) || l.id === 'logo'))
  .map((l) => ({ x0: l.x - l.w / 2, y0: l.y - l.h / 2, x1: l.x + l.w / 2, y1: l.y + l.h / 2 }))
const hits = (a: Rect, b: Rect) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1

/** Corners that no text covers, best first. */
export function freeCorners(d: ProDoc, size: number): { x: number; y: number }[] {
  const [W, H] = formats[d.base.format], ar = W / H
  const s = size / 2, sh = (size * ar) / 2, bs = boxes(d)
  const spots = [{ x: 0.13, y: 0.12 }, { x: 0.87, y: 0.86 }, { x: 0.13, y: 0.86 }, { x: 0.87, y: 0.12 }, { x: 0.13, y: 0.5 }, { x: 0.87, y: 0.5 }]
  return spots.filter((p) => !bs.some((b) => hits({ x0: p.x - s, y0: p.y - sh, x1: p.x + s, y1: p.y + sh }, b)))
}

/** The decorations of a ready design, placed for this flyer. */
export function readyLayers(d: ProDoc, r: Ready, number = true): ProLayer[] {
  const [W, H] = formats[d.base.format], ar = W / H
  const out: ProLayer[] = []
  const words = !d.scene.some((l) => l.id === 'value' && l.visible) || !number
  const th = 0.085 * ar, tw = Math.min(0.72, 0.14 + r.tag.text.length * 0.028)
  const y = words ? WORDS_TAG : r.tag.y, rot = r.tag.kind === 'stamp' ? -5 : 0
  // A right-aligned design keeps its tag on the same line as its texts.
  const head = d.scene.find((l) => l.id === 'headline')
  const x = !words && head?.kind === 'text' && head.align === 'right' ? head.x + head.w / 2 - tw / 2 : 0.5
  if (r.tag.kind === 'pill') out.push(shape(rid(), { x, y, w: tw, h: th, fill: '@accent', radius: 0.5 }))
  else out.push(shape(rid(), { x, y, w: tw, h: th, fill: '@bg', stroke: '@accent', strokeWidth: 6, radius: 0.08, rotation: rot, gradient: { from: '@bg', to: '@bg', angle: 0, fromOpacity: 0, toOpacity: 0 } }))
  out.push(text(rid(), { x, y, w: tw * 0.9, h: th * 0.72, text: r.tag.text, size: Math.round(th * H * 0.55), weight: 900, color: r.tag.kind === 'pill' ? '@onAccent' : '@accent', direction: 'rtl', rotation: rot, spacing: r.tag.kind === 'stamp' ? 3 : 0 }))
  const size = 0.13
  const tag = { x0: x - tw / 2, y0: y - th / 2, x1: x + tw / 2, y1: y + th / 2 }
  const spots = freeCorners(d, size).filter((p) => !hits(tag, { x0: p.x - size / 2, y0: p.y - (size * ar) / 2, x1: p.x + size / 2, y1: p.y + (size * ar) / 2 }))
  r.stickers.forEach((s, i) => { const p = spots[i]; if (p) out.push(text(rid(), { x: p.x, y: p.y, w: size, h: size * ar, text: s, size: Math.round(size * W * 0.75), weight: 400, direction: 'ltr', rotation: i % 2 ? 8 : -8 })) })
  return out
}

/** The flyer in a ready design: the look and layout, the person's own layers kept, the last ready decorations replaced. */
export function applyReady(d: ProDoc, r: Ready, has: Has): ProDoc {
  const own = { ...d, scene: d.scene.filter((l) => !isReadyLayer(l)) }
  const next = recompose(own, applyLayout(applyLook(d.base, r.look), r.layout, !!has.value, has.value ? r.place : WORDS), has)
  const deco = readyLayers(next, r, !!has.value)
  return { ...next, scene: [...next.scene, ...deco] }
}

/** Ready designs whose moment the words of a request name (for the AI designer's free fallback). */
const RWORDS: [RegExp, ReadyId][] = [
  [/פתיח|מתחיל|יוצאים|השקה|לדרך/, 'launch'],
  [/אחרון|נגמר|סיום|מסתיים|הזדמנות אחרונה/, 'lastday'],
  [/תודה|הוקרה|מודים/, 'thanks'],
  [/שיא|רקורד|הישג/, 'record'],
  [/חנוכה|נר|אורים|סופגני/, 'hanukkah'],
  [/שבת|שישי|נרות/, 'shabbat'],
]
export const readyFor = (prompt: string): Ready[] => RWORDS.filter(([re]) => re.test(prompt)).map(([, id]) => READY.find((r) => r.id === id)!)
