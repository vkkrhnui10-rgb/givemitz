/**
 * Finished flyer designs: a background, a pair of faces, colours, places for the texts and drawings, composed together.
 * Every part is an ordinary layer of the flyer, so after a press all of it can still be moved, recoloured or removed.
 * What a design adds carries the id prefix "u-rd-": the next design replaces it, and the person's own layers stay.
 */
import { formats, normalizeLayer, validateDocument } from 'gm/studio/editor-model.mjs'
import type { ColorRef, FlyerDoc, LayerId, ProDoc, ProGradient, ProLayer, ProShape, ProText, StudioFont } from '../../../domain/studio'
import { weightOf } from '../../../domain/studioFonts'
import type { ProResources } from './proRender'
import { artData, drawArt, isArt, type ArtName } from './designArt'
import { compose, image, shape, text, type Has } from './compose'

type Style = Partial<Pick<ProText, 'align' | 'color' | 'gradient' | 'shadow' | 'rotation' | 'spacing' | 'lineHeight' | 'font' | 'weight'>>
/** Square coordinates (0..1): centre x, centre y, width, height, letter size. */
type Place = [x: number, y: number, w: number, h: number, size: number, style?: Style]
type Places = Partial<Record<LayerId, Place>>
/** `only` parts are there for a logo, for the campaign's own photograph or for the second line, and are left out without one. */
type Deco = { id?: string; at: [x: number, y: number, w: number, h: number]; p?: Partial<ProShape>; only?: 'logo' | 'photo' | 'second' }
export type Moment = 'daily' | 'open' | 'end' | 'holiday' | 'happy' | 'elegant'
export const MOMENTS: [Moment, string][] = [['daily', 'סיכום יומי'], ['open', 'פתיחה'], ['end', 'סיום ותודה'], ['holiday', 'חגים ועונות'], ['happy', 'שמח'], ['elegant', 'מכובד']]
export interface Design {
  id: string; /** the picture behind, drawn for the size */ art?: ArtName; label: string; for: Moment[]; words: RegExp
  palette: [bg: string, accent: string]; fonts: [text: string, number: string]
  places: Places; /** the message when the flyer has no number */ solo?: Place; /** a second big number: the figure inside the second line, its words stay in the line's own place */ twin?: Place; /** the corner line */ bsd?: Place; /** where a logo stands in for the campaign's name */ brand?: Place; /** the campaign's own photograph, if it has one, takes the place of our picture */ photo?: boolean; deco?: Deco[]
  /** For a number of up to three digits: a wider face, and the lines set around it. */ short: { number: string; /** the long number fills the height as it is */ tall?: boolean; at: Partial<Record<LayerId, [y: number, h: number, size: number]>> }
}

const both = (from: ColorRef, to: ColorRef, angle = 0): ProGradient => ({ from, to, angle, fromOpacity: 1, toOpacity: 1 })
const box = (x: number, y: number, w: number, h: number, p?: Partial<ProShape>, only?: Deco['only']): Deco => ({ at: [x, y, w, h], p, only })
/** A thin line around the page, nothing inside it. */
const frame = (stroke: ColorRef): Deco => ({ id: 'frame', at: [0.5, 0.5, 0.94, 0.94], p: { fill: stroke, stroke, strokeWidth: 5, gradient: { from: stroke, to: stroke, angle: 0, fromOpacity: 0, toOpacity: 0 } } })
/** A wash over a photograph so the words stand on it. */
const veil = (color: ColorRef, top: number, bottom: number, y = 0.5, h = 1): Deco => ({ at: [0.5, y, 1, h], p: { fill: color, gradient: { from: color, to: color, angle: 90, fromOpacity: top, toOpacity: bottom } } })
const ink = (color: ColorRef, s: Style = {}): Style => ({ ...s, color })
/** Set in the heavy face, the one of the numbers. */
const heavy = (color: ColorRef, s: Style = {}): Style => ({ ...s, color, font: 'number', weight: 900 })
const NAVY = '#0f3f6e', PALE = '#c7eafb', BLUE = '#152fb6', GOLD = both('#f0d777', '#ae7a3d')
/** Lifts a big white number off the colour, softly. */
const SOFT: Style = { color: '#ffffff', shadow: { color: '#1f4fa8', blur: 34, x: 0, y: 12 } }

/* The way campaign flyers here are really made: flat colour, a number that takes the page, the line that says what it is
   right under it, and one strong line at the foot. No shine, no beams, no sparkle. */
export const DESIGNS: Design[] = [
  { id: 'day', label: 'מעבר צבע', for: ['daily', 'end', 'open', 'happy'], words: /סיכום|יום|מספר|תהילים|צבע|נקי|מודרני/, art: 'day', palette: ['#3f6bd6', '#ffffff'], fonts: ['ella-bold', 'yavin-black'], short: { number: 'ella-bold', at: { headline: [0.18, 0.08, 100], value: [0.475, 0.48, 570], unit: [0.76, 0.14, 200], title: [0.085, 0.05, 46], footer: [0.915, 0.07, 70] } },
    places: { headline: [0.5, 0.062, 0.6, 0.065, 58, heavy('#ffffff')], title: [0.5, 0.122, 0.6, 0.045, 38, heavy('#ffffff')], value: [0.5, 0.325, 0.93, 0.36, 480, { ...SOFT, spacing: 6 }], unit: [0.5, 0.515, 0.88, 0.08, 66, ink('#ffffff')], second: [0.5, 0.812, 0.88, 0.07, 56, ink('#ffffff')], third: [0.5, 0.866, 0.7, 0.035, 32, ink('#ffffff')], footer: [0.5, 0.925, 0.76, 0.08, 78, heavy('#ffffff')], logo: [0.09, 0.086, 0.14, 0.145, 40] },
    twin: [0.5, 0.67, 0.7, 0.25, 320, SOFT], solo: [0.5, 0.48, 0.88, 0.6, 260, { ...heavy('#ffffff'), ...SOFT }], bsd: [0.89, 0.05, 0.14, 0.045, 34, heavy('#ffffff', { align: 'right' })],
    deco: [box(0.068, 0.07, 0.22, 0.2, { fill: '#ffffff', radius: 0.18 }, 'logo')] },
  { id: 'card', label: 'כרטיס לבן', for: ['open', 'daily', 'end'], words: /שעות|אחרון|ספירה|נגמר|לבן|פשוט|כחול/, art: 'card', palette: ['#1a4fd0', '#ffffff'], fonts: ['futurism-bold', 'nitzotz-normal'], short: { number: 'nitzotz-expanded', at: { headline: [0.195, 0.085, 96], value: [0.48, 0.47, 560], unit: [0.755, 0.14, 200], title: [0.125, 0.045, 44], footer: [0.87, 0.065, 62] } },
    places: { title: [0.5, 0.115, 0.46, 0.045, 42, ink(BLUE)], headline: [0.5, 0.19, 0.5, 0.07, 64, ink(BLUE)], value: [0.5, 0.45, 0.85, 0.42, 600, ink(BLUE)], unit: [0.5, 0.672, 0.8, 0.075, 62, ink(BLUE)], second: [0.5, 0.768, 0.8, 0.055, 44, ink(BLUE)], third: [0.5, 0.82, 0.7, 0.035, 32, ink(BLUE)], footer: [0.5, 0.876, 0.76, 0.075, 68, ink(BLUE)], logo: [0.15, 0.158, 0.15, 0.155, 40] },
    solo: [0.5, 0.52, 0.82, 0.56, 250, ink(BLUE)], bsd: [0.88, 0.032, 0.16, 0.05, 42, ink('#ffffff', { align: 'right' })] },
  { id: 'gold', label: 'כחול וזהב', for: ['elegant', 'end', 'open', 'holiday'], words: /זהב|תמונה|יוקר|מכובד|אלגנט|כהה|לילה|תודה|שותפ/, art: 'navy', photo: true, palette: [NAVY, '#f0d777'], fonts: ['nitzotz-normal', 'manhattan-850'], short: { number: 'nitzotz-extended', tall: true, at: { headline: [0.235, 0.07, 84], value: [0.505, 0.46, 560], unit: [0.78, 0.14, 210] } },
    places: { title: [0.5, 0.095, 0.29, 0.12, 44, ink(NAVY)], headline: [0.5, 0.262, 0.8, 0.085, 82, ink('#ffffff')], value: [0.5, 0.474, 0.88, 0.36, 590, { gradient: GOLD, spacing: 6 }], unit: [0.5, 0.752, 0.88, 0.085, 200, ink(PALE)], second: [0.5, 0.84, 0.84, 0.05, 50, ink('#ffffff')], third: [0.5, 0.876, 0.7, 0.035, 32, ink('#ffffff')], footer: [0.5, 0.917, 0.44, 0.045, 40, ink('#ffffff', { spacing: 2 })] },
    brand: [0.5, 0.093, 0.28, 0.165, 40], solo: [0.5, 0.54, 0.88, 0.5, 300, { gradient: GOLD }],
    deco: [{ ...veil(NAVY, 0.3, 1, 0.38, 0.76), only: 'photo' }, { ...box(0.5, 0.878, 1, 0.248, { fill: NAVY }), only: 'photo' }, frame('#d9a94a'), box(0.5, 0.09, 0.32, 0.2, { fill: PALE, radius: 0.05 }), box(0.17, 0.917, 0.17, 0.01, { shape: 'line', fill: '#d9a94a', stroke: '#d9a94a', strokeWidth: 2 }), box(0.83, 0.917, 0.17, 0.01, { shape: 'line', fill: '#d9a94a', stroke: '#d9a94a', strokeWidth: 2 })] },
  { id: 'sky', label: 'תכלת', for: ['happy', 'end', 'open', 'daily'], words: /שמיים|בהיר|הגענו|יעד|אחוז|שמח|תמונה|בוקר/, art: 'sky', photo: true, palette: ['#dff3fd', NAVY], fonts: ['leon-heavy', 'alte-mix'], short: { number: 'alte-wide', at: { headline: [0.2, 0.09, 115], value: [0.455, 0.48, 580], unit: [0.755, 0.14, 205], title: [0.1, 0.05, 46], footer: [0.9, 0.065, 62] } },
    places: { title: [0.5, 0.095, 0.7, 0.06, 54, ink(NAVY)], headline: [0.5, 0.232, 0.88, 0.13, 240, ink(NAVY)], value: [0.5, 0.46, 0.88, 0.32, 520, { gradient: GOLD, spacing: 6 }], unit: [0.5, 0.668, 0.86, 0.075, 92, ink(NAVY)], second: [0.79, 0.836, 0.205, 0.17, 31, ink('#ffffff', { rotation: -6 })], third: [0.36, 0.775, 0.52, 0.04, 36, ink(NAVY)], footer: [0.355, 0.842, 0.54, 0.075, 74, ink(NAVY)] },
    brand: [0.5, 0.1, 0.3, 0.13, 40], solo: [0.5, 0.45, 0.88, 0.56, 300, ink(NAVY)],
    deco: [{ ...veil('#ffffff', 0.78, 0.7), only: 'photo' }, frame('#ffffff'), box(0.79, 0.836, 0.264, 0.264, { shape: 'ellipse', fill: NAVY }, 'second')] },
]

const PRE = 'u-rd-'
export const isDesignLayer = (l: ProLayer) => l.id.startsWith(PRE)
export const fontOf = (fonts: StudioFont[], family: string) => fonts.find((f) => f.family === family) ?? null

const LEFT_OVER: Record<'badge' | 'logo', Place> = { badge: [0.86, 0.06, 0.2, 0.045, 30], logo: [0.12, 0.075, 0.15, 0.09, 40] }

/** A background that came with a design leaves with it; one the person chose stays. The mark is a short sum kept in the design's own layer id. */
const sum = (s: string) => { let h = s.length; for (let i = 0; i < s.length; i += 997) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h.toString(36) }
export function withoutDesign(d: ProDoc): ProDoc {
  if (!d.scene.some(isDesignLayer)) return d
  const own = !!d.base.background && d.scene.some((l) => l.id.split('-').slice(0, 4).join('-') === `${PRE}bg-${sum(d.base.background!)}`)
  const scene = d.scene.filter((l) => !isDesignLayer(l) && !(own && (l.id === 'photo' || l.id === 'o-veil')))
  return { ...d, base: own ? { ...d.base, background: null } : d.base, scene, assets: d.assets.filter((a) => scene.some((l) => l.kind === 'image' && l.source === a.id)) }
}

const ratio = (f: FlyerDoc['format']) => formats[f][1] / formats[f][0]
const mark = (background: string | null, id: string) => `${PRE}bg-${background ? sum(background) : 'none'}-${id}`
/** The flyer in a design. The person's words, size, logo and own layers stay; without a picture the design stands on its colours. */
export function applyDesign(from: ProDoc, x: Design, has: Has, fonts: StudioFont[], data: (name: ArtName, ratio: number) => string | null = artData): ProDoc {
  const d = withoutDesign(from)
  // Composed as a square, then brought to the flyer's own size.
  const number = !!has.value
  const places: Places = { ...LEFT_OVER, ...x.places, ...(d.base.logo && x.brand ? { logo: x.brand } : undefined) }
  if (!number) places.headline = x.solo ?? [0.5, 0.48, Math.min(0.84, x.places.value![2]), 0.36, 170, x.places.headline![5]]
  const mine = x.photo ? d.base.background : null
  const background = mine ?? (x.art ? data(x.art, 1) : null)
  const palette = { bg: x.palette[0], accent: x.palette[1] }
  const base: FlyerDoc = validateDocument({
    ...d.base, format: 'square', palette, background, fontId: fontOf(fonts, x.fonts[0])?.id ?? null, numberFontId: fontOf(fonts, x.fonts[1])?.id ?? null,
    layers: d.base.layers.map((l) => { const [px, y, w, h, size, s] = places[l.id]!; return normalizeLayer({ ...l, x: px, y, w, h, size, align: s?.align ?? 'center' }) }),
  }) as FlyerDoc
  const texts = compose({ ...base, theme: 'youth' }, has).scene.filter((l) => l.kind === 'text' || l.id === 'logo' || l.id === 'o-badge').flatMap((l) => (l.id === 'second' && x.twin ? [{ ...l, id: 'second-num', font: 'number' as const } as ProLayer, { ...l, id: 'second-cap' }] : [l])).map((l): ProLayer => {
    if (l.kind !== 'text') return l
    const face = fontOf(fonts, x.fonts[l.font === 'number' ? 1 : 0])
    if (l.id === 'title' && x.brand && d.base.logo) l = { ...l, visible: false }
    const p = l.id === 'second-num' ? x.twin : places[l.binding as LayerId]
    return { ...l, ...(p && { x: p[0], y: p[1], w: p[2], h: p[3] }), size: p?.[4] ?? l.size, lineHeight: l.id === 'value' ? 0.85 : l.lineHeight, weight: weightOf(face) ?? 400, color: l.id === 'value' ? '@accent' : l.id === 'badge' ? '@onAccent' : '@fg', gradient: null, ...p?.[5] }
  })
  const under: ProLayer[] = []
  if (background) {
    under.push(image('photo', { x: 0.5, y: 0.5, w: 1, h: 1, source: 'background' }))
    under.push(shape('o-veil', { x: 0.5, y: 0.5, w: 1, h: 1, fill: '@bg', opacity: 0, gradient: { from: '@bg', to: '@bg', angle: 90, fromOpacity: 0.5, toOpacity: 0.95 } }))
  }
  // Always one marked layer, so the next template knows this look came from a design.
  under.push(shape(mark(mine ? null : background, x.id), { x: 0.5, y: 0.5, w: 1, h: 1, fill: '@bg', opacity: 0, locked: true }))
  ;(x.deco ?? []).forEach((k, i) => { if ((k.only === 'logo' && !d.base.logo) || (k.only === 'photo' && !mine) || (k.only === 'second' && !(has.second && number))) return; const [sx, y, w, h] = k.at; under.push(shape(`${PRE}${x.id}-${k.id ?? i}`, { x: sx, y, w, h, ...k.p })) })
  const extras = d.scene.filter((l) => l.id.startsWith('u-') && l.id !== 'u-bggrad')
  if (x.bsd) { const [bx, y, w, h, size, st] = x.bsd; texts.push(text(`${PRE}bsd`, { x: bx, y, w, h, size, text: 'בס"ד', direction: 'rtl', weight: 400, ...st })) }
  const n = reformat({ schema: 2, base, scene: [...under, ...texts], assets: d.assets }, d.base.format, data)
  return { ...n, scene: [...n.scene, ...extras] }
}

/** What to draw behind a design that is only being looked at. */
export const designPicture = (x: Design, format: FlyerDoc['format'], width: number, own?: ProResources['imgs'][string]) => (x.photo && own) || (x.art ? drawArt(x.art, ratio(format), width) : null)

/** The design as it suits this number. A single digit is lost in a narrow face, a long number is cut small in a wide one. */
export function suited(x: Design, facts: Record<string, unknown>): Design {
  const digits = String(facts.value ?? '').match(/\d[\d.,]*/)?.[0].length ?? 0
  const long = digits > 3, more = !!facts.second || !!facts.third
  if (!digits || (long && (more || x.short.tall))) return x
  const places = { ...x.places }
  // With more lines under the number the ordinary places are the ones with room for them.
  if (!more) for (const [id, [y, h, size]] of Object.entries(x.short.at) as [LayerId, [number, number, number]][]) {
    const [, , w, , , st] = places[id]!
    // A long number is lower, so its lines come closer to it.
    const near = !long ? 0 : id === 'headline' ? 0.07 : id === 'unit' ? -0.07 : 0
    places[id] = [0.5, y + near, id === 'footer' ? 0.8 : w, h, size, id === 'value' ? { ...st, spacing: 0 } : st]
  }
  return { ...x, fonts: long ? x.fonts : [x.fonts[0], x.short.number], places }
}

export const designsFor = (prompt: string) => DESIGNS.filter((x) => x.words.test(prompt))

/**
 * Another size of the same flyer: every layer stays as the person left it. What is round stays round, a picture keeps its
 * shape, what stands inside a big circle moves with the circle, and a design's own picture is drawn anew for the size.
 */
export function reformat(d: ProDoc, format: FlyerDoc['format'], data: (name: ArtName, ratio: number) => string | null = artData): ProDoc {
  const [W, was] = formats[d.base.format], [, now] = formats[format], k = was / now
  if (k === 1) return d
  const round = (l: ProLayer) => l.kind === 'shape' && l.shape === 'ellipse' && Math.abs((l.w * W) / (l.h * was) - 1) < 0.02
  const ring = d.scene.filter((l) => round(l) && l.visible && l.w > 0.5 && l.y - l.h / 2 > -0.04 && l.y + l.h / 2 < 1.04).sort((a, b) => b.w - a.w)[0]
  const inside = (l: ProLayer) => !!ring && l.h < 0.9 && l.id !== ring.id && Math.abs(l.y - ring.y) < ring.h / 2 && Math.abs(l.x - ring.x) < ring.w / 2
  const keeps = (l: ProLayer) => round(l) || (l.kind === 'image' && l.id !== 'photo' && l.h < 0.98)
  // A status is read at arm's length and has the room: a design's small lines grow with it, and shrink back.
  const g = !d.scene.some(isDesignLayer) ? 1 : (format === 'story' ? 1.18 : 1) / (d.base.format === 'story' ? 1.18 : 1)
  const grown = (l: ProLayer): ProLayer => (g !== 1 && l.kind === 'text' && l.binding && l.id !== 'value' ? { ...l, size: Math.max(10, Math.round(l.size * g)) } : l)
  const own = d.base.background ? d.scene.find((l) => l.id.startsWith(`${PRE}bg-${sum(d.base.background!)}-`)) : undefined
  const art = own ? DESIGNS.find((x) => own.id.endsWith(`-${x.id}`))?.art : undefined
  const background = (art && isArt(art) && data(art, ratio(format))) || d.base.background
  // The number and its lines stay one block: a tall page gives its room to the edges, not to the gaps between them.
  const q = g === 1 ? 1 : g > 1 ? 0.7 : 1 / 0.7
  const block = (l: ProLayer): ProLayer => (q !== 1 && !inside(l) && l.kind === 'text' && Math.abs(l.x - 0.5) < 0.02 && l.y > 0.15 && ['headline', 'value', 'unit', 'second'].includes(l.binding ?? '') ? { ...l, y: 0.47 + (l.y - 0.47) * q } : l)
  const same = own && background !== d.base.background ? mark(background, DESIGNS.find((x) => x.art === art)!.id) : own?.id
  return { ...d, base: { ...d.base, format, background }, scene: d.scene.map((l) => { const n = block(grown(l)); return l === own ? { ...l, id: same! } : inside(l) ? { ...n, y: ring!.y + (l.y - ring!.y) * k, h: Math.max(0.005, l.h * k) } : keeps(l) ? { ...n, h: l.h * k } : n }) }
}
