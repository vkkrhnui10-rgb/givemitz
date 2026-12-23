/**
 * ws-glue: the generator's box plan (plan.boxes: a box per level, fixed content) becomes REAL boxes when the campaign has the
 * surprise-boxes capability (R56 owner API, or the demo store): one box per planned level, trigger "reach level N", fixed
 * rewards only (a text or a badge; no points, no prize, no code, never random). Where the capability is missing, the plan keeps
 * the boxes with an honest note. A "bonus task" box needs a real hidden task: it is saved as the plan's text, never invented.
 */
import type { Campaign } from '../../domain/app'
import { boxInputError, boxesFor, type BoxDesign, type BoxInput, type BoxReward } from '../../api/boxes'
import { UnavailableError } from '../../api/contracts'
import type { Blueprint, BoxPlan } from '../generator/types'

const CYCLE: BoxDesign[] = ['gift', 'treasure', 'gold', 'festive', 'trophy', 'parcel']
const clip = (s: string, n: number) => [...s.trim()].slice(0, n).join('')
const clean = (s: string) => s.replace(/[<>\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim()

/** One owner box input per planned level. Pure: tested directly. */
export function planBoxInputs(plan: BoxPlan, occasion: Blueprint['occasion'], maxLevel = 7): BoxInput[] {
  return plan.items.filter((b) => b.level >= 1 && b.level <= maxLevel).slice(0, 8).map((b, k) => {
    const text = clip(clean(b.content), 200) || `הגעת לדרגת ${clean(b.levelName)}!`
    let rewards: BoxReward[]
    if (b.reveal === 'badge') {
      const quoted = /["״“”]([^"״“”]{1,30})["״“”]/.exec(b.content)?.[1]
      rewards = [{ kind: 'badge', name: clip(clean(quoted ?? b.levelName), 30) || 'תג מיוחד', icon: '🏅' }, { kind: 'greeting', text: `כל הכבוד {שם}! הגעת לדרגת ${clip(clean(b.levelName), 30)}.` }]
    } else if (b.reveal === 'bonus-task') {
      rewards = [{ kind: 'text', text: clip(`${text} (המארגנים יפרסמו את משימת הבונוס)`, 200) }]
    } else rewards = [{ kind: 'text', text }]
    return {
      design: occasion === 'hanukkah' ? 'hanukkah' : CYCLE[k % CYCLE.length],
      title: clip(clean(b.title), 40) || `תיבת ${clip(clean(b.levelName), 30)}`,
      teaser: clip(`נפתחת בדרגת ${clean(b.levelName)}`, 120),
      rewards, trigger: { kind: 'level', value: b.level }, prizeStock: null, maxGrants: null, active: true,
    }
  })
}

/** Creates the planned boxes through the owner API. Returns the created ids, or throws `skip` with the honest note. */
export async function applyPlanBoxes(campaign: Pick<Campaign, 'id' | 'demo'>, plan: BoxPlan, occasion: Blueprint['occasion'], skip: (note: string) => Error): Promise<{ ids: string[]; note: string }> {
  const api = boxesFor(campaign)
  const off = 'תיבות ההפתעה נשמרו בתוכנית (תוכן קבוע, בלי הגרלה). הן יופעלו כשקופסאות ההפתעה יהיו זמינות.'
  if (!api) throw skip(off)
  let existing
  try { existing = await api.list(campaign.id) } catch (e) { if (e instanceof UnavailableError) throw skip(off); throw e }
  if (!existing.canManage || !existing.editable) throw skip('אין הרשאה ליצור קופסאות בקמפיין הזה.')
  const taken = new Set(existing.boxes.filter((b) => b.active && b.trigger.kind === 'level').map((b) => b.trigger.value))
  const ids: string[] = []
  for (const input of planBoxInputs(plan, occasion, Math.max(1, existing.levels.length - 1))) {
    if (taken.has(input.trigger.value)) continue // the level already has a box (e.g. a retry): never a second one
    const err = boxInputError(input); if (err) continue
    ids.push((await api.save(campaign.id, input)).id)
  }
  return { ids, note: ids.length ? 'בכל דרגה מתוכננת נוצרה קופסה עם תוכן קבוע. אפשר לערוך בלשונית "תוספות".' : 'לכל הדרגות כבר יש קופסה.' }
}
