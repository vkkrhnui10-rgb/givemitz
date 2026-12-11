/** Reveal helpers shared by the opener and the preview tool (display only; the content is the server's). */
import type { RevealItem } from '../../api/boxes'
import { itemWeight } from './stage'

export function revealLine(items: RevealItem[]): string {
  return items.map((r) => {
    switch (r.kind) {
      case 'points': return `${r.amount} נקודות`
      case 'prize': return `פרס: ${r.name}`
      case 'code': return `${r.label}: קוד ${r.code}`
      case 'badge': return `תג חדש: ${r.name}`
      case 'unlock_mission': return `נפתחה משימת בונוס${r.title ? `: ${r.title}` : ''}`
      case 'content': return r.title
      case 'greeting': case 'text': return r.text
    }
  }).join('. ')
}
/** Reveal order: the biggest reward last (stable for equal weights). Display only. */
export function orderForReveal(items: RevealItem[]): RevealItem[] {
  return items.map((r, i) => ({ r, i, w: itemWeight(r) })).sort((a, b) => a.w - b.w || a.i - b.i).map((x) => x.r)
}
