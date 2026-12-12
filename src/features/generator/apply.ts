/**
 * "Save as draft": the blueprint goes through the NORMAL create path (api.campaigns.create → gm_create_campaign_s39 via
 * R35 receipts on live), then each extra section through its own existing API (levels/rules/prizes/personal goal update,
 * R54 modules, studio brand) and the R57 plan. Nothing is activated, sent or paid: activation stays in the dashboard.
 * Every step reports done / skipped (with why) / failed, so the manager sees exactly what landed.
 */
import type { Campaign, Task } from '../../domain/app'
import { capsOf } from '../../domain/modules'
import { api } from '../../api'
import type { CampaignInput } from '../../api/contracts'
import { modulesFor } from '../../api/modules'
import { generatorApi, type CampaignPlan } from '../../api/generator'
import { slugify } from '../../lib/slug'
import { errorText } from '../../lib/errors'
import type { Blueprint } from './types'
import { addDays } from './hebrew'
import { OCCASIONS } from './catalog'
import { applyPlanBoxes } from '../glue/planBoxes' // ws-glue
import { zonedTime } from '../../lib/localDay'

export interface ApplyStep { id: string; label: string; status: 'done' | 'skipped' | 'failed'; note?: string }
export interface ApplyResult { campaign: Campaign; steps: ApplyStep[] }

// Wall-clock time on a campaign day in Israel (not the runtime's zone): 00:00 on the start day, 08:00 for a scheduled task.
const localDate = (day: string, hour = 0) => zonedTime(day, hour)
const grp = (b: Blueprint) => b.competition === 'group' || b.competition === 'both'

/** Blueprint → the wizard's CampaignInput (same shape the 5-step wizard sends). */
export function toCampaignInput(bp: Blueprint, today: string, slug: string): CampaignInput {
  const start = bp.startDate && bp.startDate > today ? bp.startDate : today
  const tasks: Task[] = bp.tasks.map((t, k) => ({
    id: `t${k + 1}`, kind: t.kind, title: t.title.trim(), description: t.description, points: t.points, repeat: t.repeat,
    ...(t.repeat === 'daily' ? { dailyLimit: t.dailyLimit ?? 1 } : {}), approval: t.approval, active: true, special: !!t.special,
    // A scheduled (non-flash) task opens on its day at 08:00 local; flash windows are set after create (R54).
    ...(t.dayOffset && !t.flash ? { scheduledFrom: localDate(addDays(start, t.dayOffset), 8).toISOString() } : {}),
  }))
  return {
    slug, name: bp.name.trim(), orgKind: bp.orgKind, template: bp.theme, description: bp.description,
    taskKinds: [...new Set(tasks.map((t) => t.kind))], tasks,
    goal: bp.goal ? { label: bp.goal.label, target: bp.goal.target } : undefined,
    groups: grp(bp) ? bp.groups.map((g, k) => ({ id: `g${k + 1}`, name: g.name, color: g.color })) : [], competition: bp.competition,
    startsAt: start === today ? new Date().toISOString() : localDate(start).toISOString(),
    // A free draft runs at most 72 hours (server rule). Longer campaigns are extended by the normal paid flow.
    durationHours: bp.days >= 3 ? 72 : bp.days === 2 ? 48 : 24, plan: 'free',
  }
}

/** Server plan sections (R57). Double hours become absolute windows from the start day (only future ones). */
export function planOf(bp: Blueprint, today: string, now = Date.now()): CampaignPlan {
  const start = bp.startDate && bp.startDate > today ? bp.startDate : today
  const windows = bp.doubleHours.map((h) => { const s = localDate(addDays(start, h.day), h.hour); return { starts_at: s.toISOString(), ends_at: new Date(s.getTime() + 36e5).toISOString() } })
    .filter((w) => Date.parse(w.starts_at) > now + 60_000).sort((a, b) => a.starts_at.localeCompare(b.starts_at)).slice(0, 5)
  return {
    schema: 1, source: bp.source, occasion: bp.occasion, audience: bp.audience, palette: bp.palette,
    ...(bp.boxes ? { boxes: bp.boxes } : {}), messages: bp.messages, flyers: bp.flyers, certificate: bp.certificate, daily: bp.daily,
    ...(windows.length ? { double_hours: windows } : {}), notes: bp.notes.slice(0, 12),
  }
}

/** Keep a plan under the Edge request limit: drop notes, then shorten the per-day texts (never the structure). */
export function fitPlan(plan: CampaignPlan, maxBytes = 14_500): CampaignPlan {
  const size = (p: unknown) => new TextEncoder().encode(JSON.stringify({ action: 'plan-save', campaign_id: '00000000-0000-4000-8000-000000000000', expected_version: 0, plan: p })).length
  let p: CampaignPlan = { ...plan }
  if (size(p) <= maxBytes) return p
  p = { ...p, notes: [] }
  for (const cut of [400, 300, 220, 160]) {
    if (size(p) <= maxBytes) break
    p = { ...p, messages: p.messages && { ...p.messages, daily: p.messages.daily.map((d) => ({ ...d, text: d.text.slice(0, cut) })) }, daily: (p.daily ?? []).slice(0, 31) }
  }
  if (size(p) > maxBytes) p = { ...p, daily: [], flyers: (p.flyers ?? []).slice(0, 3) }
  return p
}

export async function saveAsDraft(bp: Blueprint, today: string): Promise<ApplyResult> {
  const steps: ApplyStep[] = []
  // 1) The normal create path. Same slug rule and the same idempotent create as the 5-step wizard.
  let slug = slugify(bp.name) || `c-${Date.now().toString(36)}`
  for (let i = 2; !(await api.campaigns.slugAvailable(slug)); i++) slug = `${slugify(bp.name) || 'c'}-${i}`
  // An uncertain answer is rethrown as is: the live adapter resends the SAME draft with the SAME request id on retry.
  let campaign: Campaign = await api.campaigns.create(toCampaignInput(bp, today, slug))
  steps.push({ id: 'create', label: `טיוטת הקמפיין נוצרה עם ${campaign.tasks.length || bp.tasks.length} משימות`, status: 'done' })
  const step = async (id: string, label: string, fn: () => Promise<string | void>) => {
    try { const note = await fn(); steps.push({ id, label, status: 'done', ...(note ? { note } : {}) }) } catch (e) { steps.push({ id, label, status: (e as Error)?.message === 'SKIP' ? 'skipped' : 'failed', note: (e as { note?: string }).note ?? errorText(e) }) }
  }
  const skip = (note: string) => Object.assign(new Error('SKIP'), { note })

  // 2) Story, levels, personal goal: the existing update path (live refuses fields its server does not store).
  if (bp.levels.length) await step('levels', `${bp.levels.length} דרגות`, async () => { campaign = await api.campaigns.update(campaign.id, { levels: bp.levels }) })
  if (bp.rules.trim() || bp.prizes.length) await step('story', 'תקנון ופרסים', async () => { campaign = await api.campaigns.update(campaign.id, { ...(bp.rules.trim() ? { rules: bp.rules } : {}), ...(bp.prizes.length ? { prizes: bp.prizes } : {}) }) })
  if (!bp.personalGoal) await step('personal-goal', 'יעד אישי כבוי', async () => { campaign = await api.campaigns.update(campaign.id, { personalGoal: false }) })

  // 3) R54 modules: daily challenge, quiz keys, flash windows (owner-only APIs; capability-gated).
  const fresh = (await api.campaigns.get(campaign.id)) ?? campaign
  const m = modulesFor(fresh), caps = capsOf(fresh)
  const taskFor = (k: number) => fresh.tasks[k] && fresh.tasks[k].title === bp.tasks[k].title.trim() ? fresh.tasks[k] : fresh.tasks.find((t) => t.title === bp.tasks[k].title.trim())
  if (bp.modules.dailyChallenge) await step('daily', 'אתגר יומי (פי 2 למשימה המיוחדת של היום)', async () => {
    if (!m || !caps?.dailyChallenge) throw skip('לא זמין בשרת הזה. אפשר להפעיל בדשבורד כשיהיה.')
    await m.setDailyChallenge(campaign.id, true)
  })
  for (const [k, t] of bp.tasks.entries()) {
    if (t.quiz) await step(`quiz-${k}`, `תשובות לחידון "${t.quiz.question}"`, async () => {
      if (!m || !caps?.quiz) throw skip('חידונים לא זמינים בשרת הזה.')
      const task = taskFor(k); if (!task) throw skip('המשימה לא נמצאה.')
      const key = await m.quizRead(campaign.id, task.id)
      await m.quizSave(campaign.id, task.id, { options: t.quiz!.options, correct: t.quiz!.correct, version: key.version })
    })
    if (t.flash) await step(`flash-${k}`, `חלון משימת הבזק "${t.title}"`, async () => {
      if (!m || !caps?.flashTasks) throw skip('משימות בזק לא זמינות בשרת הזה.')
      const task = taskFor(k); if (!task) throw skip('המשימה לא נמצאה.')
      const start = bp.startDate && bp.startDate > today ? bp.startDate : today
      const s = localDate(addDays(start, t.dayOffset ?? 0), t.flash!.startHour)
      const e = new Date(s.getTime() + t.flash!.hours * 36e5)
      if (e.getTime() <= Date.now()) throw skip('השעה כבר עברה. קבעו שעה חדשה בדשבורד.')
      await m.flashWindow(campaign.id, task.id, { startsAt: s.getTime() > Date.now() ? s.toISOString() : null, endsAt: e.toISOString() })
    })
  }

  // 3b) ws-glue: planned boxes become real boxes when the campaign has the boxes capability (fixed content, one per level).
  let boxPlan = bp.boxes
  if (bp.boxes?.items.length) await step('boxes', `${bp.boxes.items.length} תיבות הפתעה בדרגות`, async () => {
    const r = await applyPlanBoxes(fresh, bp.boxes!, bp.occasion, skip)
    if (r.ids.length) boxPlan = { ...bp.boxes!, applied: true, boxIds: r.ids }
    return r.note
  })

  // 4) R57 plan: boxes plan, message pack, flyer briefs, certificate, daily plan, planned double hours.
  const gen = generatorApi()
  await step('plan', 'הודעות, פליירים, תעודה ותוכנית יומית', async () => {
    const caps57 = gen ? await gen.capabilities() : null
    if (!gen || !caps57?.plan) throw skip('שמירת התוכנית לא זמינה בשרת הזה. הטקסטים נשארים בעמוד הזה להעתקה.')
    const r = await gen.savePlan(campaign.id, fitPlan(planOf({ ...bp, boxes: boxPlan }, today)), 0)
    return r.doubleHours === 'applied' ? 'שעות הכפל נקבעו מראש' : r.doubleHours === 'frozen' ? 'שעות הכפל לא נקבעו (הקמפיין כבר רץ)' : undefined
  })

  // 5) Brand colours through the existing studio brand API (only when the campaign has no brand kit yet).
  await step('brand', 'צבעי המיתוג', async () => {
    if (api.mode === 'live' && !api.studio) throw skip('')
    const cur = await api.studio.brand(campaign.id)
    if (cur.brand || !cur.canEdit) throw skip(cur.brand ? 'כבר יש ערכת מיתוג.' : 'אין הרשאה.')
    await api.studio.saveBrand(campaign.id, { schema: 1, theme: OCCASIONS[bp.occasion].studio, palette: { bg: bp.palette.bg, accent: bp.palette.accent }, logo: null, background: null, fontId: null, numberFontId: null }, cur.version)
  })
  return { campaign: (await api.campaigns.get(campaign.id)) ?? campaign, steps }
}
