import { planById } from '../../config/plans'
import { normalizeLevels, type Level } from '../../domain/app'
/**
 * Pure translation between server projections (R37 contracts) and the UI domain.
 * No scoring, no permissions, no defaults that pretend to be server facts.
 */
import type { Campaign, CampaignState, Competition, FeatureId, FeatureState, Group, OrgKind, PlanId, Snapshot, Task, TaskKind, TemplateId, Color } from '../../domain/app'
import { TEMPLATES } from '../../domain/app'
import type { CampaignInput } from '../contracts'
import { adminModuleFields, publicModuleFields } from './modules'
import { localDay } from '../../lib/localDay'

type J = Record<string, unknown>
const str = (v: unknown) => (typeof v === 'string' ? v : '')
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
const KINDS: TaskKind[] = ['tehillim', 'torah', 'good-deed', 'volunteer', 'quiz', 'group', 'event', 'custom']
const COLORS: Color[] = ['spark', 'sky', 'coral', 'sun']
const ORGS: OrgKind[] = ['youth', 'school', 'nonprofit', 'community', 'family', 'other']

export function templateFromServer(theme: unknown): TemplateId {
  const t = str(theme)
  const legacy: Record<string, TemplateId> = { midnight: 'night', mint: 'garden', sunrise: 'happy' }
  return legacy[t] ?? ((TEMPLATES as string[]).includes(t) ? (t as TemplateId) : 'branch')
}

export function stateFromServer(status: unknown): CampaignState {
  switch (str(status)) {
    case 'DRAFT': return 'draft'
    case 'PAID_READY': case 'UPCOMING': return 'ready'
    case 'TRIAL': case 'FREE_ACTIVE': case 'LIVE': case 'RUNNING': return 'active'
    case 'TRIAL_ENDED': case 'ENDED': return 'results'
    case 'CANCELLED': return 'cancelled'
    default: return 'draft'
  }
}

export function planFromServer(code: unknown): PlanId {
  const c = str(code).toLowerCase()
  return c === 'regular' || c === 'extended' ? c : c === 'enterprise' ? 'org' : 'free'
}

export function taskFromMission(m: J): Task {
  const repeat = str(m.repeat_mode).toLowerCase()
  return {
    id: str(m.id),
    kind: (KINDS as string[]).includes(str(m.task_kind)) ? (m.task_kind as TaskKind) : 'custom',
    title: str(m.title),
    description: str(m.description) || undefined,
    points: num(m.points_per_step),
    repeat: repeat === 'once' || repeat === 'daily' ? repeat : 'unlimited',
    dailyLimit: typeof m.daily_limit === 'number' ? m.daily_limit : undefined,
    // Only an explicit server mode counts as automatic; everything else is reviewed by a person.
    approval: m.verify_mode === 'AUTO_TRUSTED' ? 'auto' : 'manual',
    scheduledFrom: str(m.scheduled_from) || undefined,
    active: m.is_active !== false,
    special: m.is_special === true,
    ...(typeof m.entries_per_step === 'number' && Number.isSafeInteger(m.entries_per_step) ? { tickets: Math.max(0, m.entries_per_step) } : {}),
    ...(['NONE', 'OPTIONAL', 'REQUIRED'].includes(str(m.proof_mode)) ? { proof: str(m.proof_mode).toLowerCase() as Task['proof'] } : {}),
    ...(str(m.available_until) ? { availableUntil: str(m.available_until) } : {}),
    ...(m.reported_by === 'teacher' ? { marker: 'teacher' as const } : {}),
    ...(typeof m.report_from === 'string' && typeof m.report_to === 'string' ? { hours: { from: m.report_from, to: m.report_to } } : {}),
    ...(m.quiz === true ? { quiz: true, quizOptions: quizOptions(m.field_schema) } : {}),
  }
}

function quizOptions(schema: unknown): string[] | undefined {
  const f = Array.isArray(schema) ? (schema as J[]).find((x) => x && x.id === 'answer') : undefined
  const o = f?.options
  return Array.isArray(o) && o.every((x) => typeof x === 'string') ? (o as string[]) : undefined
}

function groupsFrom(list: unknown): Group[] {
  return Array.isArray(list) ? list.map((g: J, i) => ({ id: str(g.id), name: str(g.name), color: (COLORS as string[]).includes(str(g.color)) ? (g.color as Color) : COLORS[i % 4] })) : []
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
/** A verified, not yet activated purchase (proposed server field, docs/PAYMENTS_LAUNCH_HE.md). Absent = none, or an older server. */
export function paidCredit(x: unknown): Campaign['entitlement']['paidPending'] {
  const p = (x ?? null) as J | null
  if (!p || typeof p !== 'object' || !UUID_RE.test(str(p.order_id)) || !['regular', 'extended'].includes(str(p.plan_code)) || !Number.isFinite(Date.parse(str(p.activate_by)))) return undefined
  return { orderId: str(p.order_id).toLowerCase(), plan: p.plan_code as 'regular' | 'extended', activateBy: new Date(str(p.activate_by)).toISOString() }
}

/** Owner projection: get-admin-campaign (+ optional mission catalog). */
export function campaignFromAdmin(rec: J, missions: J[] = []): Campaign {
  const e = (rec.entitlement ?? {}) as J
  const tasks = missions.map(taskFromMission)
  const start = str(e.starts_at) || str(rec.requested_start_date) || str(rec.created_at)
  const end = str(e.ends_at)
  const hours = typeof rec.duration_hours === 'number' ? rec.duration_hours : end && start ? Math.round((Date.parse(end) - Date.parse(start)) / 3_600_000) : 72
  const plan = planFromServer(rec.plan_code ?? e.plan_code), pending = paidCredit(rec.paid_credit)
  // what the package allows, not how long this campaign was planned for: the waiting purchase, else the current plan
  const included = planById(pending?.plan ?? plan)?.hours ?? hours
  return {
    id: str(rec.id),
    slug: str(rec.slug),
    name: str(rec.name),
    orgKind: (ORGS as string[]).includes(str(rec.org_kind)) ? (rec.org_kind as OrgKind) : 'other',
    template: templateFromServer(rec.theme_key),
    description: str(rec.description),
    taskKinds: [...new Set(tasks.map((t) => t.kind))],
    tasks,
    goal: typeof rec.goal_amount === 'number' ? { label: str(rec.goal_unit) || 'מעשים טובים', target: rec.goal_amount } : undefined,
    groups: groupsFrom(rec.groups),
    competition: (['none', 'group', 'personal', 'both'] as Competition[]).includes(rec.competition as Competition) ? (rec.competition as Competition) : 'none',
    startsAt: start,
    durationHours: hours,
    // the server closes a run when someone next touches it, so its status may still say active after the end time
    state: stateFromServer(rec.status) === 'active' && Date.parse(end) <= Date.now() ? 'results' : stateFromServer(rec.status),
    entitlement: { plan, maxParticipants: typeof e.participant_limit === 'number' && Number.isFinite(e.participant_limit) && e.participant_limit > 0 ? e.participant_limit : (planById(plan)?.participants ?? 0), hours: included, activatedAt: str(e.starts_at) || undefined, expiresAt: end || undefined,
      ...(str(e.entitlement_deadline_at) ? { deadlineAt: str(e.entitlement_deadline_at) } : {}), ...(e.dates_fixed === true ? { datesFixed: true } : {}), paidPending: pending },
    privacy: (['full', 'initials', 'hidden'] as const).find((p) => p === rec.name_privacy) ?? 'hidden',
    // R44: present only once the server reports it; undefined keeps the Google switch locked in the UI.
    searchable: typeof (rec as Record<string, unknown>).search_indexable === 'boolean' ? (rec as Record<string, unknown>).search_indexable as boolean : undefined,
    // Owner-defined ranks: present only once the server stores them; undefined keeps the editor locked.
    // [] = the server supports ranks and the campaign uses the defaults.
    // R48: the organizer switch for the private personal goal; undefined keeps the switch locked.
    personalGoal: typeof (rec as Record<string, unknown>).personal_goal_enabled === 'boolean' ? (rec as Record<string, unknown>).personal_goal_enabled as boolean : undefined,
    levels: Array.isArray((rec as Record<string, unknown>).levels) ? (((rec as Record<string, unknown>).levels as Level[]).length ? normalizeLevels((rec as Record<string, unknown>).levels as Level[]) : []) : undefined,
    coverUrl: str(rec.cover_url) || undefined,
    logoUrl: str(rec.logo_url) || undefined,
    createdAt: str(rec.created_at),
    demo: false,
    serverVersion: typeof rec.version === 'number' ? rec.version : undefined,
    runId: str(e.run_id) || str(rec.run_id) || undefined,
    source: 'owner',
    ...adminModuleFields(rec),
  }
}

/** Campaign story (S29): rules, the current announcement, prize gallery. Public copy is already module-gated. */
export function storyFields(story: unknown, now = Date.now()): Pick<Campaign, 'rules' | 'announcement' | 'prizes'> {
  const s = (story && typeof story === 'object' ? story : {}) as J
  const ann = (Array.isArray(s.announcements) ? (s.announcements as J[]) : []).find((a) => {
    const from = Date.parse(str(a.starts_at)), to = Date.parse(str(a.ends_at))
    return str(a.text) && (!Number.isFinite(from) || from <= now) && (!Number.isFinite(to) || to > now)
  })
  const prizes = (Array.isArray(s.prizes) ? (s.prizes as J[]) : []).map((p) => ({ title: str(p.title), desc: str(p.description) })).filter((p) => p.title)
  return { rules: str(s.rules) || undefined, announcement: ann ? str(ann.text) : undefined, prizes: prizes.length ? prizes : undefined }
}

/** UI story fields → S29 patch. One announcement at a time, shown from now for up to 30 days (server max 31). */
export function storyPatch(patch: Partial<Pick<Campaign, 'rules' | 'announcement' | 'prizes'>>, endsAt?: string, now = Date.now()) {
  const out: J = {}
  if ('rules' in patch) out.rules = (patch.rules ?? '').trim().slice(0, 1800)
  if ('announcement' in patch) {
    const text = (patch.announcement ?? '').trim().slice(0, 220)
    const cap = now + 30 * 864e5, end = endsAt && Date.parse(endsAt) > now ? Math.min(Date.parse(endsAt), cap) : cap
    out.announcements = text ? [{ text, starts_at: new Date(now).toISOString(), ends_at: new Date(end).toISOString() }] : []
  }
  if ('prizes' in patch) out.prizes = (patch.prizes ?? []).filter((p) => p.title.trim()).slice(0, 8).map((p) => ({ title: p.title.trim().slice(0, 90), description: (p.desc ?? '').trim().slice(0, 260) }))
  return out
}

const ISO_MS = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/
/** R49 window: exactly {starts_at, ends_at} as canonical UTC strings, otherwise nothing (never a guessed window). */
export function doubleHourFrom(w: unknown): Campaign['doubleHour'] {
  if (w === null) return null
  const x = w as J | undefined
  if (!x || typeof x !== 'object' || !ISO_MS.test(String(x.starts_at)) || !ISO_MS.test(String(x.ends_at)) || Date.parse(String(x.ends_at)) <= Date.parse(String(x.starts_at))) return undefined
  return { startsAt: String(x.starts_at), endsAt: String(x.ends_at) }
}

/** Server modules → product features. Features with no server module stay off and are shown as unavailable. */
const MODULE_OF: Partial<Record<FeatureId, string>> = {
  'surprise-button': 'daily_surprise_button', achievements: 'personal_levels', milestones: 'goal_progress', goals: 'goal_progress',
  prizes: 'prize_gallery', 'raffle-tickets': 'raffle_tickets', draw: 'random_raffle', 'hall-of-fame': 'individual_leaderboard',
  'group-alerts': 'leader_change_alert', announcements: 'campaign_notifications',
  streak: 'streaks', // ws-participant
}
const ALL_FEATURES: FeatureId[] = ['avatars', 'daily-challenge', 'surprise-button', 'bonus', 'flash', 'quiz', 'achievements', 'milestones', 'prizes', 'raffle-tickets', 'wheel', 'draw', 'hall-of-fame', 'group-alerts', 'announcements', 'goals', 'streak']
export const featureModule = (id: FeatureId) => MODULE_OF[id] ?? null
export function featuresFromModules(mods: unknown): FeatureState[] {
  const m = (mods && typeof mods === 'object' ? mods : {}) as J
  return ALL_FEATURES.map((id) => {
    const key = MODULE_OF[id]
    return { id, enabled: key ? m[key] === true : false, legalApproved: id === 'raffle-tickets' || id === 'draw' || id === 'wheel' ? false : undefined, available: !!key }
  })
}

function competitionFrom(mods: J, groups: number): Competition {
  const g = mods.group_leaderboard === true && groups >= 2, p = mods.individual_leaderboard === true
  return g && p ? 'both' : g ? 'group' : p ? 'personal' : 'none'
}

/** Public projection: the shared CDN snapshot v2. Carries no private field and no plan details. */
export function fromSnapshotV2(d: J): { campaign: Campaign; snapshot: Snapshot; features: FeatureState[] } {
  const c = (d.campaign ?? {}) as J
  const totals = (d.totals ?? {}) as J
  const mods = (d.modules ?? {}) as J
  const rawGroups = Array.isArray(d.groups) ? (d.groups as J[]) : []
  const tasks = (Array.isArray(d.missions) ? (d.missions as J[]) : []).map(taskFromMission)
  const start = str(c.starts_at), end = str(c.end_at)
  const hours = start && end ? Math.max(1, Math.round((Date.parse(end) - Date.parse(start)) / 3_600_000)) : 0
  const generatedAt = Date.parse(str(d.generated_at))
  const campaign: Campaign = {
    id: str(c.id), slug: str(d.slug), name: str(c.name), orgKind: (ORGS as string[]).includes(str(c.org_kind)) ? (c.org_kind as OrgKind) : 'other',
    levels: Array.isArray(c.levels) && (c.levels as Level[]).length ? normalizeLevels(c.levels as Level[]) : undefined,
    personalGoal: typeof c.personal_goal_enabled === 'boolean' ? c.personal_goal_enabled : undefined,
    doubleHour: doubleHourFrom(c.double_hour),
    ...(typeof c.has_quiz === 'boolean' ? { hasQuiz: c.has_quiz } : {}),
    template: templateFromServer(c.theme_key), description: str(c.description), taskKinds: [...new Set(tasks.map((t) => t.kind))], tasks,
    goal: typeof c.goal === 'number' && mods.goal_progress === true ? { label: str(c.goal_unit) || 'מעשים טובים', target: c.goal } : undefined,
    groups: groupsFrom(rawGroups), competition: competitionFrom(mods, rawGroups.length), startsAt: start, durationHours: hours,
    state: stateFromServer(c.status),
    // Public view: only the dates are known. Plan and limits are private and not shown.
    entitlement: { plan: 'free', maxParticipants: 0, hours, activatedAt: start || undefined, expiresAt: end || undefined },
    privacy: (['full', 'initials', 'hidden'] as const).find((p) => p === c.name_privacy) ?? 'hidden',
    coverUrl: str(c.cover_url) || undefined, logoUrl: str(c.logo_url) || undefined,
    createdAt: start, demo: false, source: 'public',
    ...storyFields(d.story),
    ...publicModuleFields(c),
  }
  const snapshot: Snapshot = {
    campaignId: campaign.id,
    generatedAt: Number.isFinite(generatedAt) ? generatedAt : 0,
    participants: num(totals.participants),
    approvedPoints: num(totals.points),
    approvedReports: num(totals.approved_reports),
    goalValue: typeof totals.goal_impact === 'number' ? totals.goal_impact : undefined,
    groups: rawGroups.map((g) => ({ id: str(g.id), points: num(g.points), ...(typeof g.participants === 'number' ? { members: g.participants } : {}) })),
    people: (Array.isArray(d.people) ? (d.people as J[]) : []).map((p) => ({ name: str(p.name), groupId: str(p.group_id) || undefined, points: num(p.points) })).sort((a, b) => b.points - a.points), // the server groups them by group
    feed: (Array.isArray(d.feed) ? (d.feed as J[]) : []).map((f, i) => ({ id: `${str(f.minute)}:${i}`, name: str(f.name) || 'משתתף/ת', groupId: str(f.group_id) || undefined, task: str(f.mission), points: num(f.points), at: Date.parse(str(f.minute)) })),
    demo: false,
  }
  return { campaign, snapshot, features: featuresFromModules(mods) }
}

/**
 * Wizard input → R35 creation draft (gm_create_campaign_s39 envelope).
 * Approval per task: AUTO only when this deployment accepted R39 (server auto-approval); otherwise MANUAL.
 */
export function draftFromInput(input: CampaignInput, opts: { autoApproval?: boolean } = {}) {
  const comp = input.competition
  const groups = comp === 'group' || comp === 'both' ? input.groups.filter((g) => g.name.trim()).map((g) => ({ name: g.name.trim(), color: g.color })) : []
  const tasks = (input.tasks ?? []).filter((t) => t.active).slice(0, 12).map((t) => ({
    kind: t.kind, title: t.title.trim().slice(0, 120), description: (t.description ?? '').trim().slice(0, 400), points: Math.max(0, Math.min(100000, Math.round(t.points))),
    repeat: t.repeat, ...(t.repeat === 'daily' ? { daily_limit: Math.max(1, Math.min(50, t.dailyLimit ?? 1)) } : {}), approval: opts.autoApproval && t.approval === 'auto' ? 'AUTO' : 'MANUAL', special: !!t.special,
    ...(t.scheduledFrom ? { scheduled_from: new Date(t.scheduledFrom).toISOString() } : {}),
  }))
  const hours = [24, 48, 72].includes(input.durationHours) ? input.durationHours : 72
  // Campaign days are Israel days: the start instant's day there, and today there (not the UTC day).
  const today = localDay()
  const startDay = input.startsAt ? localDay(input.startsAt) || today : today
  return {
    name: input.name.trim(), org_kind: input.orgKind, competition: comp, theme_key: input.template, duration_hours: hours,
    start_mode: startDay <= today ? 'now' : startDay,
    goal: input.goal ? { label: input.goal.label.trim().slice(0, 60), target: Math.round(input.goal.target) } : null,
    groups, tasks, description: input.description.trim().slice(0, 600), name_privacy: input.privacy ?? 'hidden',
  }
}

/** Canonical JSON (sorted keys) so a retried draft is byte-identical to the first attempt. */
export function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`
  if (v && typeof v === 'object') return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonical((v as J)[k])}`).join(',')}}`
  return JSON.stringify(v)
}

/** R21 results ACK (already validated by the vendored client) → UI view. */
export function resultsFromServer(x: J): import('../contracts').ResultsView {
  const snap = (x.snapshot ?? null) as J | null
  const cert = (x.certificate ?? null) as J | null
  return {
    eligible: x.eligible === true,
    pending: snap ? num(snap.pending) : 0,
    approved: snap ? num(snap.approved) : 0,
    participants: snap ? num(snap.participants) : 0,
    points: snap ? Number(snap.points) || 0 : 0,
    groups: snap && Array.isArray(snap.groups) ? (snap.groups as J[]).map((g) => ({ id: str(g.id), name: str(g.name), points: num(g.points), participants: num(g.participants) })) : [],
    leaders: snap && Array.isArray(snap.group_score_leaders) ? (snap.group_score_leaders as string[]) : [],
    version: num(x.version),
    digest: typeof x.digest === 'string' ? x.digest : null,
    certificate: cert ? { version: num(cert.version), digest: str(cert.digest), approvedAt: str(cert.approved_at) } : null,
    currentMatches: x.current_matches_certificate === true,
  }
}
