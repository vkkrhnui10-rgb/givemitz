/**
 * Finished flyer designs: a background, a pair of faces, colours, places for the texts and drawings, composed together.
 * Every part is an ordinary layer of the flyer, so after a press all of it can still be moved, recoloured or removed.
 * What a design adds carries the id prefix "u-rd-": the next design replaces it, and the person's own layers stay.
 */
import { formats, normalizeLayer, validateDocument } from 'gm/studio/editor-model.mjs'
import type { ColorRef, FlyerDoc, LayerId, ProDoc, ProLayer, ProShape, ProText, StudioFont } from '../../../domain/studio'
import { weightOf } from '../../../domain/studioFonts'
import { artData, drawArt, isArt, type ArtName } from './designArt'
import { compose, image, shape, type Has } from './compose'

type Style = Partial<Pick<ProText, 'align' | 'color' | 'gradient' | 'shadow' | 'rotation' | 'spacing' | 'lineHeight' | 'font' | 'weight'>>
/** Square coordinates (0..1): centre x, centre y, width, height, letter size. */
type Place = [x: number, y: number, w: number, h: number, size: number, style?: Style]
type Places = Partial<Record<LayerId, Place>>
type Deco = { k: 'shape'; at: [x: number, y: number, w: number, h: number]; p?: Partial<ProShape> }
export type Moment = 'daily' | 'open' | 'end' | 'holiday' | 'happy' | 'elegant'
export const MOMENTS: [Moment, string][] = [['daily', 'סיכום יומי'], ['open', 'פתיחה'], ['end', 'סיום ותודה'], ['holiday', 'חגים ועונות'], ['happy', 'שמח'], ['elegant', 'מכובד']]
export interface Design {
  id: string; /** the picture behind, drawn for the size */ art?: ArtName; label: string; for: Moment[]; words: RegExp
  palette: [bg: string, accent: string]; fonts: [text: string, number: string]
  places: Places; /** the message when the flyer has no number */ solo?: Place; deco?: Deco[]
}

const box = (x: number, y: number, w: number, h: number, p?: Partial<ProShape>): Deco => ({ k: 'shape', at: [x, y, w, h], p })
const right: Style = { align: 'right' }
const to = (color: ColorRef, s: Style = {}): Style => ({ ...s, color })

/* Sixteen pictures and one page of type. Each has its own reading order and its own place for the number; the picture says
   something about doing good together, it is not a pattern behind centred lines. */
export const DESIGNS: Design[] = [
  { id: 'city', label: 'השכונה', for: ['daily', 'open'], words: /שכונ|עיר|קהיל|רחוב|לילה|בית/, art: 'city', palette: ['#110e33', '#ffd45c'], fonts: ['yavin-bold', 'yavin-black'],
    places: { headline: [0.513, 0.105, 0.84, 0.09, 84, right], value: [0.513, 0.305, 0.84, 0.29, 400, right], unit: [0.513, 0.49, 0.84, 0.07, 64, right], second: [0.513, 0.558, 0.84, 0.045, 38, right], third: [0.513, 0.605, 0.84, 0.04, 34, right], title: [0.7, 0.963, 0.48, 0.045, 36, to('#ffd45c', right)], footer: [0.33, 0.963, 0.3, 0.04, 28, { align: 'center' }] },
    solo: [0.513, 0.33, 0.84, 0.5, 200, right] },
  { id: 'ripple', label: 'אדוות', for: ['daily', 'open'], words: /אדוו|מים|טיפה|כחול|השפע|גל/, art: 'ripple', palette: ['#1238c4', '#ffffff'], fonts: ['ella-bold', 'manhattan-850'],
    places: { headline: [0.513, 0.115, 0.84, 0.1, 88, right], value: [0.513, 0.35, 0.84, 0.35, 480, right], unit: [0.513, 0.575, 0.84, 0.07, 60, right], second: [0.72, 0.7, 0.43, 0.09, 40, right], third: [0.72, 0.785, 0.43, 0.06, 34, right], title: [0.72, 0.9, 0.43, 0.045, 36, right], footer: [0.72, 0.945, 0.43, 0.04, 30, right] },
    solo: [0.513, 0.34, 0.84, 0.5, 180, right] },
  { id: 'receipt', label: 'קבלה', for: ['daily', 'happy'], words: /קבלה|סיכום|רשימה|חשבון|מצחיק/, art: 'receipt', palette: ['#00a88f', '#00836f'], fonts: ['leon-bold', 'futurism-black'],
    places: { title: [0.5, 0.118, 0.62, 0.05, 40, to('#00836f')], headline: [0.5, 0.222, 0.62, 0.13, 92, to('#1c2b33')], second: [0.5, 0.368, 0.62, 0.05, 38, to('#1c2b33', right)], third: [0.5, 0.425, 0.62, 0.045, 34, to('#1c2b33', right)], value: [0.5, 0.61, 0.64, 0.23, 280], unit: [0.5, 0.755, 0.62, 0.065, 52, to('#1c2b33')], footer: [0.5, 0.898, 0.6, 0.04, 32, to('#1c2b33')] },
    solo: [0.5, 0.63, 0.62, 0.27, 120, to('#00836f')] },
  { id: 'jar', label: 'צנצנת', for: ['daily', 'happy'], words: /צנצנ|גולות|אוסף|מצטבר|ילד|כיתה/, art: 'jar', palette: ['#c4f1df', '#0a4a3a'], fonts: ['futurism-bold', 'futurism-black'],
    places: { headline: [0.513, 0.12, 0.84, 0.11, 104, to('#0a4a3a', right)], value: [0.705, 0.41, 0.46, 0.19, 250, to('#e0263c', right)], unit: [0.705, 0.565, 0.46, 0.12, 60, to('#0a4a3a', right)], second: [0.705, 0.695, 0.46, 0.09, 40, to('#0a4a3a', right)], third: [0.705, 0.785, 0.46, 0.06, 34, to('#0a4a3a', right)], title: [0.705, 0.86, 0.46, 0.045, 36, to('#0a4a3a', right)], footer: [0.705, 0.95, 0.46, 0.045, 32, to('#0a4a3a', right)] },
    solo: [0.705, 0.54, 0.46, 0.48, 110, to('#0a4a3a', right)] },
  { id: 'type', label: 'אותיות גדולות', for: ['elegant', 'daily'], words: /טיפוגרפ|אותיות|מודרני|נקי|פשוט|מינימל/, palette: ['#dcd4ff', '#2412c9'], fonts: ['manhattan-850', 'manhattan-850'],
    places: { value: [0.24, 0.47, 0.86, 0.36, 600, { rotation: -90, align: 'left' }], headline: [0.715, 0.265, 0.46, 0.4, 170, { ...right, lineHeight: 0.95 }], unit: [0.715, 0.585, 0.46, 0.13, 72, to('#2412c9', right)], second: [0.715, 0.72, 0.46, 0.1, 46, right], third: [0.715, 0.8, 0.46, 0.05, 38, right], title: [0.715, 0.885, 0.46, 0.05, 44, to('#2412c9', right)], footer: [0.715, 0.94, 0.46, 0.045, 36, right] },
    solo: [0.5, 0.43, 0.86, 0.72, 330, to('#2412c9', { ...right, lineHeight: 0.95 })] },
  { id: 'tiles', label: 'אריחים', for: ['open', 'daily', 'happy'], words: /אריח|פסיפס|צבעוני|גאומטר|שמח/, art: 'tiles', palette: ['#ffffff', '#10309c'], fonts: ['leon-bold', 'futurism-black'],
    places: { headline: [0.513, 0.585, 0.84, 0.1, 88, right], value: [0.62, 0.745, 0.63, 0.19, 250, to('#ff4f38', right)], unit: [0.62, 0.873, 0.63, 0.055, 46, right], second: [0.185, 0.735, 0.24, 0.16, 38, right], third: [0.185, 0.84, 0.24, 0.05, 30, right], title: [0.7, 0.945, 0.47, 0.045, 34, right], footer: [0.3, 0.945, 0.3, 0.04, 28, { align: 'center' }] },
    solo: [0.513, 0.735, 0.84, 0.34, 170, right] },
  { id: 'rays', label: 'זריחה', for: ['open', 'happy'], words: /זריח|שמש|פתיח|מתחיל|יוצאים|קיץ|אנרג/, art: 'rays', palette: ['#ff4a2b', '#7a0f0f'], fonts: ['yavin-black', 'manhattan-850'],
    places: { title: [0.5, 0.075, 0.6, 0.045, 38, to('#ffffff')], headline: [0.5, 0.225, 0.9, 0.22, 140, to('#ffffff', { lineHeight: 0.95 })], value: [0.5, 0.645, 0.7, 0.26, 320], unit: [0.5, 0.825, 0.7, 0.06, 54, to('#7a0f0f')], second: [0.5, 0.885, 0.74, 0.045, 38, to('#7a0f0f')], third: [0.5, 0.925, 0.7, 0.035, 30, to('#7a0f0f')], footer: [0.5, 0.965, 0.6, 0.035, 30, to('#7a0f0f')] },
    solo: [0.5, 0.71, 0.74, 0.36, 170, to('#7a0f0f')] },
  { id: 'paper', label: 'חיתוכי נייר', for: ['happy', 'end'], words: /נייר|שכבות|ורוד|סגול|עדין|חלום/, art: 'paper', palette: ['#2b1a78', '#c2259a'], fonts: ['futurism-bold', 'futurism-black'],
    places: { title: [0.5, 0.235, 0.46, 0.04, 34, to('#4727b8')], headline: [0.5, 0.33, 0.58, 0.13, 92, to('#2b1a78')], value: [0.5, 0.505, 0.62, 0.19, 230], unit: [0.5, 0.64, 0.58, 0.065, 50, to('#2b1a78')], second: [0.5, 0.705, 0.54, 0.045, 34, to('#2b1a78')], third: [0.5, 0.748, 0.5, 0.035, 30, to('#2b1a78')], footer: [0.5, 0.788, 0.42, 0.035, 28, to('#4727b8')] },
    solo: [0.5, 0.52, 0.6, 0.42, 130, to('#c2259a')] },
  { id: 'stamp', label: 'בול', for: ['elegant', 'end', 'daily'], words: /בול|דואר|נוף|טבע|הרים|מזכר/, art: 'stamp', palette: ['#263a8f', '#8f1d10'], fonts: ['yavin-bold', 'yavin-black'],
    places: { value: [0.55, 0.255, 0.58, 0.2, 260, right], unit: [0.55, 0.385, 0.58, 0.055, 46, to('#3b1a08', right)], second: [0.55, 0.435, 0.58, 0.04, 34, to('#3b1a08', right)], third: [0.55, 0.475, 0.58, 0.035, 30, to('#3b1a08', right)], headline: [0.5, 0.726, 0.66, 0.07, 66, to('#ffffff')], title: [0.5, 0.815, 0.7, 0.045, 38, to('#263a8f')], footer: [0.5, 0.932, 0.6, 0.05, 38, to('#ffffff')] },
    solo: [0.52, 0.3, 0.64, 0.3, 130, to('#8f1d10', right)] },
  { id: 'arch', label: 'שער זהב', for: ['elegant', 'end'], words: /זהב|יוקר|מכובד|אלגנט|שער|ירושל|גאלה|תור/, art: 'arch', palette: ['#0a2f2b', '#f0cf7c'], fonts: ['phantas-regular', 'phantas-bold'],
    places: { title: [0.5, 0.27, 0.42, 0.045, 36, to('#f0cf7c')], headline: [0.5, 0.37, 0.62, 0.13, 100], value: [0.5, 0.56, 0.66, 0.22, 310, { gradient: { from: '#fff0bd', to: '#cf9c3c', angle: 90, fromOpacity: 1, toOpacity: 1 } }], unit: [0.5, 0.715, 0.64, 0.07, 58], second: [0.5, 0.785, 0.64, 0.045, 38], third: [0.5, 0.835, 0.6, 0.04, 34], footer: [0.5, 0.915, 0.56, 0.045, 38, to('#f0cf7c')] },
    solo: [0.5, 0.57, 0.62, 0.42, 150] },
  { id: 'letter', label: 'מכתב תודה', for: ['end', 'elegant'], words: /תודה|הוקרה|מודים|מכתב|לב|אהבה/, art: 'letter', palette: ['#ffffff', '#d12a4d'], fonts: ['sn-free-hand', 'yavin-black'],
    places: { title: [0.5, 0.125, 0.6, 0.045, 40, to('#a81b3c')], headline: [0.5, 0.235, 0.64, 0.15, 124], value: [0.5, 0.42, 0.62, 0.18, 230], unit: [0.5, 0.547, 0.62, 0.065, 58], second: [0.5, 0.615, 0.6, 0.05, 42], third: [0.5, 0.662, 0.5, 0.04, 36], footer: [0.5, 0.93, 0.6, 0.06, 50, to('#ffffff')] },
    solo: [0.5, 0.39, 0.64, 0.42, 170] },
  { id: 'clock', label: 'רגע אחרון', for: ['open', 'end'], words: /אחרון|נגמר|מהר|דקה|ספירה|שעון|זמן/, art: 'clock', palette: ['#ffd90f', '#17171c'], fonts: ['manhattan-850', 'manhattan-850'],
    places: { headline: [0.513, 0.17, 0.84, 0.23, 230, { ...right, lineHeight: 0.9 }], value: [0.79, 0.53, 0.29, 0.2, 250, right], unit: [0.79, 0.675, 0.29, 0.1, 54, right], second: [0.79, 0.785, 0.29, 0.11, 40, right], third: [0.79, 0.87, 0.29, 0.05, 32, right], title: [0.79, 0.913, 0.29, 0.04, 34, right], footer: [0.79, 0.955, 0.29, 0.04, 30, right] },
    solo: [0.513, 0.2, 0.84, 0.32, 300, { ...right, lineHeight: 0.9 }] },
  { id: 'track', label: 'מספר חזה', for: ['open', 'daily', 'happy'], words: /ספורט|מרוץ|ריצה|תחרות|אליפות|מסלול|כדורגל/, art: 'track', palette: ['#1f8a5b', '#14265e'], fonts: ['manhattan-850', 'manhattan-850'],
    places: { headline: [0.513, 0.128, 0.84, 0.16, 160, to('#ffffff', right)], title: [0.4885, 0.3725, 0.6, 0.06, 50, to('#ffffff', { rotation: -4 })], value: [0.502, 0.55, 0.74, 0.225, 330, { rotation: -4 }], unit: [0.5125, 0.7, 0.68, 0.06, 56, to('#d9482f', { rotation: -4 })], second: [0.513, 0.85, 0.84, 0.06, 52, to('#ffffff', right)], third: [0.513, 0.905, 0.84, 0.045, 40, to('#ffffff', right)], footer: [0.66, 0.953, 0.54, 0.04, 36, to('#ffffff', right)] },
    solo: [0.504, 0.565, 0.72, 0.28, 200, to('#14265e', { rotation: -4 })] },
  { id: 'confetti', label: 'הגענו!', for: ['happy', 'end'], words: /מסיב|חגיג|הגענו|יעד|קונפטי|ניצח|הצלח/, art: 'confetti', palette: ['#3f1fd1', '#ffce2e'], fonts: ['yavin-black', 'yavin-black'],
    places: { headline: [0.5, 0.24, 0.84, 0.18, 136, { lineHeight: 0.95 }], value: [0.5, 0.475, 0.84, 0.25, 350, { rotation: -4 }], unit: [0.5, 0.66, 0.76, 0.07, 62], second: [0.5, 0.735, 0.66, 0.045, 40], third: [0.5, 0.785, 0.6, 0.04, 34], title: [0.5, 0.88, 0.5, 0.045, 40, to('#ffce2e')], footer: [0.5, 0.935, 0.42, 0.045, 34] },
    solo: [0.5, 0.46, 0.84, 0.52, 220, { rotation: -4 }] },
  { id: 'candles', label: 'חנוכה', for: ['holiday', 'daily'], words: /חנוכה|נר|אורים|סופגני|סביבון/, art: 'candles', palette: ['#150f38', '#ffcf5c'], fonts: ['phantas-bold', 'phantas-bold'],
    places: { headline: [0.5, 0.11, 0.86, 0.12, 112], value: [0.5, 0.32, 0.86, 0.26, 380], unit: [0.5, 0.495, 0.84, 0.07, 66], second: [0.5, 0.56, 0.78, 0.045, 42], third: [0.5, 0.602, 0.7, 0.035, 34], title: [0.7, 0.963, 0.48, 0.045, 38, to('#ffcf5c', right)], footer: [0.33, 0.963, 0.3, 0.04, 30] },
    solo: [0.5, 0.33, 0.86, 0.48, 210, to('#ffcf5c')] },
  { id: 'pomegranate', label: 'תשרי', for: ['holiday', 'open'], words: /תשרי|שנה טובה|ראש השנה|רימון|דבש|כיפור|סוכות/, art: 'pomegranate', palette: ['#ffc9b8', '#a30d30'], fonts: ['alte-normal', 'alte-wide'],
    places: { headline: [0.593, 0.12, 0.68, 0.13, 100, to('#4d0719', right)], value: [0.513, 0.31, 0.84, 0.2, 250, right], unit: [0.62, 0.45, 0.62, 0.065, 58, to('#4d0719', right)], second: [0.78, 0.61, 0.3, 0.12, 40, to('#4d0719', right)], third: [0.8, 0.705, 0.26, 0.06, 34, to('#4d0719', right)], title: [0.81, 0.875, 0.24, 0.07, 36, to('#a30d30', right)], footer: [0.81, 0.945, 0.24, 0.05, 32, to('#4d0719', right)] },
    solo: [0.55, 0.27, 0.76, 0.4, 170, to('#a30d30', right)] },
  { id: 'umbrellas', label: 'חורף', for: ['holiday', 'daily'], words: /חורף|גשם|קר|מטרי|טבת|שבט/, art: 'umbrellas', palette: ['#14506b', '#ffd25e'], fonts: ['ella-bold', 'futurism-black'],
    places: { title: [0.513, 0.075, 0.84, 0.045, 38, to('#ffd25e', right)], headline: [0.513, 0.165, 0.84, 0.11, 104, right], value: [0.513, 0.36, 0.84, 0.25, 350, right], unit: [0.513, 0.53, 0.84, 0.07, 62, right], second: [0.513, 0.6, 0.84, 0.045, 40, right], third: [0.513, 0.645, 0.84, 0.04, 34, right], footer: [0.5, 0.962, 0.4, 0.045, 34, to('#14506b')] },
    solo: [0.513, 0.36, 0.84, 0.46, 190, right], deco: [box(0.5, 0.962, 0.46, 0.058, { fill: '#ffffff', radius: 0.5 })] },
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
  const places: Places = { ...LEFT_OVER, ...x.places }
  if (!number) places.headline = x.solo ?? [0.5, 0.48, Math.min(0.84, x.places.value![2]), 0.36, 170, x.places.headline![5]]
  const background = x.art ? data(x.art, 1) : null
  const palette = { bg: x.palette[0], accent: x.palette[1] }
  const base: FlyerDoc = validateDocument({
    ...d.base, format: 'square', palette, background, fontId: fontOf(fonts, x.fonts[0])?.id ?? null, numberFontId: fontOf(fonts, x.fonts[1])?.id ?? null,
    layers: d.base.layers.map((l) => { const [px, y, w, h, size, s] = places[l.id]!; return normalizeLayer({ ...l, x: px, y, w, h, size, align: s?.align ?? 'center' }) }),
  }) as FlyerDoc
  const texts = compose({ ...base, theme: 'youth' }, has).scene.filter((l) => l.kind === 'text' || l.id === 'logo' || l.id === 'o-badge').map((l): ProLayer => {
    if (l.kind !== 'text') return l
    const face = fontOf(fonts, x.fonts[l.font === 'number' ? 1 : 0])
    const p = places[l.binding as LayerId]
    return { ...l, ...(p && { x: p[0], y: p[1], w: p[2], h: p[3] }), size: p?.[4] ?? l.size, lineHeight: l.id === 'value' ? 0.85 : l.lineHeight, weight: weightOf(face) ?? 400, color: l.id === 'value' ? '@accent' : l.id === 'badge' ? '@onAccent' : '@fg', gradient: null, ...p?.[5] }
  })
  const under: ProLayer[] = []
  if (background) {
    under.push(image('photo', { x: 0.5, y: 0.5, w: 1, h: 1, source: 'background' }))
    under.push(shape('o-veil', { x: 0.5, y: 0.5, w: 1, h: 1, fill: '@bg', opacity: 0, gradient: { from: '@bg', to: '@bg', angle: 90, fromOpacity: 0.5, toOpacity: 0.95 } }))
  }
  // Always one marked layer, so the next template knows this look came from a design.
  under.push(shape(mark(background, x.id), { x: 0.5, y: 0.5, w: 1, h: 1, fill: '@bg', opacity: 0, locked: true }))
  ;(x.deco ?? []).forEach((k, i) => { const [sx, y, w, h] = k.at; under.push(shape(`${PRE}${x.id}-${i}`, { x: sx, y, w, h, ...k.p })) })
  const extras = d.scene.filter((l) => l.id.startsWith('u-') && l.id !== 'u-bggrad')
  const n = reformat({ schema: 2, base, scene: [...under, ...texts], assets: d.assets }, d.base.format, data)
  return { ...n, scene: [...n.scene, ...extras] }
}

/** What to draw behind a design that is only being looked at. */
export const designPicture = (x: Design, format: FlyerDoc['format'], width: number) => (x.art ? drawArt(x.art, ratio(format), width) : null)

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
