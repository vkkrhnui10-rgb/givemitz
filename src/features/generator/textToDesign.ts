/**
 * Reusable "text to design" seam for the flyer studio (owned by another session): one sentence → occasion, palette,
 * headline and the numbers worth showing. Pure and deterministic (template rules, no AI, no network). The studio can
 * import this later; the generator itself uses it for the flyer briefs it stores with a draft.
 *
 *   textToDesign('מבצע חנוכה לסניף לשבוע, שישה שבטים')
 *   → { occasion: 'hanukkah', palette: { bg: '#0B1E4B', accent: '#F5B82E', ink: '#FFFFFF' }, headline: 'מבצע חנוכה לסניף לשבוע',
 *       numbers: ['6 שבטים', 'שבוע'], mood: 'festive', emoji: '🕎', studioTheme: 'night' }
 */
import type { StudioTheme } from '../../domain/studio'
import type { Occasion, Palette } from './types'
import { OCCASIONS } from './catalog'
import { detectOccasion } from './analyze'
import { clip, countBefore, norm, parseDays } from './hebrew'
import { daysLabel } from './messages'

export interface DesignHint { occasion: Occasion; palette: Palette; headline: string; numbers: string[]; mood: 'festive' | 'calm' | 'warm' | 'energetic'; emoji: string; studioTheme: StudioTheme }

const NOUNS: [string[], string][] = [[['שבטים'], 'שבטים'], [['כיתות'], 'כיתות'], [['קבוצות'], 'קבוצות'], [['משתתפים', 'חניכים', 'תלמידים'], 'משתתפים'], [['פרקים', 'פרקי'], 'פרקים'], [['שעות'], 'שעות'], [['מעשים'], 'מעשים טובים'], [['דפים'], 'דפים']]

export function textToDesign(sentence: string): DesignHint {
  const raw = clip(sentence, 300)
  const t = norm(raw)
  const occasion = detectOccasion(t)
  const om = OCCASIONS[occasion]
  const numbers: string[] = []
  for (const [nouns, label] of NOUNS) { const n = countBefore(t, nouns); if (n) numbers.push(`${n} ${label}`) }
  const goal = /(\d{1,3}(?:,\d{3})+|\d{3,7})/.exec(raw.replace(/\d{1,2}[./]\d{1,2}([./]\d{2,4})?/g, ''))
  if (goal && !numbers.some((x) => x.startsWith(goal[1].replace(/,/g, '')))) numbers.push(goal[1])
  const d = parseDays(t)
  if (d) numbers.push(daysLabel(d))
  const first = raw.split(/[,.\n:;!?]/)[0].trim()
  const headline = clip(first.length >= 3 ? first : om.nameIdea, 40)
  return { occasion, palette: { ...om.palette }, headline, numbers: numbers.slice(0, 4), mood: om.tone, emoji: om.emoji, studioTheme: om.studio }
}
