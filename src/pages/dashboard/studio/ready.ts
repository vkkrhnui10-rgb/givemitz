/**
 * Ready designs for moments of a campaign: a look, a layout and a few decorations (a tag, stickers, a stamp).
 * The decorations are ordinary added layers (ids "u-rd-..."), so they can be moved, changed or removed, and a
 * second ready design replaces the first one's decorations instead of piling up.
 *
 * Places are found, not fixed: the tag goes in the widest empty band between the texts of the layout, and
 * stickers go to corners that no text covers. So a decoration does not sit on a number or a title.
 */
import { formats } from 'gm/studio/editor-model.mjs'
import type { ProDoc, ProLayer, ProText, StudioTheme } from '../../../domain/studio'
import type { Has } from './compose'
import { recompose, shape, text } from './compose'
import { applyLayout, type LayoutId } from './layouts'
import { applyLook } from './render'
import { liveLayer } from './live'

export type ReadyId = 'launch' | 'lastday' | 'thanks' | 'record' | 'hanukkah' | 'shabbat' | 'leaders' | 'daily' | 'raffle' | 'group'
/** extra: a live leaderboard, a box for today's task, or the group's own name (live, for a flyer per group). */
export interface Ready { id: ReadyId; label: string; look: StudioTheme; layout: LayoutId; tag?: { text: string; kind: 'pill' | 'stamp' }; stickers: string[]; extra?: 'rank' | 'task' | 'group' }
export const READY: Ready[] = [
  { id: 'leaders', label: 'טבלת מובילים', look: 'youth', layout: 'photo', tag: { text: 'הקבוצות המובילות', kind: 'pill' }, stickers: ['🏆'], extra: 'rank' },
  { id: 'daily', label: 'משימת היום', look: 'minimal', layout: 'headline', tag: { text: 'משימת היום', kind: 'pill' }, stickers: ['📌'], extra: 'task' },
  { id: 'raffle', label: 'הגרלה ופרסים', look: 'bright', layout: 'hero', tag: { text: 'הגרלה בין המשתתפים', kind: 'stamp' }, stickers: ['🎁', '🎟️'] },
  { id: 'group', label: 'פלייר לקבוצה', look: 'school', layout: 'top', stickers: ['💪'], extra: 'group' },
  { id: 'launch', label: 'יוצאים לדרך', look: 'school', layout: 'hero', tag: { text: 'יוצאים לדרך!', kind: 'pill' }, stickers: ['🎉', '✨'] },
  { id: 'lastday', label: 'יום אחרון', look: 'bright', layout: 'poster', tag: { text: 'יום אחרון!', kind: 'stamp' }, stickers: ['⏰'] },
  { id: 'thanks', label: 'תודה', look: 'community', layout: 'headline', tag: { text: 'תודה לכל מי שהשתתף', kind: 'pill' }, stickers: ['❤️', '🙏'] },
  { id: 'record', label: 'שיא חדש', look: 'premium', layout: 'top', tag: { text: 'שיא חדש!', kind: 'stamp' }, stickers: ['🏆'] },
  { id: 'hanukkah', label: 'חנוכה', look: 'night', layout: 'classic', tag: { text: 'חג אורים שמח', kind: 'pill' }, stickers: ['🕎', '✨'] },
  { id: 'shabbat', label: 'שבת', look: 'torah', layout: 'side', tag: { text: 'שבת שלום', kind: 'pill' }, stickers: ['🕯️', '🕯️'] },
]
export const isReadyLayer = (l: ProLayer) => l.id.startsWith('u-rd-') || /^u-live-[a-z]+-rd/.test(l.id)
const rdLive = (l: ProText): ProText => ({ ...l, id: l.id.replace(/^(u-live-[a-z]+-)/, '$1rd') })
let n = 0
const rid = () => `u-rd-${(++n).toString(36)}${Math.random().toString(36).slice(2, 6)}`

type Box = { x0: number; y0: number; x1: number; y1: number }
const boxes = (d: ProDoc): Box[] => d.scene
  .filter((l) => l.visible && ((l.kind === 'text' && !!(l as ProText).binding) || l.id === 'logo'))
  .map((l) => ({ x0: l.x - l.w / 2, y0: l.y - l.h / 2, x1: l.x + l.w / 2, y1: l.y + l.h / 2 }))
const hits = (a: Box, b: Box) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1

/** The widest empty horizontal band between the texts, as its middle and height (0..1). */
export function freeBand(d: ProDoc): { y: number; h: number } {
  const bs = boxes(d).sort((a, b) => a.y0 - b.y0)
  let best = { y: 0.5, h: 0 }, last = 0.03
  for (const b of bs) {
    if (b.y0 - last > best.h) best = { y: (last + b.y0) / 2, h: b.y0 - last }
    last = Math.max(last, b.y1)
  }
  if (0.97 - last > best.h) best = { y: (last + 0.97) / 2, h: 0.97 - last }
  return best
}

/** Corners that no text covers, best first. */
export function freeCorners(d: ProDoc, size: number): { x: number; y: number }[] {
  const [W, H] = formats[d.base.format], ar = W / H
  const s = size / 2, sh = (size * ar) / 2, bs = boxes(d)
  const spots = [{ x: 0.12, y: 0.9 }, { x: 0.88, y: 0.9 }, { x: 0.88, y: 0.1 }, { x: 0.12, y: 0.1 }, { x: 0.1, y: 0.5 }, { x: 0.9, y: 0.5 }]
  return spots.filter((p) => !bs.some((b) => hits({ x0: p.x - s, y0: p.y - sh, x1: p.x + s, y1: p.y + sh }, b)))
}

/** The decorations of a ready design, placed for this flyer. */
export function readyLayers(d: ProDoc, r: Ready): ProLayer[] {
  const [W, H] = formats[d.base.format], ar = W / H
  const out: ProLayer[] = []
  const band = freeBand(d)
  // With an extra part, the tag takes the top of the empty band and the part fills the rest.
  let room = { y0: band.y - band.h / 2, y1: band.y + band.h / 2 }
  if (r.tag) {
    const th = Math.min(0.085 * ar, Math.max(0.045, (r.extra ? band.h * 0.22 : band.h * 0.8))), tw = Math.min(0.72, 0.14 + r.tag.text.length * 0.028)
    const y = band.h < 0.05 ? 0.93 : r.extra ? room.y0 + th / 2 + 0.012 : band.y
    if (r.extra) room = { y0: y + th / 2 + 0.015, y1: room.y1 }
    const rot = r.tag.kind === 'stamp' ? -5 : 0
    if (r.tag.kind === 'pill') out.push(shape(rid(), { x: 0.5, y, w: tw, h: th, fill: '@accent', radius: 0.5 }))
    else out.push(shape(rid(), { x: 0.5, y, w: tw, h: th, fill: '@bg', stroke: '@accent', strokeWidth: 6, radius: 0.08, rotation: rot, gradient: { from: '@bg', to: '@bg', angle: 0, fromOpacity: 0, toOpacity: 0 } }))
    out.push(text(rid(), { x: 0.5, y, w: tw * 0.9, h: th * 0.72, text: r.tag.text, size: Math.round(th * H * 0.55), weight: 900, color: r.tag.kind === 'pill' ? '@onAccent' : '@accent', direction: 'rtl', rotation: rot, spacing: r.tag.kind === 'stamp' ? 3 : 0 }))
  }
  if (r.extra) {
    const h = Math.max(0.06, room.y1 - room.y0 - 0.01), y = (room.y0 + room.y1) / 2
    if (r.extra === 'rank') { const l = liveLayer('rank', d.base.format); out.push({ ...rdLive(l), y, h: Math.min(h, 0.34), size: Math.round(Math.min(72, (Math.min(h, 0.34) * H) / 4.2)) }) }
    if (r.extra === 'task') out.push(text(rid(), { x: 0.5, y, w: 0.8, h: Math.min(h, 0.2), text: 'כאן כותבים את המשימה של היום', size: Math.round(Math.min(80, (Math.min(h, 0.2) * H) / 2.6)), weight: 700, direction: 'rtl', lineHeight: 1.2 }))
    if (r.extra === 'group') {
      const g = liveLayer('gname', d.base.format), p = liveLayer('grank', d.base.format), gh = Math.min(h * 0.6, 0.12)
      out.push({ ...rdLive(g), y: room.y0 + gh / 2, h: gh, size: Math.round((gh * H) / 1.5) })
      out.push({ ...rdLive(p), y: room.y0 + gh + 0.05, h: 0.06, size: 52, color: '@highlight' })
    }
  }
  const size = 0.13
  const spots = freeCorners(d, size)
  r.stickers.forEach((s, i) => { const p = spots[i]; if (p) out.push(text(rid(), { x: p.x, y: p.y, w: size, h: size * ar, text: s, size: Math.round(size * W * 0.75), weight: 400, direction: 'ltr', rotation: i % 2 ? 8 : -8 })) })
  return out
}

/** The flyer in a ready design: the look and layout, the person's own layers kept, the last ready decorations replaced. */
export function applyReady(d: ProDoc, r: Ready, has: Has): ProDoc {
  const own = { ...d, scene: d.scene.filter((l) => !isReadyLayer(l)) }
  const next = recompose(own, applyLayout(applyLook(d.base, r.look), r.layout), has)
  const deco = readyLayers(next, r)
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
