/** Pure helpers for editing pro documents: names, layer operations. */
import type { ProDoc, ProLayer } from '../../../domain/studio'
import { LAYER_LABEL } from '../../../domain/studio'

export const FACT_BINDINGS = ['value', 'unit', 'second', 'third'] as const
export const CONTENT_BINDINGS = ['title', 'headline', 'footer', 'badge'] as const
export const isFact = (l: ProLayer | undefined) => l?.kind === 'text' && (FACT_BINDINGS as readonly string[]).includes(l.binding ?? '')
export const isContent = (l: ProLayer | undefined): boolean => l?.kind === 'text' && (CONTENT_BINDINGS as readonly string[]).includes(l.binding ?? '')
export const isFree = (l: ProLayer | undefined) => !!l && l.id.startsWith('u-')
/** Parts of the look that sit behind everything and are picked from the background tools, not by tapping. */
export const BACKDROP = new Set(['photo', 'o-veil'])

const ORN: Record<string, string> = { 'o-cell': 'רקע למספר', 'o-second': 'רקע לנתון השני', 'o-third': 'רקע לנתון השלישי', 'o-tick': 'קו הדגשה', 'o-badge': 'רקע לתגית', 'o-footer': 'קו מעל השורה התחתונה', 'o-frame': 'מסגרת', 'o-frame2': 'מסגרת פנימית', 'o-rule': 'פס עליון', 'o-blob': 'עיגול', 'o-blob2': 'עיגול קטן', 'o-leaf': 'עלה', 'o-leaf2': 'עלה', 'o-veil': 'שכבת צבע על התמונה', photo: 'תמונת רקע', 'u-bggrad': 'רקע במעבר צבע' }
export function layerName(l: ProLayer): string {
  if (l.kind === 'text' && l.binding) return LAYER_LABEL[l.binding]
  if (l.id === 'logo') return 'לוגו'
  if (ORN[l.id]) return ORN[l.id]
  if (/^o-star/.test(l.id)) return 'כוכב'
  if (/^o-dot/.test(l.id)) return 'נקודה'
  if (l.kind === 'text') { const t = l.text.trim().split('\n')[0]; return /^\p{Extended_Pictographic}/u.test(t) && t.length <= 4 ? `מדבקה ${t}` : `טקסט: ${t.slice(0, 22) || 'ריק'}` }
  if (l.kind === 'image') return 'תמונה'
  return l.shape === 'ellipse' ? 'עיגול' : l.shape === 'line' ? 'קו' : 'מלבן'
}

export const patchLayer = (d: ProDoc, id: string, p: Partial<ProLayer>): ProDoc => ({ ...d, scene: d.scene.map((l) => (l.id === id ? ({ ...l, ...p } as ProLayer) : l)) })
export function moveLayer(d: ProDoc, id: string, to: 'front' | 'back' | 'up' | 'down'): ProDoc {
  const s = [...d.scene], i = s.findIndex((l) => l.id === id)
  if (i < 0) return d
  const [l] = s.splice(i, 1)
  // "Back" stops above the background picture and its colour layer, which stay at the bottom.
  const floor = s.filter((x) => BACKDROP.has(x.id)).length
  const j = to === 'front' ? s.length : to === 'back' ? floor : to === 'up' ? Math.min(s.length, i + 1) : Math.max(floor, i - 1)
  s.splice(j, 0, l)
  return { ...d, scene: s }
}
export function removeLayer(d: ProDoc, id: string): ProDoc {
  const scene = d.scene.filter((l) => l.id !== id)
  return { ...d, scene, assets: d.assets.filter((a) => scene.some((l) => l.kind === 'image' && l.source === a.id)) }
}
