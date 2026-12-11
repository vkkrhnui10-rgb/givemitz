/**
 * DEMO ops (R58 stand-in): analytics computed from this browser's demo store, automations kept in this browser,
 * organization view over the demo campaigns. Everything is labelled demo. The example campaign ("demo") gets a fixed,
 * clearly-labelled example dataset so its charts are not empty; it is never mixed with a live campaign.
 * The same rules as the server: one aggregate over ALL reports (no sample), Asia/Jerusalem days and hours,
 * bonuses through the demo adapter's own correction path, double hour through its own R49 stand-in, drafts only.
 */
import { demoBoxes } from './demoBoxes' // ws-glue
import { demoBoxStats } from '../features/glue/boxStatsData' // ws-glue
import type { Campaign, Report } from '../domain/app'
import type { ParticipantRow } from './contracts'
import { RejectedError } from './contracts'
import { demoAdapter } from './demoAdapter'
import type { ActionKind, Analytics, Automations, Draft, OpsApi, OrgGoal, ParticipantPage, ParticipantQuery, ParticipantStat, Rule, RuleInput, RunRow, TriggerKind } from './ops'
import { ruleInputError } from './ops'

export const TZ = 'Asia/Jerusalem'
const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23', weekday: 'short' })
const DOW: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }
/** Campaign-local (Jerusalem) date, hour and weekday of an instant. */
export function local(ts: number): { date: string; hour: number; dow: number } {
  const p = Object.fromEntries(fmt.formatToParts(new Date(ts)).map((x) => [x.type, x.value]))
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) % 24, dow: DOW[p.weekday] ?? 0 }
}
const addDays = (date: string, n: number) => { const d = new Date(`${date}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }

interface Person { profileId: string; alias: string; groupId: string | null; joinedAt: number }

/** One pass over every report of the campaign. Pure: the demo store and the tests call it. */
export function computeAnalytics(c: Campaign, reports: Report[], people: Person[], o: { now?: number; days?: number; groupId?: string | null; demo?: boolean } = {}): Analytics {
  const now = o.now ?? Date.now(), g = o.groupId ?? null
  const scoped = people.filter((p) => !g || p.groupId === g)
  const ids = new Set(scoped.map((p) => p.profileId))
  const all = reports.filter((r) => ids.has(r.profileId))
  const rs = all.filter((r) => r.taskId !== 'bonus' && ['pending', 'approved', 'rejected'].includes(r.status))
  const points = new Map<string, number>()
  for (const r of all) if (r.status === 'approved') points.set(r.profileId, (points.get(r.profileId) ?? 0) + r.points)
  const start = Date.parse(c.entitlement.activatedAt ?? c.startsAt), end = c.entitlement.expiresAt ? Date.parse(c.entitlement.expiresAt) : start + c.durationHours * 36e5
  const days = Math.min(Math.max(o.days ?? 31, 7), 92)
  const dTo = local(Math.min(now, end)).date
  let dFrom = addDays(dTo, -(days - 1)); const s0 = local(start).date; if (s0 > dFrom) dFrom = s0 > dTo ? dTo : s0
  const counted = rs.filter((r) => r.status !== 'rejected')
  const firstDay = new Map<string, string>(), lastAt = new Map<string, number>()
  for (const r of counted) { const d = local(r.createdAt).date; if (!firstDay.has(r.profileId) || d < firstDay.get(r.profileId)!) firstDay.set(r.profileId, d); lastAt.set(r.profileId, Math.max(lastAt.get(r.profileId) ?? 0, r.createdAt)) }
  const byDay: Analytics['byDay'] = []
  for (let d = dFrom; d <= dTo; d = addDays(d, 1)) {
    const x = rs.filter((r) => local(r.createdAt).date === d)
    const active = new Set(x.filter((r) => r.status !== 'rejected').map((r) => r.profileId))
    const fresh = [...firstDay.values()].filter((v) => v === d).length
    byDay.push({ date: d, reports: x.length, approved: x.filter((r) => r.status === 'approved').length, rejected: x.filter((r) => r.status === 'rejected').length, pending: x.filter((r) => r.status === 'pending').length, active: active.size, new: fresh, returning: Math.max(active.size - fresh, 0) })
  }
  const byHour = Array.from({ length: 24 }, (_, hour) => { const x = rs.filter((r) => local(r.createdAt).hour === hour); return { hour, reports: x.length, approved: x.filter((r) => r.status === 'approved').length } })
  const byWeekday = Array.from({ length: 7 }, (_, dow) => ({ dow, reports: rs.filter((r) => local(r.createdAt).dow === dow).length }))
  const groupOf = new Map(scoped.map((p) => [p.profileId, p.groupId]))
  const groups = c.groups.filter((x) => !g || x.id === g).map((x) => {
    const mem = scoped.filter((p) => p.groupId === x.id), gr = rs.filter((r) => groupOf.get(r.profileId) === x.id)
    return { id: x.id, name: x.name, color: x.color, participants: mem.length, active: new Set(gr.filter((r) => r.status !== 'rejected').map((r) => r.profileId)).size, reports: gr.length, approved: gr.filter((r) => r.status === 'approved').length, points: mem.reduce((s, p) => s + (points.get(p.profileId) ?? 0), 0) }
  }).sort((a, b) => b.points - a.points || a.name.localeCompare(b.name))
  const tasks = c.tasks.map((t) => { const x = rs.filter((r) => r.taskId === t.id); return { id: t.id, title: t.title, kind: t.kind, active: t.active, reports: x.length, approved: x.filter((r) => r.status === 'approved').length, rejected: x.filter((r) => r.status === 'rejected').length, participants: new Set(x.filter((r) => r.status !== 'rejected').map((r) => r.profileId)).size } }).sort((a, b) => b.approved - a.approved)
  const trendDays: string[] = []; for (let d = dFrom; d <= dTo; d = addDays(d, 1)) trendDays.push(d)
  const series = groups.slice(0, 8).map((x) => {
    let acc = 0; const pts: number[] = []
    const mine = all.filter((r) => r.status === 'approved' && groupOf.get(r.profileId) === x.id).map((r) => ({ d: local(r.createdAt).date, p: r.points }))
    acc = mine.filter((m) => m.d < dFrom).reduce((s, m) => s + m.p, 0)
    for (const d of trendDays) { acc += mine.filter((m) => m.d === d).reduce((s, m) => s + m.p, 0); pts.push(acc) }
    return { groupId: x.id, name: x.name, color: x.color, points: pts }
  }).sort((a, b) => a.name.localeCompare(b.name))
  const total = [...points.values()].reduce((s, v) => s + v, 0)
  const progress = c.goal ? rs.filter((r) => r.status === 'approved').length : null
  return {
    available: true, demo: o.demo ?? true, timezone: TZ, scope: { role: g ? 'guide' : 'owner', groupId: g },
    startsAt: new Date(start).toISOString(), endsAt: new Date(end).toISOString(),
    totals: { participants: scoped.length, activeParticipants: firstDay.size, reports: rs.length, pending: rs.filter((r) => r.status === 'pending').length, approved: rs.filter((r) => r.status === 'approved').length, rejected: rs.filter((r) => r.status === 'rejected').length, points: total, lastReportAt: counted.length ? new Date(Math.max(...counted.map((r) => r.createdAt))).toISOString() : null, dormantParticipants: [...lastAt.values()].filter((t) => t < now - 72 * 36e5).length },
    goal: { unit: c.goal?.label ?? null, amount: c.goal?.target ?? null, progress, scope: g ? 'group' : 'campaign' },
    impact: c.goal ? [{ unit: c.goal.label, amount: progress ?? 0 }] : [],
    byDay, byHour, byWeekday, groups, tasks, trend: { days: trendDays, series },
    shop: { enabled: false, orders: 0, reserved: 0, fulfilled: 0, cancelled: 0, pointsSpent: 0, buyers: 0, topItems: [] },
    extensions: { boxes: null }, generatedAt: new Date(now).toISOString(),
  }
}

/** Participant page from the same pass (server: gm_r58_participants). */
export function pageOf(reports: Report[], people: Person[], q: ParticipantQuery, now = Date.now()): ParticipantPage {
  const rows: Omit<ParticipantStat, 'rank'>[] = people.filter((p) => (!q.groupId || p.groupId === q.groupId) && (!q.q || p.alias.toLowerCase().includes(q.q.toLowerCase()))).map((p) => {
    const mine = reports.filter((r) => r.profileId === p.profileId), real = mine.filter((r) => r.taskId !== 'bonus'), counted = real.filter((r) => r.status !== 'rejected')
    const last = counted.length ? Math.max(...counted.map((r) => r.createdAt)) : null, first = counted.length ? Math.min(...counted.map((r) => r.createdAt)) : null
    return { profileId: p.profileId, alias: p.alias, groupId: p.groupId, points: mine.filter((r) => r.status === 'approved').reduce((s, r) => s + r.points, 0), reports: counted.length, approved: real.filter((r) => r.status === 'approved').length, rejected: real.filter((r) => r.status === 'rejected').length, pending: real.filter((r) => r.status === 'pending').length, lastAt: last ? new Date(last).toISOString() : null, firstAt: first ? new Date(first).toISOString() : null, joinedAt: new Date(p.joinedAt).toISOString() }
  })
  const f = q.filter ?? 'all'
  const kept = rows.filter((r) => f === 'all' || (f === 'active' && r.lastAt) || (f === 'inactive' && !r.lastAt) || (f === 'dormant' && r.lastAt && Date.parse(r.lastAt) < now - 72 * 36e5))
  const s = q.sort ?? 'points'
  kept.sort((a, b) => s === 'points' ? b.points - a.points : s === 'reports' ? b.reports - a.reports : s === 'last' ? (Date.parse(b.lastAt ?? '0') || 0) - (Date.parse(a.lastAt ?? '0') || 0) : a.alias.localeCompare(b.alias, 'he'))
  const off = q.offset ?? 0, lim = Math.min(q.limit ?? 50, 500)
  return { rows: kept.slice(off, off + lim).map((r, i) => ({ ...r, rank: off + i + 1 })), total: kept.length, nextOffset: off + lim < kept.length ? off + lim : null }
}

// ---------------------------------------------------------------- example dataset for the example campaign only
function rng(seed: number) { return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 } }
const NAMES = ['נועה', 'איתי', 'תמר', 'יונתן', 'מיכל', 'אורי', 'שירה', 'דניאל', 'הדס', 'אביב', 'רוני', 'עידו', 'יעל', 'נדב', 'ליה', 'עמית']
export function exampleData(c: Campaign, now = Date.now()): { reports: Report[]; people: Person[] } {
  const r = rng(58), people: Person[] = [], reports: Report[] = []
  const start = Date.parse(c.entitlement.activatedAt ?? c.startsAt)
  for (let i = 0; i < 46; i++) {
    const g = c.groups[i % Math.max(c.groups.length, 1)]
    const p: Person = { profileId: `ex${i}`, alias: `${NAMES[i % NAMES.length]} ${String.fromCharCode(1488 + (i % 22))}׳`, groupId: g?.id ?? null, joinedAt: start + r() * Math.max(now - start, 1) * 0.6 }
    people.push(p)
    const n = i % 9 === 8 ? 0 : 1 + Math.floor(r() * 9)
    for (let k = 0; k < n; k++) {
      const t = c.tasks[Math.floor(r() * c.tasks.length)], at = p.joinedAt + r() * Math.max(now - p.joinedAt, 1)
      const st = r() < 0.86 ? 'approved' : r() < 0.6 ? 'pending' : 'rejected'
      reports.push({ id: `ex${i}-${k}`, campaignId: c.id, taskId: t.id, taskTitle: t.title, profileId: p.profileId, profileName: p.alias, groupId: p.groupId ?? undefined, createdAt: at, status: st, points: t.points })
    }
  }
  return { reports, people }
}

async function dataOf(cid: string) {
  const c = await demoAdapter.campaigns.get(cid)
  if (!c) throw new RejectedError('OPS_NOT_FOUND')
  const [reports, rows] = await Promise.all([demoAdapter.reports.list(cid), demoAdapter.participants(cid)])
  const people: Person[] = rows.map((x: ParticipantRow) => ({ profileId: x.profileId, alias: x.name, groupId: x.groupId ?? null, joinedAt: x.lastAt ?? Date.parse(c.createdAt) }))
  if (cid === 'demo') { const ex = exampleData(c); return { c, reports: [...ex.reports, ...reports], people: [...ex.people, ...people] } }
  return { c, reports, people }
}

// ---------------------------------------------------------------- automations kept in this browser
const KEY = 'givemitz:ops:v1'
type Item = { ruleId: string; key: string; kind: 'fire' | 'watch'; dueAt: string; status: 'due' | 'done' | 'skipped' | 'failed' | 'cancelled'; subject?: string; state?: Record<string, unknown> }
type Store = { rules: Record<string, Rule[]>; queue: Record<string, Item[]>; runs: Record<string, RunRow[]>; drafts: Record<string, Draft[]>; seen: Record<string, string[]>; goals: OrgGoal[]; transfers: Record<string, { email: string; expiresAt: string }> }
const blank = (): Store => ({ rules: {}, queue: {}, runs: {}, drafts: {}, seen: {}, goals: [], transfers: {} })
function load(): Store { try { return { ...blank(), ...JSON.parse(localStorage.getItem(KEY) ?? '{}') } } catch { return blank() } }
function save(s: Store) { try { localStorage.setItem(KEY, JSON.stringify(s)) } catch { /* ignore */ } }
const iso = (t: number) => new Date(t).toISOString()

/** Next weekly occurrence of HH:MM on the given Jerusalem weekdays, after `after`. */
export function nextWeekly(weekdays: number[], time: string, after: number): number | null {
  const [hh, mm] = time.split(':').map(Number)
  for (let i = 0; i <= 8; i++) {
    const day = addDays(local(after).date, i)
    if (!weekdays.includes(local(Date.parse(`${day}T12:00:00Z`)).dow)) continue
    // find the UTC instant whose Jerusalem wall time is day HH:MM (offset is +2 or +3)
    for (const off of [2, 3]) {
      const t = Date.parse(`${day}T${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:00Z`) - off * 36e5
      const l = local(t); if (l.date === day && l.hour === hh && t > after) return t
    }
  }
  return null
}

function schedule(s: Store, c: Campaign, ru: Rule, now = Date.now()) {
  const q = (s.queue[c.id] ??= [])
  for (const it of q) if (it.ruleId === ru.id && it.status === 'due' && /^(start|end|at|day|watch):/.test(it.key)) it.status = 'cancelled'
  if (!ru.active) return
  const start = Date.parse(c.entitlement.activatedAt ?? c.startsAt), end = c.entitlement.expiresAt ? Date.parse(c.entitlement.expiresAt) : start + c.durationHours * 36e5
  const tp = ru.triggerParams
  let at: number | null = null, key = ''
  if (ru.trigger === 'campaign_start' && c.state !== 'draft') { at = start + Number(tp.after_minutes ?? 0) * 6e4; key = `start:${c.id}` }
  else if (ru.trigger === 'campaign_end' && c.state !== 'draft') { at = end - Number(tp.before_minutes ?? 0) * 6e4; key = `end:${c.id}` }
  else if (ru.trigger === 'specific_time') { at = Date.parse(String(tp.at)); key = `at:${tp.at}` }
  else if (ru.trigger === 'specific_day' && c.state === 'active') { const n = nextWeekly(tp.weekdays as number[], String(tp.time), Math.max(now, start) - 1000); if (n && n < end) { at = n; key = `day:${local(n).date}` } }
  else if (['goal_reached', 'new_record', 'activity_drop', 'ranking_change'].includes(ru.trigger)) { at = now; key = `watch:${ru.version}` }
  if (at === null || !key || at < now - 6e4) return
  const old = q.find((x) => x.ruleId === ru.id && x.key === key)
  if (old) { if (old.status === 'due' || old.status === 'cancelled') { old.status = 'due'; old.dueAt = iso(at) } }
  else q.push({ ruleId: ru.id, key, kind: key.startsWith('watch:') ? 'watch' : 'fire', dueAt: iso(at), status: 'due' })
}

const fill = (t: string, f: Record<string, string | number>) => t.replace(/\{(קמפיין|משתתפים|דיווחים|קבוצה_מובילה|יעד|ימים)\}/g, (_, k: string) => String(f[k] ?? ''))

async function act(s: Store, c: Campaign, ru: Rule, it: Item): Promise<{ status: RunRow['status']; code: string }> {
  const a = await analyticsOf(c.id)
  const leader = a.groups[0]?.points ? a.groups[0].name : ''
  const facts: Record<string, string | number> = { קמפיין: c.name, משתתפים: a.totals.participants, דיווחים: a.totals.approved, קבוצה_מובילה: leader, יעד: a.goal.amount ? `${Math.floor(100 * (a.goal.progress ?? 0) / a.goal.amount)}%` : '', ימים: c.entitlement.expiresAt ? Math.max(0, Math.ceil((Date.parse(c.entitlement.expiresAt) - Date.now()) / 864e5)) : '' }
  const draft = (kind: Draft['kind'], body: string, data: Record<string, unknown> = {}) => { (s.drafts[c.id] ??= []).unshift({ id: crypto.randomUUID(), kind, title: ru.name, body, data: { facts, ...data }, at: iso(Date.now()) }); return { status: 'done' as const, code: 'DRAFT_READY' } }
  if (ru.action === 'prepare_whatsapp') return draft('whatsapp', fill(String(ru.actionParams.template || 'עדכון מ{קמפיין}: כבר {משתתפים} משתתפים ו-{דיווחים} מעשים טובים! מצטרפים כאן: {קישור}'), facts))
  if (ru.action === 'prepare_flyer') return draft('flyer', String(ru.actionParams.note || 'פלייר עדכון'))
  if (ru.action === 'prepare_certificates') { const dd = await dataOf(c.id); const top = pageOf(dd.reports, dd.people, { sort: 'points', limit: Number(ru.actionParams.top ?? 10) }); return draft('certificates', 'תעודות למצטיינים', { people: top.rows.filter((x) => x.points > 0).map((x) => ({ alias: x.alias, group: c.groups.find((g) => g.id === x.groupId)?.name ?? null, points: x.points })) }) }
  if (c.state !== 'active') return { status: 'skipped', code: 'CAMPAIGN_NOT_ACTIVE' }
  switch (ru.action) {
    case 'grant_bonus': if (!it.subject) return { status: 'skipped', code: 'NOT_ALLOWED' }; await demoAdapter.profiles.adjust(c.id, it.subject, Number(ru.actionParams.points), `אוטומציה: ${ru.name}`); return { status: 'done', code: 'BONUS_GRANTED' }
    case 'grant_box': { // ws-glue: the demo boxes store, same rules as R56 (manual grant, fixed content)
      if (!it.subject) return { status: 'skipped', code: 'NOT_ALLOWED' }
      if (!ru.actionParams.box_id) return { status: 'skipped', code: 'BOX_NOT_SET' }
      try { await demoBoxes.grant(c.id, String(ru.actionParams.box_id), it.subject); return { status: 'done', code: 'BOX_GRANTED' } } catch { return { status: 'skipped', code: 'BOX_UNAVAILABLE' } }
    }
    case 'double_hour': try { await demoAdapter.campaigns.doubleHour(c.id, 'start'); return { status: 'done', code: 'DOUBLE_HOUR_STARTED' } } catch { return { status: 'skipped', code: 'CONFLICT' } }
    case 'open_challenge': return { status: 'done', code: 'CHALLENGE_OPENED' }
    case 'open_task': { const t = c.tasks.find((x) => x.id === ru.actionParams.mission_id); if (!t) return { status: 'skipped', code: 'TASK_MISSING' }; if (t.active) return { status: 'done', code: 'ALREADY_OPEN' }; await demoAdapter.campaigns.update(c.id, { tasks: c.tasks.map((x) => x.id === t.id ? { ...x, active: true } : x) }); return { status: 'done', code: 'TASK_OPENED' } }
    case 'show_banner': case 'publish_message': await demoAdapter.campaigns.update(c.id, { announcement: fill(String(ru.actionParams.text), facts) }); return { status: 'done', code: 'MESSAGE_PUBLISHED' }
  }
  return { status: 'skipped', code: 'UNKNOWN_ACTION' }
}

/** The demo "tick" for one campaign: event checks (joins, tasks, levels), watches, then due items. Exactly once per key. */
async function tick(cid: string, via: RunRow['via']): Promise<{ processed: number; done: number }> {
  const s = load(), c = await demoAdapter.campaigns.get(cid)
  if (!c) throw new RejectedError('OPS_NOT_FOUND')
  const rules = (s.rules[cid] ?? []).filter((r) => r.active)
  const q = (s.queue[cid] ??= []), now = Date.now()
  const add = (ru: Rule, key: string, subject?: string) => { if (!q.some((x) => x.ruleId === ru.id && x.key === key)) q.push({ ruleId: ru.id, key, kind: 'fire', dueAt: iso(now), status: 'due', subject }) }
  if (rules.some((r) => ['participant_joined', 'task_completed', 'level_reached'].includes(r.trigger))) {
    const { reports, people } = await dataOf(cid)
    for (const ru of rules) {
      const since = Date.parse(ru.createdAt)
      if (ru.trigger === 'participant_joined') for (const p of people) { if (!p.profileId.startsWith('ex') && p.joinedAt >= since) add(ru, `join:${p.profileId}`, p.profileId) }
      if (ru.trigger === 'task_completed') for (const r of reports) if (r.status === 'approved' && r.taskId !== 'bonus' && r.createdAt >= since && !r.profileId.startsWith('ex') && (!ru.triggerParams.mission_id || ru.triggerParams.mission_id === r.taskId)) add(ru, `task:${r.profileId}`, r.profileId)
      if (ru.trigger === 'level_reached' && c.levels) { const at = c.levels[Number(ru.triggerParams.level)]?.at ?? Infinity; const pts = new Map<string, number>(); for (const r of reports) if (r.status === 'approved') pts.set(r.profileId, (pts.get(r.profileId) ?? 0) + r.points); for (const [p, v] of pts) if (v >= at && !p.startsWith('ex')) add(ru, `level:${p}`, p) }
    }
  }
  let processed = 0, done = 0
  for (const it of q.filter((x) => x.status === 'due' && Date.parse(x.dueAt) <= now).slice(0, 20)) {
    const ru = (s.rules[cid] ?? []).find((r) => r.id === it.ruleId)
    if (!ru || !ru.active) { it.status = 'cancelled'; continue }
    processed++
    if (it.kind === 'watch') {
      const a = await analyticsOf(cid), st = (it.state ??= {})
      if (ru.trigger === 'goal_reached' && a.goal.amount && (a.goal.progress ?? 0) * 100 >= a.goal.amount * Number(ru.triggerParams.percent ?? 100)) { add(ru, `goal:${ru.triggerParams.percent ?? 100}`); it.status = 'done' }
      else if (ru.trigger === 'ranking_change') { const lead = a.groups[0]?.points && a.groups[0].points > (a.groups[1]?.points ?? -1) ? a.groups[0].id : null; if (lead && st.leader && st.leader !== lead) { st.changes = Number(st.changes ?? 0) + 1; add(ru, `leader:${st.changes}`) } if (lead) st.leader = lead; it.dueAt = iso(now + 10 * 6e4) }
      else if (ru.trigger === 'new_record') { const today = a.byDay[a.byDay.length - 1]; const best = Math.max(0, ...a.byDay.slice(0, -1).map((d) => d.reports)); if (today && today.reports >= 5 && today.reports > best) add(ru, `record:${today.date}`); it.dueAt = iso(now + 15 * 6e4) }
      else it.dueAt = iso(nextWeekly([0, 1, 2, 3, 4, 5, 6], '20:00', now) ?? now + 864e5)
      continue
    }
    const out = await act(s, c, ru, it).catch(() => ({ status: 'failed' as const, code: 'ACTION_FAILED' }))
    it.status = out.status === 'failed' ? 'failed' : out.status
    ;(s.runs[cid] ??= []).unshift({ id: crypto.randomUUID(), ruleId: ru.id, ruleName: ru.name, key: it.key, trigger: ru.trigger, action: ru.action, status: out.status, code: out.code, via, at: iso(Date.now()) })
    if (out.status === 'done') { done++; ru.firedCount++; ru.lastFiredAt = iso(Date.now()) }
    if (ru.trigger === 'specific_day') schedule(s, c, ru, Date.parse(it.dueAt) + 1000)
  }
  s.runs[cid] = (s.runs[cid] ?? []).slice(0, 50)
  save(s)
  return { processed, done }
}

async function analyticsOf(cid: string, days?: number) {
  const { c, reports, people } = await dataOf(cid)
  const a = computeAnalytics(c, reports, people, { days, demo: true })
  // ws-glue: the boxes counters, as R61 fills R58's extension point on the server
  try { a.extensions = { ...a.extensions, boxes: await demoBoxStats(cid) } } catch { /* no boxes store: nothing to show */ }
  return a
}

export const demoOps: OpsApi = {
  mode: 'demo',
  analytics: (cid, days) => analyticsOf(cid, days),
  async participants(cid, q) { const { reports, people } = await dataOf(cid); return pageOf(reports, people, q) },
  automations: {
    async read(cid): Promise<Automations> {
      const s = load(), c = await demoAdapter.campaigns.get(cid)
      return { demo: true, role: 'owner', timezone: TZ, rules: s.rules[cid] ?? [], upcoming: (s.queue[cid] ?? []).filter((x) => x.status === 'due').sort((a, b) => a.dueAt.localeCompare(b.dueAt)).map((x) => ({ ruleId: x.ruleId, key: x.key, kind: x.kind, dueAt: x.dueAt })), runs: s.runs[cid] ?? [], drafts: s.drafts[cid] ?? [], doubleHour: { used: 0, max: 5 }, caps: { grantBox: true, ownerActions: true, levels: c?.levels?.length ?? 0, goal: !!c?.goal, groups: !!c?.groups.length }, schedulerAt: null }
    },
    async save(cid, op, input) {
      const s = load(), c = await demoAdapter.campaigns.get(cid)
      if (!c) throw new RejectedError('OPS_NOT_FOUND')
      const list = (s.rules[cid] ??= [])
      let ru = input.id ? list.find((r) => r.id === input.id) : undefined
      if (input.id && !ru) throw new RejectedError('OPS_NOT_FOUND')
      if (ru && ru.version !== input.version) throw new RejectedError('OPS_VERSION_CONFLICT')
      if (op === 'save') {
        const r = input as RuleInput, err = ruleInputError(r)
        if (err) throw new RejectedError('INVALID_INPUT', err)
        if (!ru) { if (list.length >= 30) throw new RejectedError('OPS_LIMIT'); ru = { id: crypto.randomUUID(), name: r.name.trim(), trigger: r.trigger, triggerParams: r.triggerParams, action: r.action, actionParams: r.actionParams, active: true, version: 1, firedCount: 0, lastFiredAt: null, createdAt: iso(Date.now()) }; list.push(ru) }
        else Object.assign(ru, { name: r.name.trim(), trigger: r.trigger, triggerParams: r.triggerParams, action: r.action, actionParams: r.actionParams, version: ru.version + 1 })
      } else if (ru) {
        if (op === 'archive') { s.rules[cid] = list.filter((x) => x.id !== ru!.id); ru = { ...ru, active: false, version: ru.version + 1 } }
        else Object.assign(ru, { active: op === 'resume', version: ru.version + 1 })
        if (op !== 'resume') for (const it of s.queue[cid] ?? []) if (it.ruleId === ru.id && it.status === 'due') it.status = 'cancelled'
      }
      schedule(s, c, ru!)
      save(s); return { ...ru! }
    },
    async fire(cid, ruleId, requestId) {
      const s = load(), ru = (s.rules[cid] ?? []).find((r) => r.id === ruleId)
      if (!ru || ru.trigger !== 'special_event') throw new RejectedError('INVALID_INPUT')
      const q = (s.queue[cid] ??= []), key = `manual:${requestId}`
      const replayed = q.some((x) => x.ruleId === ruleId && x.key === key)
      if (!replayed) q.push({ ruleId, key, kind: 'fire', dueAt: iso(Date.now()), status: 'due' })
      save(s); await tick(cid, 'manual')
      const run = (load().runs[cid] ?? []).find((x) => x.key === key)
      return { status: run?.status ?? 'due', code: run?.code ?? null, replayed }
    },
    runDue: (cid) => tick(cid, 'manual'),
    async dismissDraft(cid, id) { const s = load(); s.drafts[cid] = (s.drafts[cid] ?? []).filter((d) => d.id !== id); save(s) },
  },
  org: {
    async overview() {
      const list = await demoAdapter.campaigns.list(), s = load()
      const campaigns = await Promise.all(list.map(async (c) => { const a = await analyticsOf(c.id).catch(() => null); return { id: c.id, name: c.name, slug: c.slug, status: c.state, startsAt: c.entitlement.activatedAt ?? null, endsAt: c.entitlement.expiresAt ?? null, goal: { unit: c.goal?.label ?? null, amount: c.goal?.target ?? null, progress: a?.goal.progress ?? null }, totals: a?.totals ?? null } }))
      const goals = s.goals.map((g) => ({ ...g, parts: campaigns.filter((c) => g.parts.some((p) => p.campaignId === c.id)).map((c) => ({ campaignId: c.id, name: c.name, amount: c.totals?.approved ?? 0 })) }))
      return { demo: true, name: 'הארגון שלי (הדגמה)', campaigns, goals }
    },
    async saveGoal(g) {
      const s = load()
      if (!g.name.trim() || !(g.amount > 0) || !g.campaignIds.length) throw new RejectedError('INVALID_INPUT')
      const parts = g.campaignIds.map((id) => ({ campaignId: id, name: '', amount: 0 }))
      if (g.id) { const x = s.goals.find((y) => y.id === g.id); if (!x) throw new RejectedError('OPS_NOT_FOUND'); if (x.version !== g.version) throw new RejectedError('OPS_VERSION_CONFLICT'); Object.assign(x, { name: g.name, unit: g.unit, amount: g.amount, parts, version: x.version + 1 }) }
      else { if (s.goals.length >= 10) throw new RejectedError('OPS_LIMIT'); s.goals.push({ id: crypto.randomUUID(), name: g.name, unit: g.unit, amount: g.amount, version: 1, parts }) }
      save(s)
    },
    async removeGoal(id) { const s = load(); s.goals = s.goals.filter((g) => g.id !== id); save(s) },
    async transferStatus(cid) { return { pending: load().transfers[cid] ?? null, blocked: null, pausedStaff: [] } },
    async startTransfer(cid, email, confirmName) {
      const c = await demoAdapter.campaigns.get(cid)
      if (!c || confirmName !== c.name) throw new RejectedError('INVALID_INPUT')
      if (c.entitlement.plan === 'free' || c.id === 'demo') throw new RejectedError('OPS_CONFLICT')
      const s = load(); if (s.transfers[cid]) throw new RejectedError('OPS_CONFLICT')
      const expiresAt = iso(Date.now() + 72 * 36e5); s.transfers[cid] = { email: email.trim().toLowerCase(), expiresAt }; save(s)
      const b = new Uint8Array(32); crypto.getRandomValues(b)
      return { token: btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''), expiresAt }
    },
    async cancelTransfer(cid) { const s = load(); delete s.transfers[cid]; save(s) },
    // The demo has one account: an ownership transfer can be prepared and cancelled, never completed.
    async acceptTransfer() { throw new RejectedError('DEMO_SINGLE_ACCOUNT') },
    async declineTransfer() { throw new RejectedError('DEMO_SINGLE_ACCOUNT') },
    // One account: no transfer ever completes here, so there are no paused staff and no handed-over receipts.
    async decideStaff() { throw new RejectedError('DEMO_SINGLE_ACCOUNT') },
    async pastReceipts() { return [] },
  },
}
export type { TriggerKind, ActionKind }
