/**
 * Finished flyer designs: a background, a pair of faces, colours, places for the texts and drawings, composed together.
 * Every part is an ordinary layer of the flyer, so after a press all of it can still be moved, recoloured or removed.
 * What a design adds carries the id prefix "u-rd-": the next design replaces it, and the person's own layers stay.
 */
import { formats, normalizeLayer, validateDocument } from 'gm/studio/editor-model.mjs'
import type { ColorRef, FlyerDoc, LayerId, ProDoc, ProGradient, ProLayer, ProShape, ProText, StudioFont, TemplateMoment } from '../../../domain/studio'
import { weightOf } from '../../../domain/studioFonts'
import art from '../../../domain/studioArt.json'
import { compose, image, shape, type Has } from './compose'
import { MARK, tight, type ProResources } from './proRender'

type Style = Partial<Pick<ProText, 'align' | 'color' | 'gradient' | 'shadow' | 'rotation' | 'spacing' | 'lineHeight' | 'font' | 'weight' | 'opacity' | 'visible'>>
/** Square coordinates (0..1): centre x, centre y, width, height, letter size. */
type Place = [x: number, y: number, w: number, h: number, size: number, style?: Style]
type Places = Partial<Record<LayerId, Place>>
type Deco =
  | { k: 'shape'; at: [x: number, y: number, w: number, h: number]; p?: Partial<ProShape>; /** only when there is a second metric */ two?: boolean; /** only when there is a number */ num?: boolean }
  | { k: 'art'; id: string; at: [x: number, y: number, w: number]; rot?: number; over?: boolean; opacity?: number; /** only while the flyer has no photo of its own */ bare?: boolean; two?: boolean; num?: boolean }
export type Moment = TemplateMoment
export const MOMENTS: [Moment, string][] = [['daily', 'סיכום יומי'], ['open', 'פתיחה'], ['end', 'סיום ותודה'], ['holiday', 'חגים ועונות'], ['happy', 'שמח'], ['elegant', 'מכובד']]
export interface Design {
  id: string; label: string; for: Moment[]; words: RegExp
  bg?: string; /** the person's own photo stays behind the drawings */ photo?: boolean; palette: [bg: string, accent: string]; fonts: [text: string, number: string]
  /** the second metric as a big number with its words under it */ split?: [number: Place, words: Place]; /** colour of the בס״ד in the corner */ bsd?: [color: string, x: number, y: number]
  places: Places; /** the message when the flyer has no number */ solo?: Place; deco?: Deco[]
}

const both = (from: ColorRef, to: ColorRef, angle = 90): ProGradient => ({ from, to, angle, fromOpacity: 1, toOpacity: 1 })
const GOLD = both('#f6e2a0', '#c8922f')
const box = (x: number, y: number, w: number, h: number, p?: Partial<ProShape>): Deco => ({ k: 'shape', at: [x, y, w, h], p })
const disc = (x: number, y: number, w: number, p?: Partial<ProShape>): Deco => ({ k: 'shape', at: [x, y, w, w], p: { shape: 'ellipse', ...p } })
const line = (x: number, y: number, w: number, fill: ColorRef, strokeWidth = 3): Deco => ({ k: 'shape', at: [x, y, w, 0.006], p: { shape: 'line', fill, stroke: fill, strokeWidth } })
const pic = (id: string, x: number, y: number, w: number, rot = 0): Deco => ({ k: 'art', id, at: [x, y, w], rot })
const right: Style = { align: 'right' }

/**
 * The event look: a picture behind, a gold frame, a tab for the name, a huge gold number and a closing pill.
 * One spacing grid for all of them, so every line stands in its own band with air around it.
 */
const ink = (color: string, weight: 400 | 700 | 900 = 900): Style => ({ color, weight })
const LIFT = { color: '#000000', blur: 24, x: 0, y: 8 }
const POSTER = (soft: string, ink: string): Places => ({
  title: [0.5, 0.052, 0.5, 0.055, 40, { color: ink, weight: 900 }],
  headline: [0.5, 0.235, 0.84, 0.16, 140, { color: '#ffffff', weight: 900, shadow: LIFT }],
  value: [0.5, 0.485, 0.86, 0.29, 400, { gradient: GOLD, weight: 900, shadow: LIFT }],
  unit: [0.5, 0.695, 0.84, 0.08, 74, { color: '#ffffff', weight: 900, shadow: LIFT }],
  second: [0.5, 0.772, 0.62, 0.045, 38, { color: soft, weight: 700 }],
  third: [0.5, 0.82, 0.62, 0.04, 34, { color: soft, weight: 700 }],
  footer: [0.5, 0.895, 0.66, 0.05, 40, { color: ink, weight: 900 }],
})
const dressing = (light: string): Deco[] => [
  box(0.5, 0.5, 0.95, 0.95, { fill: '@bg', stroke: light, strokeWidth: 3, gradient: { from: '@bg', to: '@bg', angle: 0, fromOpacity: 0, toOpacity: 0 } }),
  box(0.5, 0.05, 0.56, 0.1, { fill: light, radius: 0.02 }),
  box(0.5, 0.895, 0.74, 0.08, { fill: light, radius: 0.5 }),
]
const poster = (bg: string, base: string, light: string): Pick<Design, 'bg' | 'palette' | 'fonts' | 'places' | 'deco'> =>
  ({ bg, palette: [base, light], fonts: ['polin-black', 'polin-black'], places: POSTER('#f4e4bd', base), deco: dressing(light) })

/** A veil over the photo: the flyer's colour, from one strength at its top edge to another at its bottom edge. */
const veil = (y: number, h: number, from: number, to: number): Deco => box(0.5, y, 1, h, { fill: '@bg', gradient: { from: '@bg', to: '@bg', angle: 90, fromOpacity: from, toOpacity: to } })
const frame = (color: string, strokeWidth = 3): Deco => box(0.5, 0.5, 0.95, 0.95, { fill: '@bg', stroke: color, strokeWidth, gradient: { from: '@bg', to: '@bg', angle: 0, fromOpacity: 0, toOpacity: 0 } })
/** The city picture the approved flyers came with; the person's own photo takes its place. */
const town = (x: number, y: number, w: number): Deco => ({ k: 'art', id: 'ph-city', at: [x, y, w], bare: true })
const soften = (x: number, y: number, w: number): Deco => ({ k: 'art', id: 'ph-city-soft', at: [x, y, w], bare: true })
const ring = (x: number, y: number, w: number): Deco => disc(x, y, w, { fill: '#ffffff', stroke: '#ffffff', strokeWidth: 50, opacity: 0.09, gradient: { from: '#ffffff', to: '#ffffff', angle: 0, fromOpacity: 0, toOpacity: 0 } })
const two = (d: Deco): Deco => ({ ...d, two: true, num: true })
const num = (d: Deco): Deco => ({ ...d, num: true })
const RICH = both('#e9cd73', '#8f6b2e', 25)
const GILT = both('#f6e29a', '#a87a36', 25)

const DEEP = { color: '#0a2a4b', blur: 30, x: 0, y: 17 }
const rule = (x: number, y: number, w: number, stroke: string): Deco => box(x, y, w, 0.005, { shape: 'line', fill: stroke, stroke, strokeWidth: 2 })
const EDGE = { color: '#ffffff', blur: 0, x: 0, y: 7 }
const fade = (color: string, top: number, bottom: number, from: number, to: number): Deco => box(0.5, (top + bottom) / 2, 1, bottom - top, { fill: color, gradient: { from: color, to: color, angle: 90, fromOpacity: from, toOpacity: to } })
/** A soft shadow under a card: a few faint, growing copies. */
const soft = (x: number, y: number, w: number, h: number, rotation: number): Deco[] => [0.05, 0.036, 0.024, 0.012, 0].map((g) => box(x, y + 0.02, w + g - 0.02, h + g - 0.02, { fill: '#0a146e', opacity: 0.075, radius: 0.12, rotation }))

/** The flyers הלל approved on 31.12, carried into the editor. */
const APPROVED: Design[] = [
  { id: 'city', label: 'העיר שלנו', for: ['daily', 'end'], words: /עיר|שכונה|יישוב|תותחים|רשות/, photo: true, palette: ['#cdeafb', '#10406e'], fonts: ['polin-black', 'polin-black'], bsd: ['#10406e', 0.925, 0.052],
    places: { title: [0.5, 0.053, 0.52, 0.055, 40, ink('#ffffff')], headline: [0.5, 0.247, 0.92, 0.23, 169, { ...ink('#10406e'), spacing: tight(4) }], value: [0.728, 0.474, 0.47, 0.34, 263, { gradient: RICH, weight: 900, spacing: tight(7), shadow: EDGE }], unit: [0.73, 0.629, 0.3, 0.055, 40, ink('#ffffff')], second: [0.27, 0.47, 0.4, 0.2, 263, ink('#10406e')], third: [0.5, 0.71, 0.8, 0.045, 36, ink('#10406e')], footer: [0.5, 0.929, 0.88, 0.06, 42, ink('#ffffff')] },
    split: [[0.27, 0.474, 0.4, 0.34, 263, { gradient: RICH, weight: 900, spacing: tight(7), shadow: EDGE }], [0.27, 0.629, 0.3, 0.055, 40, ink('#ffffff')]],
    deco: [town(0.5, 0.72, 1), box(0.5, 0.2625, 1, 0.525, { fill: '#ffffff' }), fade('#ffffff', 0.525, 0.753, 1, 0), fade('#d9f0fd', 0.25, 0.525, 1, 0.1), box(0.5, 0.15, 1, 0.3, { gradient: both('#8fcdf0', '#d9f0fd') }), frame('#ffffff', 4), box(0.5, 0.049, 0.545, 0.098, { fill: '@accent', radius: 0.2 }), box(0.5, 0.025, 0.545, 0.05, { fill: '@accent' }), num(box(0.73, 0.629, 0.27, 0.06, { fill: '@accent', radius: 0.5 })), two(box(0.27, 0.629, 0.28, 0.06, { fill: '@accent', radius: 0.5 })), box(0.5, 0.929, 0.95, 0.092, { fill: '@accent' })] },
  { id: 'peak', label: 'מספר על העיר', for: ['daily', 'end'], words: /תהילים|פרקים|ביום אחד|שיא/, photo: true, palette: ['#0f3a66', '#cfa94f'], fonts: ['polin-black', 'polin-black'], bsd: ['#ffffff', 0.925, 0.052],
    places: { title: [0.5, 0.055, 0.34, 0.055, 40, ink('#123f6d')], headline: [0.5, 0.194, 0.86, 0.105, 81, ink('#cfeafd')], value: [0.5, 0.442, 0.9, 0.56, 486, { gradient: GILT, weight: 900, spacing: tight(15), shadow: DEEP }], unit: [0.5, 0.699, 0.9, 0.17, 132, ink('#ffffff')], second: [0.5, 0.835, 0.6, 0.065, 47, { ...ink('#0f2f55'), rotation: -2, lineHeight: MARK.more }], third: [0.5, 0.88, 0.7, 0.028, 24, ink('#cfeafd', 700)], footer: [0.5, 0.927, 0.84, 0.045, 30, { ...ink('#ffffff', 700), spacing: 2 }] },
    deco: [soften(0.52, 0.325, 1.16), veil(0.34, 0.68, 0.62, 1), box(0.5, 0.839, 1, 0.322, { fill: '@bg' }), frame('#cfa94f', 2), box(0.5, 0.05, 0.35, 0.1, { fill: '#cfeafd', radius: 0.2 }), box(0.5, 0.025, 0.35, 0.05, { fill: '#cfeafd' }), two(box(0.5, 0.835, 0.49, 0.083, { fill: '@accent', radius: 0.5, rotation: -2 }))] },
  { id: 'cards', label: 'שני כרטיסים', for: ['daily', 'happy'], words: /איזה יום|שני|כרטיסים|סיכום יום/, palette: ['#2b7fe0', '#1b2f9e'], fonts: ['polin-black', 'polin-black'], bsd: ['#ffffff', 0.925, 0.052],
    places: { title: [0.5, 0.09, 0.66, 0.055, 42, { ...ink('#ffffff'), opacity: 0.92 }], headline: [0.5, 0.232, 0.9, 0.23, 182, { ...ink('#ffffff'), spacing: tight(5), shadow: { color: '#2263c4', blur: 23, x: 0, y: 9 } }], value: [0.73, 0.507, 0.41, 0.28, 223, { ...ink('#1b2f9e'), rotation: 2, spacing: tight(5) }], unit: [0.724, 0.637, 0.37, 0.06, 45, { ...ink('#1b2f9e'), rotation: 2 }], second: [0.272, 0.54, 0.38, 0.2, 223, ink('#1b2f9e')], third: [0.5, 0.762, 0.86, 0.045, 32, ink('#ffffff')], footer: [0.5, 0.855, 0.7, 0.19, 84, { ...ink('#ffffff'), lineHeight: MARK.duo }] },
    split: [[0.272, 0.507, 0.41, 0.28, 223, { ...ink('#1b2f9e'), rotation: -2, spacing: tight(5) }], [0.276, 0.637, 0.37, 0.06, 45, { ...ink('#1b2f9e'), rotation: -2 }]],
    deco: [box(0.5, 0.5, 1, 1, { gradient: { from: '#15b8e6', to: '#5a3fd6', angle: 55, fromOpacity: 1, toOpacity: 1 } }), ring(0.09, -0.03, 0.87), ring(0.98, 1.0, 0.5),
      ...soft(0.73, 0.537, 0.43, 0.375, 2).map(num), ...soft(0.27, 0.537, 0.43, 0.375, -2).map(two), num(box(0.73, 0.537, 0.43, 0.375, { fill: '#ffffff', radius: 0.09, rotation: 2 })), two(box(0.27, 0.537, 0.43, 0.375, { fill: '#ffffff', radius: 0.09, rotation: -2 }))] },
  { id: 'hours', label: 'שעון מעורר', for: ['open', 'end'], words: /שעות|שעה|נשאר|ספירה|אחרון|שעון/, photo: true, palette: ['#0f3a66', '#cfa94f'], fonts: ['polin-black', 'polin-black'],
    places: { title: [0.5, 0.055, 0.34, 0.055, 43, ink('#123f6d')], headline: [0.5, 0.965, 0.7, 0.02, 18, { ...ink('#cfeafd', 700), visible: false }], value: [0.554, 0.461, 0.54, 0.5, 600, { gradient: both('#f2dc84', '#ad7e38', 42), weight: 900, shadow: DEEP, rotation: -5, lineHeight: MARK.giant }], unit: [0.5, 0.8, 0.86, 0.27, 216, { ...ink('#cfeafd'), spacing: tight(3), rotation: -2 }], second: [0.5, 0.96, 0.6, 0.022, 20, ink('#cfeafd', 700)], third: [0.5, 0.98, 0.6, 0.02, 18, ink('#cfeafd', 700)], footer: [0.5, 0.926, 0.36, 0.055, 39, { ...ink('#ffffff', 700), spacing: 4 }] },
    deco: [soften(0.52, 0.325, 1.16), veil(0.33, 0.66, 0.34, 0.62), fade('@bg', 0.34, 0.64, 0, 1), box(0.5, 0.817, 1, 0.366, { fill: '@bg' }), frame('#cfa94f', 2), box(0.5, 0.0485, 0.355, 0.097, { fill: '#cfeafd', radius: 0.17 }), box(0.5, 0.025, 0.355, 0.05, { fill: '#cfeafd' }), rule(0.2655, 0.927, 0.1375, '#cfa94f'), rule(0.7345, 0.927, 0.1375, '#cfa94f'), { k: 'art', id: 'ph-clock', at: [0.283, 0.6035, 0.336], rot: -4, over: true }] },
]

export const DESIGNS: Design[] = [
  ...APPROVED,
  { id: 'gala', label: 'בלוני זהב', for: ['elegant', 'end', 'daily'], words: /זהב|גאלה|יוקר|מכובד|אלגנט|שיא|הישג/, ...poster('bg-21', '#14141c', '#d5ad5c') },
  { id: 'block', label: 'כרטיס כחול', bsd: ['#ffffff', 0.925, 0.03], for: ['daily', 'open', 'happy'], words: /חזק|נועז|מספר|גדול|ענק|סיכום/, palette: ['#1b4fd0', '#1730b4'], fonts: ['polin-black', 'polin-black'],
    places: { title: [0.5, 0.105, 0.82, 0.05, 40, ink('#1730b4')], headline: [0.5, 0.17, 0.84, 0.07, 58, ink('#1730b4')], value: [0.5, 0.45, 0.86, 0.45, 560, ink('#1730b4')], unit: [0.5, 0.72, 0.84, 0.11, 112, ink('#1730b4')], second: [0.5, 0.798, 0.8, 0.035, 30, ink('#3a4a9a', 700)], third: [0.5, 0.83, 0.8, 0.028, 24, ink('#3a4a9a', 700)], footer: [0.5, 0.884, 0.84, 0.08, 62, ink('#14216e')] },
    deco: [box(0.5, 0.5, 1, 1, { gradient: { from: '#00c8f5', to: '#1b2cae', angle: 45, fromOpacity: 1, toOpacity: 1 } }), box(0.5, 0.508, 0.912, 0.896, { fill: '#ffffff', radius: 0.05 }), box(0.5, 0.884, 0.912, 0.144, { fill: '#ffd83d', radius: 0.04 })] },
  { id: 'water', label: 'צבעי מים', for: ['daily', 'happy'], words: /רגוע|ים|מים|קיץ|טורקיז|כחול/, bg: 'bg-72', palette: ['#ffffff', '#0b8499'], fonts: ['ella-bold', 'ella-bold'],
    places: { title: [0.5, 0.215, 0.6, 0.05, 42, { color: '#0b8499' }], headline: [0.5, 0.325, 0.68, 0.12, 96], value: [0.5, 0.495, 0.7, 0.2, 280, { color: '#0b8499' }], unit: [0.5, 0.65, 0.68, 0.065, 54], second: [0.5, 0.735, 0.68, 0.045, 36], third: [0.5, 0.785, 0.68, 0.04, 32], footer: [0.5, 0.935, 0.6, 0.05, 40, { color: '#0a4d5c' }] },
    deco: [box(0.5, 0.5, 0.8, 0.72, { fill: '@bg', opacity: 0.93, radius: 0.06 })] },
  { id: 'sun', label: 'שמש', for: ['happy', 'open', 'daily'], words: /שמח|כיף|קיץ|שמש|אנרג/, palette: ['#fff1d2', '#f2542d'], fonts: ['nitzotz-expanded', 'nitzotz-extended'],
    places: { headline: [0.5, 0.075, 0.86, 0.1, 88, { color: '#5b1a0e' }], title: [0.5, 0.31, 0.4, 0.045, 36, { color: '#ffffff' }], value: [0.5, 0.475, 0.59, 0.24, 280, { color: '#ffffff' }], unit: [0.5, 0.635, 0.48, 0.08, 48, { color: '#ffffff' }], second: [0.5, 0.875, 0.82, 0.045, 40, { color: '#5b1a0e' }], third: [0.5, 0.915, 0.82, 0.035, 32, { color: '#5b1a0e' }], footer: [0.5, 0.958, 0.56, 0.04, 32, { color: '#c23a17' }] },
    solo: [0.5, 0.51, 0.54, 0.32, 130, { color: '#ffffff' }], deco: [disc(0.5, 0.49, 0.71, { opacity: 0.28 }), disc(0.5, 0.49, 0.64)] },
  { id: 'clean', label: 'בית המדרש', for: ['daily', 'elegant'], words: /לימוד|חזרות|דפים|תורה|סיום מסכת|ישיבה/, ...poster('ph-shelf', '#1c1622', '#d5ad5c') },
  { id: 'rays', label: 'פיצוץ כתום', for: ['daily', 'open', 'happy'], words: /נוער|תנועה|שבט|סניף|אנרגיה/, palette: ['#ff6b2c', '#ffffff'], fonts: ['polin-black', 'polin-black'],
    places: { title: [0.5, 0.082, 0.6, 0.055, 44, ink('#1d1b4b')], headline: [0.5, 0.23, 0.86, 0.15, 136, { ...ink('#ffffff'), shadow: { color: '#1d1b4b', blur: 0, x: 0, y: 9 } }], value: [0.5, 0.475, 0.86, 0.28, 400, { ...ink('#ffffff'), shadow: { color: '#1d1b4b', blur: 0, x: 0, y: 12 } }], unit: [0.5, 0.69, 0.8, 0.075, 70, ink('#ffffff')], second: [0.5, 0.803, 0.72, 0.048, 40, ink('#1d1b4b')], third: [0.5, 0.868, 0.72, 0.04, 34, ink('#ffffff')], footer: [0.5, 0.935, 0.62, 0.045, 36, ink('#ffffff')] },
    deco: [...[0, 22.5, 45, 67.5, 90, 112.5, 135, 157.5].map((r) => box(0.5, 0.48, 1.9, 0.085, { fill: '#ffffff', opacity: 0.1, rotation: r })), box(0.5, 0.082, 0.6, 0.075, { fill: '#ffd83d', radius: 0.3 }), box(0.5, 0.69, 0.86, 0.098, { fill: '#1d1b4b', radius: 0.15, rotation: -2 }), box(0.5, 0.803, 0.8, 0.07, { fill: '#ffffff', radius: 0.5 })] },
  { id: 'chalk', label: 'לוח גיר', for: ['daily', 'happy'], words: /כיתה|בית ספר|לוח|גיר|תלמיד/, bg: 'bg-13', palette: ['#14181b', '#ffd84d'], fonts: ['sn-girim', 'sn-girim'],
    places: { title: [0.5, 0.12, 0.6, 0.055, 48, { color: '#8fe3cf' }], headline: [0.5, 0.25, 0.86, 0.14, 118], value: [0.5, 0.485, 0.88, 0.27, 330], unit: [0.5, 0.67, 0.84, 0.085, 72], second: [0.5, 0.775, 0.8, 0.055, 46], third: [0.5, 0.835, 0.8, 0.05, 40], footer: [0.5, 0.89, 0.56, 0.05, 42, { color: '#8fe3cf' }] },
    deco: [box(0.5, 0.485, 0.92, 0.9, { fill: '@bg', opacity: 0.86, radius: 0.03 }), box(0.5, 0.485, 0.92, 0.9, { fill: '@bg', stroke: '#ffffff', strokeWidth: 4, radius: 0.03, opacity: 0.75, gradient: { from: '@bg', to: '@bg', angle: 0, fromOpacity: 0, toOpacity: 0 } })] },
  { id: 'magazine', label: 'מגזין', for: ['elegant', 'daily'], words: /מגזין|כתבה|עיתון|ימין|צד/, palette: ['#f3efe6', '#c92f23'], fonts: ['yavin-black', 'yavin-black'],
    places: { title: [0.5, 0.095, 0.84, 0.05, 40, right], headline: [0.5, 0.265, 0.84, 0.2, 150, { ...right, lineHeight: 0.98 }], value: [0.5, 0.535, 0.84, 0.31, 420, right], unit: [0.5, 0.71, 0.84, 0.07, 62, right], second: [0.5, 0.825, 0.84, 0.05, 40, right], third: [0.5, 0.875, 0.84, 0.045, 36, right], footer: [0.66, 0.94, 0.52, 0.045, 34, { ...right, color: '#c92f23' }] },
    solo: [0.5, 0.47, 0.84, 0.5, 230, { ...right, lineHeight: 0.98 }], deco: [line(0.5, 0.14, 0.84, '#1f2530', 5), line(0.5, 0.775, 0.84, '#1f2530', 2)] },
  { id: 'last', label: 'רגע אחרון', for: ['open', 'end'], words: /אחרון|נגמר|מהר|דקה|ספירה/, palette: ['#ffd400', '#111318'], fonts: ['manhattan-850', 'manhattan-850'],
    places: { title: [0.5, 0.075, 0.6, 0.05, 44], headline: [0.5, 0.27, 0.9, 0.16, 170, { color: '#ffd400', rotation: -5 }], value: [0.5, 0.56, 0.9, 0.3, 520], unit: [0.5, 0.757, 0.86, 0.085, 84], second: [0.5, 0.835, 0.82, 0.05, 48], third: [0.5, 0.885, 0.82, 0.04, 40], footer: [0.5, 0.945, 0.56, 0.045, 38] },
    solo: [0.5, 0.46, 0.92, 0.36, 330, { color: '#ffd400', rotation: -5 }], deco: [box(0.5, 0.27, 1.2, 0.23, { rotation: -5 })] },
  { id: 'sunset', label: 'שקיעה', for: ['end', 'happy', 'daily'], words: /שקיעה|חם|כתום|קיץ|סוף/, bg: 'bg-68', palette: ['#ffd77a', '#7d1f3f'], fonts: ['futurism-bold', 'futurism-black'],
    places: { title: [0.5, 0.115, 0.6, 0.05, 44, { color: '#7d1f3f' }], headline: [0.5, 0.235, 0.86, 0.13, 104, { color: '#3b1022' }], value: [0.5, 0.475, 0.9, 0.29, 340], unit: [0.5, 0.67, 0.84, 0.08, 66, { color: '#3b1022' }], second: [0.5, 0.77, 0.8, 0.05, 42, { color: '#3b1022' }], third: [0.5, 0.825, 0.8, 0.045, 38, { color: '#3b1022' }], footer: [0.5, 0.925, 0.56, 0.05, 40, { color: '#7d1f3f' }] } },
  { id: 'party', label: 'חגיגת בלונים', for: ['happy', 'end'], words: /מסיב|בלונ|יום הולדת|חגיג|הגענו|יעד/, bg: 'bg-19', palette: ['#14141c', '#ff6a55'], fonts: ['futurism-black', 'yavin-black'],
    places: { title: [0.42, 0.105, 0.56, 0.05, 44, { color: '#ffb3a6' }], headline: [0.5, 0.235, 0.84, 0.15, 124], value: [0.46, 0.455, 0.84, 0.23, 300, { gradient: both('#ffffff', '#ffb3a6') }], unit: [0.4, 0.61, 0.68, 0.07, 58], second: [0.3, 0.7, 0.5, 0.05, 34], third: [0.28, 0.75, 0.46, 0.045, 32], footer: [0.27, 0.87, 0.42, 0.05, 36, { color: '#ffb3a6' }] } },
  { id: 'doodle', label: 'שרבוטים', for: ['happy', 'daily'], words: /ילד|ציור|שרבוט|כיתה|מצחיק/, bg: 'bg-42', palette: ['#ffffff', '#d63a78'], fonts: ['sn-shamenchik', 'sn-shamenchik'],
    places: { title: [0.5, 0.215, 0.5, 0.05, 42, { color: '#1a7f86' }], headline: [0.5, 0.325, 0.74, 0.12, 108], value: [0.5, 0.5, 0.78, 0.27, 340], unit: [0.5, 0.655, 0.72, 0.07, 60], second: [0.5, 0.735, 0.62, 0.045, 38], third: [0.5, 0.785, 0.58, 0.04, 34], footer: [0.5, 0.85, 0.4, 0.04, 34, { color: '#1a7f86' }] } },
  { id: 'sport', label: 'מגרש', for: ['daily', 'open', 'happy'], words: /ספורט|כדורגל|תחרות|אליפות|משחק|מרוץ/, palette: ['#0c3b2a', '#c9f24d'], fonts: ['sn-futball-bold', 'sn-futball-bold'],
    places: { title: [0.5, 0.08, 0.6, 0.045, 40, { color: '#c9f24d' }], headline: [0.5, 0.205, 0.88, 0.12, 108], value: [0.5, 0.485, 0.62, 0.25, 260, { color: '#0c3b2a' }], unit: [0.5, 0.745, 0.86, 0.065, 58], second: [0.5, 0.83, 0.82, 0.045, 36], third: [0.5, 0.89, 0.82, 0.04, 34], footer: [0.5, 0.945, 0.56, 0.04, 34, { color: '#c9f24d' }] },
    solo: [0.5, 0.485, 0.9, 0.3, 200], deco: [line(0.5, 0.485, 1.1, '#2f6b53', 6), disc(0.5, 0.485, 0.56, { fill: '@bg', stroke: '#2f6b53', strokeWidth: 6 }), box(0.5, 0.485, 0.68, 0.25, { radius: 0.12, rotation: -3 })] },
  { id: 'candles', label: 'חנוכה', for: ['holiday', 'daily'], words: /חנוכה|נר|אורים|סופגני|סביבון/, palette: ['#16204d', '#ffcf66'], fonts: ['phantas-bold', 'phantas-bold'],
    places: { title: [0.5, 0.1, 0.52, 0.05, 44, { color: '#ffcf66' }], headline: [0.5, 0.215, 0.76, 0.13, 116], value: [0.5, 0.39, 0.84, 0.235, 360, { gradient: both('#ffe9b0', '#f0a93a') }], unit: [0.5, 0.56, 0.8, 0.065, 60], second: [0.5, 0.63, 0.76, 0.05, 42], third: [0.5, 0.67, 0.76, 0.045, 36], footer: [0.5, 0.945, 0.5, 0.045, 38, { color: '#ffcf66' }] },
    solo: [0.5, 0.4, 0.8, 0.36, 170], deco: [disc(0.5, 0.86, 1.02, { fill: '#24327a', opacity: 0.55 }), disc(0.5, 0.86, 0.7, { fill: '#32439a', opacity: 0.6 }), pic('el-01-07', 0.5, 0.805, 0.5), pic('el-00-04', 0.89, 0.87, 0.24, 10), pic('el-01-01', 0.105, 0.77, 0.17, -14)] },
  { id: 'tishrei', label: 'תשרי', for: ['holiday', 'open'], words: /תשרי|שנה טובה|ראש השנה|רימון|דבש|כיפור/, palette: ['#fff4dd', '#c22f3a'], fonts: ['alte-mix', 'alte-wide'],
    places: { title: [0.5, 0.105, 0.44, 0.05, 42, { color: '#9a5a12' }], headline: [0.5, 0.245, 0.56, 0.13, 100, { color: '#4a1a14' }], value: [0.5, 0.465, 0.84, 0.22, 270], unit: [0.5, 0.635, 0.82, 0.065, 56, { color: '#4a1a14' }], second: [0.5, 0.71, 0.76, 0.045, 38, { color: '#4a1a14' }], third: [0.5, 0.75, 0.7, 0.04, 34, { color: '#4a1a14' }], footer: [0.5, 0.875, 0.42, 0.05, 38, { color: '#9a5a12' }] },
    deco: [box(0.5, 0.48, 0.94, 0.9, { fill: '@bg', stroke: '#d9a441', strokeWidth: 3, radius: 0.03 }), pic('el-18-09', 0.135, 0.145, 0.15, -10), pic('el-18-01', 0.865, 0.145, 0.15, 10), pic('el-18-03', 0.83, 0.835, 0.22), pic('el-18-04', 0.17, 0.83, 0.19, -6)] },
  { id: 'winter', label: 'חורף', for: ['holiday', 'daily'], words: /חורף|גשם|קר|שלג|טבת|שבט/, bg: 'bg-74', palette: ['#dcefee', '#0d6274'], fonts: ['ella-bold', 'futurism-black'],
    places: { title: [0.5, 0.1, 0.46, 0.05, 42, { color: '#0d6274' }], headline: [0.5, 0.225, 0.68, 0.13, 112], value: [0.5, 0.425, 0.84, 0.23, 280], unit: [0.5, 0.585, 0.8, 0.07, 60], second: [0.5, 0.665, 0.74, 0.05, 40], third: [0.5, 0.715, 0.7, 0.045, 36], footer: [0.5, 0.93, 0.5, 0.05, 40, { color: '#0d6274' }] },
    deco: [pic('el-51-01', 0.13, 0.12, 0.23), pic('el-51-05', 0.87, 0.12, 0.23), pic('el-50-02', 0.84, 0.82, 0.24, 8), pic('el-50-14', 0.15, 0.82, 0.2, -8)] },
  { id: 'dove', label: 'תודה מהלב', for: ['end', 'elegant'], words: /תודה|הוקרה|מודים|לב|אהבה/, palette: ['#f9d9d3', '#c8283c'], fonts: ['phantas-regular', 'phantas-bold'],
    places: { headline: [0.5, 0.35, 0.7, 0.12, 112], title: [0.5, 0.955, 0.56, 0.045, 36, { color: '#8f1d2c' }], value: [0.5, 0.505, 0.74, 0.215, 310], unit: [0.5, 0.675, 0.7, 0.065, 58], second: [0.5, 0.745, 0.6, 0.045, 38], third: [0.5, 0.79, 0.5, 0.035, 32], footer: [0.5, 0.835, 0.4, 0.04, 36, { color: '#c8283c' }] },
    solo: [0.5, 0.55, 0.72, 0.34, 170], deco: [disc(0.5, 0.47, 0.98, { fill: '#ffffff', opacity: 0.45 }), disc(0.5, 0.47, 0.9, { fill: '#ffffff' }), pic('el-75-02', 0.5, 0.185, 0.21)] },
  { id: 'street', label: 'רחוב', for: ['open', 'happy'], words: /גרפיטי|רחוב|נוער|סניף|מגניב/, bg: 'bg-11', palette: ['#121217', '#ff4f9a'], fonts: ['sn-graffiti', 'sn-graffiti'],
    places: { title: [0.5, 0.11, 0.6, 0.05, 44, { color: '#5fe3e0' }], headline: [0.5, 0.25, 0.88, 0.16, 140, { rotation: -3 }], value: [0.5, 0.49, 0.9, 0.27, 330, { gradient: both('#ff4f9a', '#ffc24b', 20) }], unit: [0.5, 0.675, 0.84, 0.08, 70], second: [0.5, 0.775, 0.8, 0.05, 44], third: [0.5, 0.83, 0.8, 0.045, 38], footer: [0.5, 0.925, 0.56, 0.05, 40, { color: '#5fe3e0' }] },
    deco: [box(0.5, 0.5, 1, 1, { fill: '@bg', opacity: 0.74 })] },
  { id: 'dream', label: 'ורוד', for: ['happy', 'end'], words: /ורוד|סגול|עדין|חלום/, bg: 'bg-70', palette: ['#f8dcf7', '#7a2a96'], fonts: ['futurism-bold', 'ella-bold'],
    places: { title: [0.5, 0.115, 0.6, 0.05, 44, { color: '#7a2a96' }], headline: [0.5, 0.24, 0.86, 0.14, 122, { color: '#3a1450' }], value: [0.5, 0.475, 0.88, 0.27, 320], unit: [0.5, 0.665, 0.84, 0.08, 68, { color: '#3a1450' }], second: [0.5, 0.765, 0.8, 0.05, 42, { color: '#3a1450' }], third: [0.5, 0.82, 0.8, 0.045, 38, { color: '#3a1450' }], footer: [0.5, 0.925, 0.56, 0.05, 40, { color: '#7a2a96' }] } },
  { id: 'night', label: 'לילה כחול', for: ['elegant', 'open', 'daily'], words: /לילה|כהה|כוכב|ירח|שבת/, palette: ['#171b4a', '#ffd96b'], fonts: ['leon-productbold', 'leon-heavy'],
    places: { title: [0.5, 0.375, 0.6, 0.05, 42, { color: '#ffd96b' }], headline: [0.37, 0.215, 0.62, 0.16, 112], value: [0.5, 0.53, 0.88, 0.24, 320], unit: [0.5, 0.69, 0.84, 0.07, 58], second: [0.5, 0.785, 0.8, 0.05, 40], third: [0.5, 0.84, 0.8, 0.045, 36], footer: [0.5, 0.935, 0.52, 0.045, 38, { color: '#ffd96b' }] },
    solo: [0.5, 0.6, 0.86, 0.36, 180],
    deco: [disc(0.18, 1.12, 1.1, { fill: '#2c2a72' }), disc(0.92, 1.2, 1.1, { fill: '#3d2f80' }), disc(0.83, 0.17, 0.24), disc(0.775, 0.145, 0.21, { fill: '@bg' }),
      ...([[0.1, 0.08, 9], [0.3, 0.06, 6], [0.55, 0.09, 8], [0.62, 0.3, 6], [0.93, 0.37, 8], [0.06, 0.43, 6], [0.95, 0.6, 6], [0.05, 0.68, 8]] as const).map(([x, y, r]) => disc(x, y, r / 540, { fill: '#ffffff', opacity: 0.8 }))] },
]

const PRE = 'u-rd-'
export const isDesignLayer = (l: ProLayer) => l.id.startsWith(PRE)
const ART = new Map((art as { id: string; w: number; h: number }[]).map((a) => [a.id, a]))
/** Drawings made for the approved designs; they live in /studio-photos/. */
const OWN_ART: Record<string, { w: number; h: number }> = { 'ph-clock': { w: 860, h: 1095 }, 'ph-city': { w: 738, h: 414 }, 'ph-city-soft': { w: 738, h: 414 } }
/** The library pictures a design is made of. */
export const picturesOf = (x: Design) => [...(x.bg ? [x.bg] : []), ...(x.deco ?? []).flatMap((d) => (d.k === 'art' ? [d.id] : []))]
export const fontOf = (fonts: StudioFont[], family: string) => fonts.find((f) => f.family === family) ?? null

const LEFT_OVER: Record<'badge' | 'logo', Place> = { badge: [0.86, 0.06, 0.2, 0.045, 30], logo: [0.12, 0.075, 0.15, 0.09, 40] }

/** A background that came with a design leaves with it; one the person chose stays. The mark is a short sum kept in the design's own layer id. */
export const sum = (s: string) => { let h = s.length; for (let i = 0; i < s.length; i += 997) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h.toString(36) }
export function withoutDesign(d: ProDoc): ProDoc {
  if (!d.scene.some(isDesignLayer)) return d
  const own = !!d.base.background && d.scene.some((l) => l.id === `${PRE}bg-${sum(d.base.background!)}`)
  const scene = d.scene.filter((l) => !isDesignLayer(l) && !(own && (l.id === 'photo' || l.id === 'o-veil')))
  return { ...d, base: own ? { ...d.base, background: null } : d.base, scene, assets: d.assets.filter((a) => scene.some((l) => l.kind === 'image' && l.source === a.id)) }
}

/**
 * The flyer in a design. `data` gives a library picture as an image address the document can hold; a picture that did not
 * arrive is left out and the design still stands on its colours. The person's words, format, logo and own layers stay.
 */
export function applyDesign(from: ProDoc, x: Design, has: Has, fonts: StudioFont[], data: (id: string) => string | null): ProDoc {
  const d = withoutDesign(from)
  // Composed as a square, then brought to the flyer's own size.
  const [W, H] = formats.square
  const number = !!has.value
  const places: Places = { ...LEFT_OVER, ...x.places }
  if (!number) places.headline = x.solo ?? [0.5, 0.48, Math.min(0.84, x.places.value![2]), 0.36, 170, x.places.headline![5]]
  const background = x.bg ? data(x.bg) : x.photo ? d.base.background : null
  const palette = { bg: x.palette[0], accent: x.palette[1] }
  const base: FlyerDoc = validateDocument({
    ...d.base, format: 'square', palette, background, fontId: fontOf(fonts, x.fonts[0])?.id ?? null, numberFontId: fontOf(fonts, x.fonts[1])?.id ?? null,
    layers: d.base.layers.map((l) => { const [px, y, w, h, size, s] = places[l.id]!; return normalizeLayer({ ...l, x: px, y, w, h, size, align: s?.align ?? 'center' }) }),
  }) as FlyerDoc
  const texts = compose({ ...base, theme: 'youth' }, has).scene.filter((l) => l.kind === 'text' || l.id === 'logo' || l.id === 'o-badge').map((l): ProLayer => {
    if (l.kind !== 'text') return l
    const face = fontOf(fonts, x.fonts[l.font === 'number' ? 1 : 0])
    const p = places[l.binding as LayerId]
    return { ...l, size: p?.[4] ?? l.size, lineHeight: l.id === 'value' ? 0.85 : l.lineHeight, weight: weightOf(face) ?? 400, color: l.id === 'value' ? '@accent' : l.id === 'badge' ? '@onAccent' : '@fg', gradient: null, ...p?.[5] }
  })
  const under: ProLayer[] = [], above: ProLayer[] = [], assets = [...d.assets]
  if (background) {
    under.push(image('photo', { x: 0.5, y: 0.5, w: 1, h: 1, source: 'background' }))
    // A design with its own veils draws them itself.
    if (!x.photo) under.push(shape('o-veil', { x: 0.5, y: 0.5, w: 1, h: 1, fill: '@bg', opacity: 0, gradient: { from: '@bg', to: '@bg', angle: 90, fromOpacity: 0.5, toOpacity: 0.95 } }))
  }
  // Always one marked layer, so the next template knows this look came from a design.
  under.push(shape(`${PRE}bg-${x.bg && background ? sum(background) : 'none'}`, { x: 0.5, y: 0.5, w: 1, h: 1, fill: '@bg', opacity: 0, locked: true }))
  ;(x.deco ?? []).forEach((k, i) => {
    if ((k.two && !has.second) || (k.num && !number)) return
    const id = `${PRE}${x.id}-${i}`
    if (k.k === 'shape') { const [sx, y, w, h] = k.at; under.push(shape(id, { x: sx, y, w, h, ...k.p })); return }
    if (k.bare && background) return
    const a = ART.get(k.id) ?? OWN_ART[k.id], url = data(k.id)
    if (!a || !url || assets.length >= 12) return
    const [sx, y, w] = k.at, aid = `a-${x.id}-${i}`
    if (!assets.some((q) => q.id === aid)) assets.push({ id: aid, data: url })
    ;(k.over ? above : under).push(image(id, { x: sx, y, w, h: (w * W * (a.h / a.w)) / H, source: aid, fit: 'contain', rotation: k.rot ?? 0, opacity: k.opacity ?? 1 }))
  })
  // The second metric as its own big number with its words under it, and the בס״ד of the approved flyers.
  const lines = texts.flatMap((l): ProLayer[] => {
    if (!x.split || l.kind !== 'text' || l.binding !== 'second') return [l]
    const part = (p: Place, id: string, mark: number): ProLayer => ({ ...l, x: p[0], y: p[1], w: p[2], h: p[3], size: p[4], ...p[5], id, lineHeight: mark })
    return [part(x.split[0], l.id, MARK.num), part(x.split[1], `${PRE}words`, MARK.words)]
  })
  const sample = lines.find((l) => l.kind === 'text')
  if (x.bsd && sample) lines.push({ ...(sample as ProText), id: `${PRE}bsd`, binding: null, text: 'בס״ד', x: x.bsd[1], y: x.bsd[2], w: 0.1, h: 0.04, size: 26, color: x.bsd[0], gradient: null, shadow: null, rotation: 0, weight: 700, align: 'center', lineHeight: 1 })
  const extras = d.scene.filter((l) => l.id.startsWith('u-') && l.id !== 'u-bggrad')
  const n = reformat({ schema: 2, base, scene: [...under, ...lines, ...above], assets }, d.base.format)
  return { ...n, scene: [...n.scene, ...extras] }
}

/** Drawing a design before it is applied: pictures by their address, not copied into a document. */
export function designImages(doc: ProDoc, x: Design, own: ProResources['imgs'], pics: Record<string, HTMLImageElement | null>): ProResources['imgs'] {
  const out: ProResources['imgs'] = { ...own, background: x.bg ? pics[x.bg] : x.photo ? own.background : null }
  ;(x.deco ?? []).forEach((k, i) => { if (k.k === 'art' && doc.assets.some((a) => a.id === `a-${x.id}-${i}`)) out[`a-${x.id}-${i}`] = pics[k.id] })
  return out
}

export const designsFor = (prompt: string) => DESIGNS.filter((x) => x.words.test(prompt))

/**
 * Another size of the same flyer: every layer stays as the person left it. What is round stays round, a picture keeps its
 * shape, and what stands inside a big circle moves with the circle.
 */
export function reformat(d: ProDoc, format: FlyerDoc['format']): ProDoc {
  const [W, was] = formats[d.base.format], [, now] = formats[format], k = was / now
  if (k === 1) return d
  const round = (l: ProLayer) => l.kind === 'shape' && l.shape === 'ellipse' && Math.abs((l.w * W) / (l.h * was) - 1) < 0.02
  const ring = d.scene.filter((l) => round(l) && l.visible && l.w > 0.5 && l.y - l.h / 2 > -0.04 && l.y + l.h / 2 < 1.04).sort((a, b) => b.w - a.w)[0]
  const inside = (l: ProLayer) => !!ring && l.h < 0.9 && l.id !== ring.id && Math.abs(l.y - ring.y) < ring.h / 2 && Math.abs(l.x - ring.x) < ring.w / 2
  const keeps = (l: ProLayer) => round(l) || (l.kind === 'image' && l.id !== 'photo' && l.h < 0.98)
  return { ...d, base: { ...d.base, format }, scene: d.scene.map((l) => (inside(l) ? { ...l, y: ring!.y + (l.y - ring!.y) * k, h: Math.max(0.005, l.h * k) } : keeps(l) ? { ...l, h: l.h * k } : l)) }
}
