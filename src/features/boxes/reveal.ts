/** Reveal helpers shared by the opener and the preview tool (display only; the content is the server's). */
import { count } from '../../lib/count'
import type { RevealItem } from '../../api/boxes'
import { itemWeight } from './stage'

/** One line for the live region. `rare` (the gift's reward screen): a prize or a code is named "פרס נדיר", as its card shows. */
export function revealLine(items: RevealItem[], opts: { rare?: boolean } = {}): string {
  return items.map((r) => {
    switch (r.kind) {
      case 'points': return `${count(r.amount, 'נקודה אחת', 'נקודות')}`
      case 'prize': return `${opts.rare ? 'פרס נדיר' : 'פרס'}: ${r.name}`
      case 'code': return `${opts.rare ? 'פרס נדיר: ' : ''}${r.label}: קוד ${r.code}`
      case 'badge': return `תג חדש: ${r.name}`
      case 'ticket': return `כרטיס הגרלה: ${r.label}, מספר ${r.number}`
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
