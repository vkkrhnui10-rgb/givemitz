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
  places: Places; /** the message when the flyer has no number */ solo?: Place; /** a second big number: the figure inside the second line, its words stay in the line's own place */ twin?: Place; /** the corner line */ bsd?: Place; /** where a logo stands in for the campaign's name */ brand?: Place; /** the campaign's own photograph, if it has one, takes the place of our picture */ photo?: boolean; /** thickness and shine on the big numbers */ finish?: 'gold' | 'white'; deco?: Deco[]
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
const NAVY = '#0b2f63', GOLD = both('#f8d468', '#a9671a', 90), WHITE = both('#ffffff', '#d3e6ff', 90)
const dark = (s: Style = {}): Style => ({ ...s, shadow: { color: '#04102b', blur: 18, x: 0, y: 5 } })

/* The number, and the line that says what it counts, are one block as wide as the page: every line is set to fill it.
   The rest is a name at the top and one quiet line at the foot. */
export const DESIGNS: Design[] = [
  { id: 'gold', label: 'במה וזהב', for: ['elegant', 'end', 'open', 'daily', 'holiday'], words: /זהב|תמונה|יוקר|מכובד|אלגנט|כהה|לילה|תודה|שותפ|סיכום|יום/, art: 'stage', photo: true, finish: 'gold', palette: ['#07193c', '#f8d468'], fonts: ['yavin-black', 'yavin-black'],
    places: { title: [0.5, 0.088, 0.29, 0.12, 60, ink(NAVY)], headline: [0.5, 0.275, 0.8, 0.105, 108, ink('#ffffff', dark())], value: [0.5, 0.47, 0.88, 0.3, 480, { gradient: GOLD }], unit: [0.5, 0.668, 0.88, 0.128, 210, ink('#ffffff', dark())], second: [0.5, 0.795, 0.62, 0.06, 52, ink(NAVY)], third: [0.5, 0.858, 0.7, 0.035, 32, ink('#ffffff')], footer: [0.5, 0.91, 0.6, 0.05, 44, ink('#ffe3a0')] },
    brand: [0.5, 0.093, 0.28, 0.165, 40], solo: [0.5, 0.54, 0.88, 0.5, 300, ink('#ffffff', dark())],
    deco: [{ ...veil('#07193c', 0.45, 0.94), only: 'photo' }, frame('#dba545'), box(0.5, 0.088, 0.34, 0.2, { fill: '#ffffff', radius: 0.09, gradient: both('#ffffff', '#d6ebff', 90) }), box(0.5, 0.795, 0.68, 0.082, { fill: '#f0b94a', radius: 0.5, gradient: both('#ffe08a', '#dc9a34', 90) }, 'second')] },
  { id: 'dawn', label: 'אור', for: ['happy', 'end', 'open', 'daily'], words: /שמיים|בהיר|הגענו|יעד|אחוז|שמח|תמונה|בוקר|אור|לבן/, art: 'dawn', photo: true, finish: 'gold', palette: ['#e6f5fe', NAVY], fonts: ['nitzotz-normal', 'nitzotz-normal'],
    places: { title: [0.5, 0.095, 0.7, 0.06, 54, ink(NAVY)], headline: [0.5, 0.24, 0.88, 0.17, 230, ink(NAVY)], value: [0.5, 0.455, 0.88, 0.27, 460, { gradient: GOLD }], unit: [0.5, 0.645, 0.88, 0.12, 210, ink(NAVY)], second: [0.5, 0.785, 0.7, 0.06, 48, ink('#ffffff')], third: [0.5, 0.85, 0.7, 0.035, 32, ink(NAVY)], footer: [0.5, 0.905, 0.6, 0.05, 44, ink(NAVY)] },
    brand: [0.5, 0.1, 0.3, 0.13, 40], solo: [0.5, 0.52, 0.88, 0.58, 300, ink(NAVY)],
    deco: [{ ...veil('#ffffff', 0.8, 0.86), only: 'photo' }, frame('#ffffff'), box(0.5, 0.785, 0.78, 0.09, { fill: NAVY, radius: 0.5, gradient: both('#164a94', NAVY, 90) }, 'second')] },
  { id: 'day', label: 'מעבר צבע', for: ['daily', 'end', 'open', 'happy'], words: /סיכום|יום|מספר|תהילים|צבע|נקי|מודרני|שעות|אחרון|ספירה/, art: 'day', finish: 'white', palette: ['#3f55d8', '#ffffff'], fonts: ['uriah-regular', 'yavin-black'],
    places: { title: [0.5, 0.062, 0.56, 0.05, 40, heavy('#ffffff')], headline: [0.5, 0.135, 0.56, 0.075, 70, heavy('#ffffff')], value: [0.5, 0.34, 0.9, 0.31, 500, { gradient: WHITE }], unit: [0.5, 0.54, 0.9, 0.125, 210, heavy('#ffffff')], second: [0.31, 0.728, 0.46, 0.16, 84, heavy('#ffffff', { align: 'right', lineHeight: 1 })], third: [0.5, 0.835, 0.8, 0.035, 32, heavy('#ffffff')], footer: [0.5, 0.915, 0.86, 0.1, 92, ink('#ffffff')], logo: [0.09, 0.086, 0.14, 0.145, 40] },
    twin: [0.755, 0.722, 0.38, 0.2, 300, { gradient: WHITE }], solo: [0.5, 0.5, 0.88, 0.56, 300, heavy('#ffffff')], bsd: [0.89, 0.05, 0.14, 0.045, 32, heavy('#ffffff', { align: 'right' })],
    deco: [box(0.068, 0.07, 0.22, 0.2, { fill: '#ffffff', radius: 0.18 }, 'logo'), box(0.5, 0.628, 0.9, 0.006, { shape: 'line', fill: '#ffffff', stroke: '#ffffff', strokeWidth: 3, opacity: 0.45 }, 'second')] },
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
  if (x.finish) under.push(shape(`${PRE}fx-${x.finish}`, { x: 0.5, y: 0.5, w: 1, h: 1, fill: '@bg', opacity: 0, locked: true }))
  if (x.bsd) { const [bx, y, w, h, size, st] = x.bsd; texts.push(text(`${PRE}bsd`, { x: bx, y, w, h, size, text: 'בס"ד', direction: 'rtl', weight: 400, ...st })) }
  const n = reformat({ schema: 2, base, scene: [...under, ...texts], assets: d.assets }, d.base.format, data)
  return { ...n, scene: [...n.scene, ...extras] }
}

/** What to draw behind a design that is only being looked at. */
export const designPicture = (x: Design, format: FlyerDoc['format'], width: number, own?: ProResources['imgs'][string]) => (x.photo && own) || (x.art ? drawArt(x.art, ratio(format), width) : null)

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
  const grown = (l: ProLayer): ProLayer => (g !== 1 && l.kind === 'text' && l.binding && !['value', 'headline'].includes(l.id) ? { ...l, size: Math.max(10, Math.round(l.size * g)) } : l)
  const own = d.base.background ? d.scene.find((l) => l.id.startsWith(`${PRE}bg-${sum(d.base.background!)}-`)) : undefined
  const art = own ? DESIGNS.find((x) => own.id.endsWith(`-${x.id}`))?.art : undefined
  const background = (art && isArt(art) && data(art, ratio(format))) || d.base.background
  const same = own && background !== d.base.background ? mark(background, DESIGNS.find((x) => x.art === art)!.id) : own?.id
  return { ...d, base: { ...d.base, format, background }, scene: d.scene.map(grown).map((l) => (l === own ? { ...l, id: same! } : inside(l) ? { ...l, y: ring!.y + (l.y - ring!.y) * k, h: Math.max(0.005, l.h * k) } : keeps(l) ? { ...l, h: l.h * k } : l)) }
}
