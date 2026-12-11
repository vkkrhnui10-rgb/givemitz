/**
 * ws-mcp: applying a Claude draft goes through the app's NORMAL paths, with their own permission checks and validation:
 *  - new campaign  → generator saveAsDraft (the same create path as the 5-step wizard); the campaign starts as a draft
 *  - automations   → the automations center (R58) save, then pause: rules are created PAUSED; the manager turns them on
 *  - boxes         → the generator box plan mapping (glue planBoxInputs) + the boxes owner API, saved INACTIVE
 *  - flyer / WhatsApp → texts the manager copies; nothing is sent by the app
 * Only after the app's own path succeeded is the draft marked applied (R66 decide).
 */
import type { Campaign } from '../../domain/app'
import { normalize } from '../generator/validate'
import { saveAsDraft } from '../generator/apply'
import { todayLocal } from '../generator/calendar'
import type { BoxPlan, FlyerBrief } from '../generator/types'
import { opsFor, ruleInputError, type RuleInput } from '../../api/ops'
import { boxesFor, boxInputError } from '../../api/boxes'
import { planBoxInputs } from '../glue/planBoxes'
import type { McpDraft } from '../../api/mcpDrafts'

export interface ApplyOutcome { done: number; skipped: number; failed: string[]; refId?: string; note: string }
type Suggestion = { key?: string; title?: string; why?: string; rule: RuleInput }

export const rulesOf = (d: McpDraft): Suggestion[] => (Array.isArray(d.payload.rules) ? (d.payload.rules as Suggestion[]).filter((s) => s && typeof s === 'object' && s.rule && typeof s.rule === 'object') : [])
export const boxPlanOf = (d: McpDraft): BoxPlan | null => { const p = d.payload.plan as BoxPlan | undefined; return p && Array.isArray(p.items) ? p : null }
export const briefsOf = (d: McpDraft): FlyerBrief[] => (Array.isArray(d.payload.briefs) ? (d.payload.briefs as FlyerBrief[]).filter((b) => b && typeof b.headline === 'string') : [])
export const messagesOf = (d: McpDraft): { type: string; label?: string; text: string }[] => (Array.isArray(d.payload.messages) ? (d.payload.messages as { type: string; label?: string; text: string }[]).filter((m) => m && typeof m.text === 'string') : [])

/** Can this draft be applied in this deployment? (Never show a working control the server does not provide.) */
export function applyAvailable(d: McpDraft, campaign: Pick<Campaign, 'id' | 'demo'> | null): string | null {
  if (d.kind === 'automations' && !opsFor(campaign)?.automations) return 'מרכז האוטומציות לא זמין בשרת הזה. אפשר לקרוא את ההצעה ולהוסיף ידנית.'
  if (d.kind === 'boxes' && !boxesFor(campaign)) return 'תיבות ההפתעה לא זמינות בשרת הזה.'
  return null
}

export async function applyCampaign(d: McpDraft): Promise<ApplyOutcome> {
  const today = todayLocal()
  const bp = { ...normalize((d.payload as { blueprint?: unknown }).blueprint, today), source: 'rules' as const }
  const r = await saveAsDraft(bp, today)
  const failed = r.steps.filter((s) => s.status === 'failed').map((s) => `${s.label}: ${s.note ?? ''}`)
  return { done: r.steps.filter((s) => s.status === 'done').length, skipped: r.steps.filter((s) => s.status === 'skipped').length, failed, refId: r.campaign.id, note: 'הקמפיין נוצר כטיוטה. אפשר לערוך ולהפעיל בדשבורד.' }
}

export async function applyAutomations(d: McpDraft, campaign: Pick<Campaign, 'id' | 'demo'>): Promise<ApplyOutcome> {
  const au = opsFor(campaign)?.automations
  if (!au) throw new Error('AUTOMATIONS_NOT_AVAILABLE')
  let done = 0, skipped = 0; const failed: string[] = []
  for (const s of rulesOf(d)) {
    const err = ruleInputError(s.rule)
    if (err) { skipped++; continue }
    try {
      const saved = await au.save(campaign.id, 'save', s.rule)
      // created paused: the draft never starts acting on its own; the manager turns each rule on in the automations center
      await au.save(campaign.id, 'pause', { id: saved.id, version: saved.version })
      done++
    } catch (e) { failed.push(s.title ?? s.rule.name); void e }
  }
  return { done, skipped, failed, note: 'האוטומציות נוצרו מושהות. מפעילים אותן בלשונית "נתונים ואוטומציות".' }
}

export async function applyBoxes(d: McpDraft, campaign: Pick<Campaign, 'id' | 'demo'>): Promise<ApplyOutcome> {
  const api = boxesFor(campaign); const plan = boxPlanOf(d)
  if (!api || !plan) throw new Error('BOXES_NOT_AVAILABLE')
  const existing = await api.list(campaign.id)
  if (!existing.canManage || !existing.editable) throw new Error('FORBIDDEN')
  const taken = new Set(existing.boxes.filter((b) => b.trigger.kind === 'level').map((b) => b.trigger.value))
  let done = 0, skipped = 0; const failed: string[] = []
  const occasion = typeof d.payload.occasion === 'string' ? (d.payload.occasion as Parameters<typeof planBoxInputs>[1]) : 'none'
  for (const input0 of planBoxInputs(plan, occasion, Math.max(1, existing.levels.length - 1))) {
    const input = { ...input0, active: false } // created inactive: the manager switches each box on in "פיצ׳רים והפתעות"
    if (taken.has(input.trigger.value) || boxInputError(input)) { skipped++; continue }
    try { await api.save(campaign.id, input); done++ } catch { failed.push(input.title) }
  }
  return { done, skipped, failed, note: 'התיבות נוצרו כבויות, עם תוכן קבוע. מפעילים אותן ב"פיצ׳רים והפתעות".' }
}

/** Plain text of a flyer brief / message pack, for the manager to copy (the studio and WhatsApp stay manual). */
export function draftText(d: McpDraft): string {
  if (d.kind === 'flyer_brief') return briefsOf(d).map((b) => [b.headline, b.sub, b.badge].filter(Boolean).join('\n')).join('\n\n')
  if (d.kind === 'whatsapp_pack') return messagesOf(d).map((m) => m.text).join('\n\n———\n\n')
  return ''
}
