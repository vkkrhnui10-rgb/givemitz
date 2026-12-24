/**
 * Layouts and templates for the flyer studio. A template is a look (one of the campaign page's colour sets,
 * see render.ts) on a layout (where each of the nine S47 layers sits). Both only change presentation fields that
 * schema 1 already stores (x, y, w, h, size, align, palette, theme), so every template result saves as-is.
 */
import { normalizeLayer, validateDocument } from 'gm/studio/editor-model.mjs'
import type { FlyerDoc, LayerId, StudioTheme } from '../../../domain/studio'
import { LOOKS, applyLook } from './render'

export const LAYOUTS = ['classic', 'hero', 'side', 'headline', 'top', 'poster', 'split', 'photo', 'giant'] as const
export type LayoutId = (typeof LAYOUTS)[number]
export const LAYOUT_LABEL: Record<LayoutId, { t: string; d: string }> = {
  classic: { t: 'מאוזן', d: 'כותרת, מספר ופרטים במרכז' },
  hero: { t: 'מספר גדול', d: 'המספר הוא הדבר הראשון שרואים' },
  side: { t: 'מיושר לימין', d: 'כמו כתבה, הכל לצד אחד' },
  headline: { t: 'כותרת גדולה', d: 'המסר למעלה, המספר מתחת' },
  top: { t: 'מספר למעלה', d: 'המספר בראש הפלייר, המסר מתחתיו' },
  poster: { t: 'פוסטר', d: 'כותרת ענקית, כמו מודעה' },
  split: { t: 'שני טורים', d: 'המספר בצד אחד והמסר בצד השני' },
  photo: { t: 'תמונה למעלה', d: 'מקום פנוי לתמונה, הטקסט למטה' },
  giant: { t: 'מספר ענק', d: 'כמו מודעת סיכום: מספר שממלא את הפלייר' },
}

export type Box = [x: number, y: number, w: number, h: number, size: number, align?: 'left' | 'center' | 'right']
/** Square coordinates (0..1). Taller formats keep the same relative places, which is how the renderer reads them. */
const P: Record<LayoutId, Record<LayerId, Box>> = {
  classic: {
    title: [0.5, 0.135, 0.62, 0.064, 54], headline: [0.5, 0.268, 0.86, 0.13, 100], value: [0.5, 0.48, 0.88, 0.25, 240],
    unit: [0.5, 0.65, 0.85, 0.085, 65], second: [0.5, 0.755, 0.82, 0.065, 49], third: [0.5, 0.83, 0.82, 0.065, 49],
    footer: [0.5, 0.93, 0.88, 0.07, 46], badge: [0.83, 0.07, 0.24, 0.055, 35], logo: [0.14, 0.075, 0.17, 0.1, 40],
  },
  hero: {
    title: [0.5, 0.155, 0.6, 0.055, 44], value: [0.5, 0.38, 0.9, 0.28, 320], unit: [0.5, 0.56, 0.85, 0.08, 64],
    headline: [0.5, 0.7, 0.86, 0.12, 84], second: [0.5, 0.8, 0.82, 0.055, 42], third: [0.5, 0.86, 0.82, 0.05, 38],
    footer: [0.5, 0.935, 0.88, 0.055, 40], badge: [0.83, 0.07, 0.24, 0.055, 34], logo: [0.14, 0.075, 0.17, 0.1, 40],
  },
  side: {
    title: [0.5, 0.14, 0.82, 0.06, 46, 'right'], headline: [0.5, 0.29, 0.82, 0.17, 104, 'right'], value: [0.5, 0.52, 0.82, 0.24, 250, 'right'],
    unit: [0.5, 0.68, 0.82, 0.08, 64, 'right'], second: [0.5, 0.77, 0.82, 0.055, 44, 'right'], third: [0.5, 0.83, 0.82, 0.05, 40, 'right'],
    footer: [0.6, 0.93, 0.62, 0.055, 40, 'right'], badge: [0.17, 0.93, 0.26, 0.055, 32], logo: [0.14, 0.08, 0.17, 0.1, 40],
  },
  headline: {
    title: [0.5, 0.89, 0.7, 0.05, 40], headline: [0.5, 0.22, 0.88, 0.2, 120], value: [0.5, 0.5, 0.88, 0.26, 260],
    unit: [0.5, 0.67, 0.85, 0.08, 64], second: [0.5, 0.76, 0.82, 0.055, 44], third: [0.5, 0.82, 0.82, 0.05, 40],
    footer: [0.5, 0.945, 0.88, 0.045, 34], badge: [0.83, 0.07, 0.24, 0.055, 34], logo: [0.14, 0.075, 0.17, 0.1, 40],
  },
  top: {
    title: [0.5, 0.065, 0.56, 0.05, 38], value: [0.5, 0.28, 0.9, 0.26, 300], unit: [0.5, 0.45, 0.85, 0.08, 64],
    headline: [0.5, 0.62, 0.86, 0.16, 100], second: [0.5, 0.76, 0.82, 0.055, 44], third: [0.5, 0.82, 0.82, 0.05, 40],
    footer: [0.5, 0.935, 0.88, 0.055, 40], badge: [0.84, 0.065, 0.22, 0.05, 30], logo: [0.13, 0.065, 0.16, 0.09, 40],
  },
  poster: {
    title: [0.5, 0.07, 0.6, 0.05, 38], headline: [0.5, 0.29, 0.92, 0.28, 140], value: [0.5, 0.57, 0.88, 0.18, 200],
    unit: [0.5, 0.7, 0.85, 0.07, 58], second: [0.5, 0.785, 0.82, 0.05, 40], third: [0.5, 0.845, 0.82, 0.045, 36],
    footer: [0.5, 0.935, 0.8, 0.05, 36], badge: [0.17, 0.07, 0.24, 0.05, 30], logo: [0.86, 0.07, 0.16, 0.09, 40],
  },
  split: {
    title: [0.72, 0.2, 0.48, 0.06, 44, 'right'], headline: [0.72, 0.43, 0.48, 0.3, 88, 'right'], value: [0.27, 0.42, 0.46, 0.22, 200],
    unit: [0.27, 0.58, 0.46, 0.07, 52], second: [0.5, 0.74, 0.84, 0.055, 42], third: [0.5, 0.81, 0.84, 0.05, 38],
    footer: [0.5, 0.93, 0.88, 0.055, 38], badge: [0.83, 0.07, 0.24, 0.055, 32], logo: [0.14, 0.075, 0.17, 0.1, 40],
  },
  photo: {
    title: [0.5, 0.075, 0.6, 0.05, 40], headline: [0.5, 0.6, 0.88, 0.12, 96], value: [0.5, 0.75, 0.86, 0.14, 180],
    unit: [0.5, 0.845, 0.8, 0.055, 50], second: [0.27, 0.905, 0.42, 0.045, 34], third: [0.73, 0.905, 0.42, 0.045, 34],
    footer: [0.5, 0.962, 0.88, 0.035, 28], badge: [0.83, 0.075, 0.24, 0.05, 30], logo: [0.14, 0.075, 0.17, 0.1, 40],
  },
  giant: {
    title: [0.5, 0.165, 0.62, 0.05, 40], headline: [0.5, 0.285, 0.9, 0.13, 116], value: [0.5, 0.5, 0.94, 0.26, 360],
    unit: [0.5, 0.69, 0.88, 0.085, 84], second: [0.5, 0.815, 0.8, 0.05, 40], third: [0.5, 0.875, 0.8, 0.045, 36],
    footer: [0.5, 0.95, 0.8, 0.04, 34], badge: [0.83, 0.07, 0.24, 0.05, 30], logo: [0.5, 0.075, 0.2, 0.1, 40],
  },
}

/** Without a number (an opening or an encouragement flyer) the message itself takes the empty middle. A photo layout keeps its place for the picture. */
export function wordsOnly(id: LayoutId): Partial<Record<LayerId, Box>> {
  if (id === 'photo') return {}
  const align = P[id].headline[5]
  return { title: [0.5, 0.17, 0.82, 0.06, 50, align], headline: [0.5, 0.47, 0.84, 0.36, 170, align] }
}

/** Move every layer to the layout's place. Colours, visibility and weight stay as the person set them. `number`: false = this flyer has no number. */
export function applyLayout(d: FlyerDoc, id: LayoutId, number = true, over: Partial<Record<LayerId, Box>> = {}): FlyerDoc {
  const p = { ...P[id], ...(number ? {} : wordsOnly(id)), ...over }
  return validateDocument({ ...d, layers: d.layers.map((l) => { const [x, y, w, h, size, align = 'center'] = p[l.id]; return normalizeLayer({ ...l, x, y, w, h, size, align }) }) }) as FlyerDoc
}

/** Which layout the document is closest to (for marking the current one). */
export function layoutOf(d: FlyerDoc): LayoutId {
  let best: LayoutId = 'classic', diff = Infinity
  for (const id of LAYOUTS) {
    const s = d.layers.reduce((a, l) => { const [x, y, w, , size] = P[id][l.id]; return a + Math.abs(l.x - x) + Math.abs(l.y - y) + Math.abs(l.w - w) + Math.abs(l.size - size) / 400 }, 0)
    if (s < diff) { diff = s; best = id }
  }
  return best
}

export interface Template { look: StudioTheme; layout: LayoutId }
export const templateDoc = (d: FlyerDoc, t: Template, number = true) => applyLayout(applyLook(d, t.look), t.layout, number)

/** The looks in the order the templates sheet shows them (the campaign's own look first). */
export function lookOrder(first: StudioTheme): StudioTheme[] {
  const all = Object.keys(LOOKS) as StudioTheme[]
  return [first, ...all.filter((t) => t !== first)]
}

/**
 * Suggestions from a short request, chosen by words in it. This is not AI and costs nothing: it is the fallback
 * the AI designer shows while no AI provider is connected, and it says so on screen.
 */
const WORDS: [RegExp, StudioTheme[]][] = [
  [/חג|שמח|צבעונ|כיף|מסיב/, ['school', 'bright']],
  [/יוקר|אלגנט|זהב|מכובד|רשמי/, ['premium', 'torah']],
  [/לילה|כהה|שחור|כוכב/, ['night', 'premium']],
  [/טבע|ירוק|רגוע|אדמה/, ['community']],
  [/נקי|פשוט|מינימל|לבן|בהיר/, ['minimal']],
  [/תורה|קלאס|מסורת|ישיב/, ['torah', 'premium']],
  [/מעשים טובים|ורוד|אנרגט|חזק/, ['bright', 'school']],
  [/סניף|נוער|תנוע/, ['youth']],
]
const LWORDS: [RegExp, LayoutId][] = [
  [/מספר|גדול|ענק|תוצא|הישג/, 'hero'],
  [/כותרת|מסר|משפט/, 'headline'],
  [/ימין|צד|כתבה|מגזין/, 'side'],
  [/מאוזן|מרכז|סימטר/, 'classic'],
  [/תמונה|צילום|תמונת/, 'photo'],
  [/פוסטר|מודעה|שלט/, 'poster'],
  [/טורים|שני צדדים|חצי/, 'split'],
]
export function suggestTemplates(prompt: string, campaignLook: StudioTheme): Template[] {
  const looks: StudioTheme[] = [], layouts: LayoutId[] = []
  for (const [re, t] of WORDS) if (re.test(prompt)) looks.push(...t)
  for (const [re, l] of LWORDS) if (re.test(prompt)) layouts.push(l)
  const L = [...new Set([...looks, campaignLook, ...lookOrder(campaignLook)])].slice(0, 4)
  const Y = [...new Set([...layouts, 'hero', 'classic', 'headline', 'side'] as LayoutId[])]
  return L.map((look, i) => ({ look, layout: Y[i % (layouts.length ? Math.max(1, layouts.length) : Y.length)] }))
}

/** The campaign's chosen layout. The brand kit has no field for layout, so it is kept on this device. */
const LAYOUT_KEY = (cid: string) => `givemitz:studio-layout:${cid}`
export const readLayout = (cid: string): LayoutId => { try { const v = localStorage.getItem(LAYOUT_KEY(cid)); return (LAYOUTS as readonly string[]).includes(v ?? '') ? (v as LayoutId) : 'classic' } catch { return 'classic' } }
export const writeLayout = (cid: string, l: LayoutId) => { try { localStorage.setItem(LAYOUT_KEY(cid), l) } catch { /* ignore */ } }
