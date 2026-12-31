/**
 * DEMO ADAPTER — stands in for the backend until Supabase is connected.
 * Everything it returns is flagged `demo: true`, and all of it lives in this
 * browser only. It emulates server rules (approval, entitlement, limits) so the
 * UI can be built against real states; the UI itself never computes them.
 */
import type { Campaign, CampaignState, FeatureId, FeatureState, PlanId, Profile, Report, Snapshot, Task } from '../domain/app'
import { UPGRADE_PRICE, planById } from '../config/plans'
import { RejectedError, UnavailableError } from './contracts'
import type { Account, CampaignInput, GiveMitzApi, InviteRow, ParticipantRow, PublicView, ResultsView } from './contracts'
import { NetworkError } from './contracts'
import branchPhoto from '../assets/img/ariel-photo.jpg'
import { readLocalGoal, validGoal, writeLocalGoal } from '../lib/goal'
import { lazyApi } from './lazyApi' // ws-infra: the demo studio (and the studio model it validates with) loads on first use
import type { StudioApi } from './contracts'
import type { GeneratorApi } from './generator' // ---- ws-generator ---- (ws-infra: demo generator loads on first use)
// ---- ws-participant ----
import { demoProofPolicy, demoProofs, demoRuleRefusal } from './demoParticipantKit'
import { proxy } from './routedCommerce' // ws-commerce: demo commerce/admin load on demand (not in the entry bundle)
import type { AdminApi, CommerceApi } from './commerceTypes'
import { demoHiddenTaskIds, demoTaskUnlocked } from './demoHiddenTasks' // ws-fixes: hidden bonus tasks in the demo
import { exampleData } from './demoExample'
import { todaysChallenge } from '../domain/modules'
const demoCommerceModule = () => import('./demoCommerce')

const KEY = 'givemitz:db:v1'
type DB = { account: Account | null; campaigns: Campaign[]; reports: Report[]; profiles: Record<string, Profile[]>; features: Record<string, FeatureState[]>; doubleHours?: Record<string, number>; /** when the example campaign's example data was written */ exampleAt?: number }

const wait = (ms = 250 + Math.random() * 350) => new Promise((r) => setTimeout(r, ms))
const online = () => (typeof navigator === 'undefined' ? true : navigator.onLine)
const uid = () => Math.random().toString(36).slice(2, 10)
const now = () => Date.now()

const LEGAL_LOCKED: FeatureId[] = ['raffle-tickets', 'wheel', 'draw']
const DEFAULT_FEATURES: FeatureState[] = (
  ['avatars', 'daily-challenge', 'surprise-button', 'bonus', 'flash', 'quiz', 'achievements', 'milestones', 'prizes', 'raffle-tickets', 'wheel', 'draw', 'hall-of-fame', 'group-alerts', 'announcements', 'goals', 'streak'] as FeatureId[]
).map((id) => ({ id, enabled: ['achievements', 'milestones', 'announcements', 'goals', 'daily-challenge', 'group-alerts', 'streak'].includes(id), legalApproved: LEGAL_LOCKED.includes(id) ? false : undefined }))

const DEMO_PRIZES = [
  { title: 'הפרס לקבוצה המנצחת', desc: 'ערב חגיגי עם צ׳יפס ונקניקיות' },
  { title: 'למוביל/ה האישי/ת', desc: 'ספר במתנה ותעודת הוקרה' },
  { title: 'בחצי הדרך ליעד', desc: 'פעילות הפתעה לכולם' },
]

function seed(): DB {
  const t = now()
  const tasks: Task[] = [
    { id: 'd1', kind: 'tehillim', title: 'פרק תהילים', points: 10, repeat: 'unlimited', approval: 'auto', active: true },
    { id: 'd2', kind: 'good-deed', title: 'עזרה לשכן', points: 15, repeat: 'daily', dailyLimit: 3, approval: 'auto', active: true },
    { id: 'd3', kind: 'torah', title: 'חצי שעה לימוד', points: 20, repeat: 'daily', approval: 'auto', active: true },
    { id: 'd4', kind: 'volunteer', title: 'ביקור אצל קשיש', points: 30, repeat: 'once', approval: 'manual', active: true },
    { id: 'd5', kind: 'quiz', title: 'חידת השבוע', points: 25, repeat: 'once', approval: 'auto', active: true, special: true },
    { id: 'd6', kind: 'group', title: 'הכנת כריכים לחיילים', points: 40, repeat: 'once', approval: 'manual', active: true },
  ]
  const demo: Campaign = {
    id: 'demo', slug: 'demo', name: 'סיירת עם כלביא', orgKind: 'youth', template: 'branch',
    description: 'קמפיין לדוגמה של סניף. הנתונים בעמוד הזה להמחשה בלבד.',
    taskKinds: ['tehillim', 'good-deed', 'torah', 'volunteer', 'quiz', 'group'], tasks,
    goal: { label: 'מעשים טובים', target: 300, bonus: 400 },
    groups: [{ id: 'g1', name: 'ארזים', color: 'spark' }, { id: 'g2', name: 'אלונים', color: 'sky' }, { id: 'g3', name: 'תמרים', color: 'coral' }, { id: 'g4', name: 'זיתים', color: 'sun' }],
    competition: 'both', startsAt: new Date(t - 3 * 864e5).toISOString(), durationHours: 30 * 24, state: 'active',
    entitlement: { plan: 'regular', maxParticipants: 80, hours: 720, activatedAt: new Date(t - 3 * 864e5).toISOString(), expiresAt: new Date(t + 27 * 864e5).toISOString() },
    announcement: 'מחר בשמונה בערב: פעולה מיוחדת בסניף. מי שמגיע מקבל בונוס לקבוצה!',
    prizes: DEMO_PRIZES,
    coverUrl: branchPhoto,
    createdAt: new Date(t - 5 * 864e5).toISOString(), demo: true,
  }
  return { account: null, campaigns: [demo], reports: [], profiles: {}, features: { demo: DEFAULT_FEATURES.map((f) => ({ ...f, enabled: f.enabled || ['surprise-button', 'hall-of-fame', 'flash', 'prizes'].includes(f.id) })) } }
}

function load(): DB {
  try {
    const r = localStorage.getItem(KEY)
    if (r) { const d: DB = JSON.parse(r); const demo = d.campaigns.find((c) => c.id === 'demo'); if (demo && demo.goal && (!demo.goal.bonus || demo.goal.target === 2000)) { demo.goal.target = 300; demo.goal.bonus = 400; save(d) } // the example data reaches ~200: a goal it can visibly approach
    if (demo && !demo.coverUrl) { demo.coverUrl = branchPhoto; save(d) }
    if (demo && !demo.prizes) { demo.prizes = DEMO_PRIZES; const f = d.features.demo?.find((x) => x.id === 'prizes'); if (f) f.enabled = true; save(d) }
    if (seedExample(d)) save(d)
    return d }
  } catch { /* ignore */ }
  const d = seed(); seedExample(d); save(d); return d
}
const EXAMPLE_TTL = 24 * 36e5
const isEx = (id: string) => /^ex\d/.test(id)
/** The example campaign gets its example people and reports in the store itself (refreshed daily, so "last activity" stays recent).
 *  Anything the visitor added (their own profiles and reports) is kept. Returns true when it wrote something. */
function seedExample(d: DB): boolean {
  const c = d.campaigns.find((x) => x.id === 'demo')
  if (!c || (d.exampleAt && Date.now() - d.exampleAt < EXAMPLE_TTL)) return false
  const ex = exampleData(c)
  d.profiles.demo = [...ex.people.map((p, i) => ({ id: p.profileId, name: p.alias, groupId: p.groupId ?? undefined, color: c.groups.find((g) => g.id === p.groupId)?.color ?? 'sky', restoreCode: `EX${String(i).padStart(4, '0')}` })), ...(d.profiles.demo ?? []).filter((p) => !isEx(p.id))]
  d.reports = [...d.reports.filter((r) => r.campaignId !== 'demo' || !isEx(r.id)), ...ex.reports]
  d.exampleAt = Date.now()
  return true
}
function save(d: DB) { try { localStorage.setItem(KEY, JSON.stringify(d)) } catch { /* ignore */ } }

/** server rule: entitlement ends → results view */
function settle(c: Campaign): Campaign {
  if (c.state === 'active' && c.entitlement.expiresAt && Date.parse(c.entitlement.expiresAt) < now()) return { ...c, state: 'results' }
  return c
}

function realSnapshot(c: Campaign, db: DB): Snapshot {
  const ok = db.reports.filter((r) => r.campaignId === c.id && r.status === 'approved')
  const byPerson = new Map<string, { name: string; groupId?: string; points: number }>()
  ok.forEach((r) => { const p = byPerson.get(r.profileId) ?? { name: r.profileName, groupId: r.groupId, points: 0 }; p.points += r.points; byPerson.set(r.profileId, p) })
  return {
    campaignId: c.id, generatedAt: now(), participants: (db.profiles[c.id] ?? []).length,
    approvedPoints: ok.reduce((s, r) => s + r.points, 0), approvedReports: ok.length,
    groups: c.groups.map((g) => ({ id: g.id, points: ok.filter((r) => r.groupId === g.id).reduce((s, r) => s + r.points, 0), members: (db.profiles[c.id] ?? []).filter((p) => p.groupId === g.id).length })),
    people: [...byPerson.values()].sort((a, b) => b.points - a.points).slice(0, 10),
    feed: ok.slice().sort((a, b) => b.createdAt - a.createdAt).slice(0, 12).map((r) => ({ id: r.id, name: r.profileName, groupId: r.groupId, task: c.tasks.find((x) => x.id === r.taskId)?.title ?? '', points: r.points, at: r.createdAt, tickets: c.tasks.find((x) => x.id === r.taskId)?.tickets ?? 1 })),
    demo: true,
  }
}

/** Demo team: invites kept in this browser only; accepting is not possible in the demo. */
function demoTeam(): GiveMitzApi['team'] {
  const key = (cid: string) => `givemitz:demo:team:${cid}`
  const read = (cid: string): InviteRow[] => { try { return JSON.parse(localStorage.getItem(key(cid)) ?? '[]') } catch { return [] } }
  const write = (cid: string, v: InviteRow[]) => { try { localStorage.setItem(key(cid), JSON.stringify(v)) } catch { /* ignore */ } }
  return {
    async list(cid) { return { staff: [], invites: read(cid) } },
    async invite(cid, v) {
      write(cid, [...read(cid), { id: crypto.randomUUID(), email: v.email.trim().toLowerCase(), role: v.role, groupId: v.groupId, expiresAt: new Date(Date.now() + 7 * 864e5).toISOString() }])
      return { token: Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, '0')).join('') }
    },
    async revoke() { /* demo has no staff */ },
    async cancelInvite(cid, id) { write(cid, read(cid).filter((i) => i.id !== id)) },
    async accept() { throw new UnavailableError('DEMO_TEAM') },
    async mine() { return [] },
    // The demo shows the guide screen with the sample campaign's first group: its pending reports, nothing is stored for real.
    async overview(cid) {
      const c = await demoAdapter.campaigns.get(cid)
      if (!c || !c.groups.length) throw new UnavailableError('DEMO_TEAM')
      const g = c.groups[0], [s, rs, all] = await Promise.all([demoAdapter.snapshot(cid), demoAdapter.reports.list(cid), demoAdapter.participants(cid)])
      const mine = rs.filter((r) => r.groupId === g.id)
      return {
        id: c.id, name: c.name, slug: c.slug, role: 'guide' as const, groupId: g.id, permissions: ['read', 'review'],
        status: 'ACTIVE', participants: all.filter((p) => p.groupId === g.id).length, pending: mine.filter((r) => r.status === 'pending').length,
        points: s.groups.find((x) => x.id === g.id)?.points ?? 0, impact: {},
      }
    },
    async queue(cid) {
      const c = await demoAdapter.campaigns.get(cid)
      if (!c || !c.groups.length) throw new UnavailableError('DEMO_TEAM')
      const g = c.groups[0]
      return (await demoAdapter.reports.list(cid)).filter((r) => r.groupId === g.id && r.status === 'pending')
        .map((r) => ({ id: r.id, task: r.taskTitle ?? c.tasks.find((x) => x.id === r.taskId)?.title ?? '', alias: r.profileName, groupId: r.groupId, quantity: 1, at: new Date(r.createdAt).toISOString() }))
    },
  }
}

/** Demo results: same shape as the server's certified summary, computed from the local demo store. */
async function demoResults(cid: string): Promise<ResultsView> {
  const [c, s, rs] = await Promise.all([demoAdapter.campaigns.get(cid), demoAdapter.snapshot(cid), demoAdapter.reports.list(cid)])
  const pending = rs.filter((r) => r.status === 'pending').length
  const groups = (c?.groups ?? []).map((g) => ({ id: g.id, name: g.name, points: s.groups.find((x) => x.id === g.id)?.points ?? 0, participants: s.people.filter((p) => p.groupId === g.id).length }))
  const top = Math.max(0, ...groups.map((g) => g.points))
  const digest = `demo-${s.approvedPoints}-${s.approvedReports}-${pending}`
  let cert: ResultsView['certificate'] = null
  try { cert = JSON.parse(localStorage.getItem(`givemitz:demo:cert:${cid}`) ?? 'null') } catch { cert = null }
  return { eligible: c?.state === 'results' && pending === 0, pending, approved: s.approvedReports, participants: s.participants, points: s.approvedPoints, groups, leaders: top > 0 ? groups.filter((g) => g.points === top).map((g) => g.id) : [], version: cert?.version ?? 0, digest, certificate: cert, currentMatches: !!cert && cert.digest === digest }
}

/** Demo public view: polls the local store. Never used for a live campaign. */
function watchDemo(slug: string, listener: (v: PublicView) => void) {
  let stop = false
  const tick = async () => {
    try {
      const c = await demoAdapter.campaigns.bySlug(slug)
      if (stop) return
      if (!c) { listener({ status: 'unavailable', code: 'NOT_AVAILABLE' }); return }
      const [snapshot, features] = await Promise.all([demoAdapter.snapshot(c.id), demoAdapter.features.list(c.id)])
      if (!stop) listener({ status: 'ready', campaign: c, snapshot, features, generatedAt: snapshot.generatedAt, delayed: false, provisional: c.state !== 'results' })
    } catch { if (!stop) listener({ status: 'unavailable', code: 'TEMPORARY' }) }
  }
  listener({ status: 'loading' })
  void tick()
  const i = setInterval(tick, 30_000)
  return () => { stop = true; clearInterval(i) }
}

export const demoAdapter: GiveMitzApi = {
  mode: 'demo',
  capabilities: { enrollment: true, reporting: true, checkout: true, autoApproval: true, featureToggles: true, media: true, results: true, team: true },
  team: demoTeam(),
  studio: lazyApi<StudioApi>(() => import('./demoStudio').then((m) => m.createDemoStudio({ get: (id) => demoAdapter.campaigns.get(id), snap: (id) => demoAdapter.snapshot(id), reports: (id) => demoAdapter.reports.list(id) })),
    ['options', 'draft', 'message', 'list', 'get', 'save', 'remove', 'brand', 'saveBrand', 'templates', 'template', 'saveTemplate', 'removeTemplate', 'fonts', 'history', 'historyGet'], { features: () => ({ proSave: true }) }),
  generator: lazyApi<GeneratorApi>(() => import('./demoGenerator').then((m) => m.createDemoGenerator(() => demoAdapter)), // ---- ws-generator ----
    ['capabilities', 'readPlan', 'savePlan', 'listTemplates', 'getTemplate', 'saveTemplate', 'deleteTemplate', 'templateFromCampaign', 'duplicatePreview', 'duplicate', 'aiDraft', 'aiAssist'], { mode: 'demo' }),
  control: new Proxy({} as GiveMitzApi['control'], { get: () => async () => { throw new UnavailableError('CONTROL_LIVE_ONLY') } }),
  commerce: proxy<CommerceApi>(() => demoCommerceModule().then((m) => m.demoCommerce), { available: () => true }), // ws-commerce
  admin: proxy<AdminApi>(() => demoCommerceModule().then((m) => m.demoAdmin), { available: () => true, demo: true }), // ws-commerce
  results: {
    preview: (cid) => demoResults(cid),
    async approve(cid, v) {
      const cur = await demoResults(cid)
      if (!cur.eligible || cur.digest !== v.digest || cur.version !== v.version) throw new Error('stale')
      try { localStorage.setItem(`givemitz:demo:cert:${cid}`, JSON.stringify({ version: cur.version + 1, digest: cur.digest, approvedAt: new Date().toISOString() })) } catch { /* ignore */ }
      return demoResults(cid)
    },
  },
  media: { upload: (_cid, _kind, file) => new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(String(r.result)); r.onerror = () => reject(new Error('read')); r.readAsDataURL(file) }) },
  watchPublic: (slug, listener) => watchDemo(slug, listener),
  account: (() => {
    // the demo keeps the request in this browser only; nothing is ever deleted by it
    const K = 'givemitz:demo:account-deletion'
    const view = () => { const d = load(); let due: string | null = null; try { due = localStorage.getItem(K) } catch { /* private window */ } return { pending: !!due, cancellable: !!due, dueAt: due, blocker: null, campaigns: d.campaigns.length, participants: 0 } }
    return {
      async deletion() { await wait(); return view() },
      async requestDeletion() { await wait(); try { localStorage.setItem(K, new Date(Date.now() + 14 * 864e5).toISOString()) } catch { /* private window */ } return view() },
      async cancelDeletion() { await wait(); try { localStorage.removeItem(K) } catch { /* private window */ } return view() },
    }
  })(),
  auth: {
    async current() { return load().account },
    async signInWithGoogle() { await wait(); const d = load(); d.account = { id: 'me', name: 'מנהל הדגמה', email: 'demo@givemitz.app' }; save(d); return d.account },
    async signInWithEmail(email) { await wait(); const d = load(); d.account = { id: 'me', name: email.split('@')[0], email }; save(d); return d.account },
    async signOut() { const d = load(); d.account = null; save(d) },
  },
  campaigns: {
    async list() { await wait(400); return load().campaigns.map(settle) },
    async get(id) { await wait(200); const c = load().campaigns.find((x) => x.id === id); return c ? settle(c) : null },
    async bySlug(slug) { await wait(250); const c = load().campaigns.find((x) => x.slug === slug); return c ? settle(c) : null },
    async slugAvailable(slug, exceptId) { await wait(150); return !['admin', 'app', 'givemitz', 'test', 'api'].includes(slug) && !load().campaigns.some((c) => c.slug === slug && c.id !== exceptId) },
    async create(input: CampaignInput) {
      await wait(700)
      const d = load(); const p = planById(input.plan)
      const { plan: _p, ...rest } = input; void _p
      const c: Campaign = { ...rest, tasks: input.tasks ?? [], id: uid(), state: 'ready', createdAt: new Date().toISOString(), demo: true, entitlement: { plan: p.id, maxParticipants: p.participants ?? 1000, hours: p.hours ?? 720 } }
      d.campaigns.unshift(c); d.features[c.id] = DEFAULT_FEATURES.map((f) => ({ ...f })); d.profiles[c.id] = []; save(d); return c
    },
    async update(id, patch) { await wait(300); const d = load(); const i = d.campaigns.findIndex((c) => c.id === id); d.campaigns[i] = { ...d.campaigns[i], ...patch, id }; save(d); return settle(d.campaigns[i]) },
    async setState(id, state: CampaignState, opts) {
      await wait(400); const d = load(); const c = d.campaigns.find((x) => x.id === id)!
      const credit = c.entitlement.paidPending
      if (state === 'active' && credit) {
        // Owner's rule (R69, R107): whenever they like; the whole period, or the days they chose, from the activation.
        const p = planById(credit.plan), a = new Date(), hours = p.hours ?? 720
        const from = Math.max(a.getTime(), Date.parse(c.entitlement.plan !== 'free' ? c.entitlement.deadlineAt ?? '' : '') || 0), last = from + hours * 36e5
        c.entitlement = { plan: credit.plan, maxParticipants: p.participants ?? 1000, hours, activatedAt: a.toISOString(), expiresAt: new Date(opts?.days ? Math.min(last, a.getTime() + opts.days * 864e5) : last).toISOString(), deadlineAt: new Date(last).toISOString() }
      } else if (state === 'active' && !c.entitlement.activatedAt) {
        const a = new Date(); c.entitlement = { ...c.entitlement, activatedAt: a.toISOString(), deadlineAt: new Date(a.getTime() + c.entitlement.hours * 36e5).toISOString(), expiresAt: new Date(a.getTime() + Math.min(c.entitlement.hours, c.durationHours || c.entitlement.hours) * 36e5).toISOString() } // as the server: the earlier of the chosen length and the plan
      }
      if (state === 'results' && c.state === 'active') c.entitlement = { ...c.entitlement, expiresAt: new Date().toISOString() }
      c.state = state; save(d); return settle(c)
    },
    async extend(id, endsAt) {
      await wait(400); const d = load(); const c = d.campaigns.find((x) => x.id === id)!
      const e = c.entitlement, end = Date.parse(endsAt)
      if (!e.deadlineAt || !(end > now()) || end > Date.parse(e.deadlineAt) || end <= Date.parse(e.expiresAt ?? '')) throw new RejectedError('EXTEND_NOT_NOW')
      c.entitlement = { ...e, expiresAt: new Date(end).toISOString() }; c.state = 'active'; save(d); return settle(c)
    },
    // Demo simulation of R49: one window at a time, one hour, at most 5 per campaign.
    async doubleHour(id, op) {
      await wait(250); const d = load(); const c = d.campaigns.find((x) => x.id === id)!
      const used = (d.doubleHours ??= {})[id] ?? 0
      const now = Date.now(), w = c.doubleHour && Date.parse(c.doubleHour.endsAt) > now ? c.doubleHour : null
      if (op === 'start') {
        if (c.state !== 'active' || w || used >= 5) throw new RejectedError('DOUBLE_HOUR_NOT_NOW')
        c.doubleHour = { startsAt: new Date(now).toISOString(), endsAt: new Date(now + 36e5).toISOString() }; d.doubleHours[id] = used + 1; save(d)
        return { active: true, window: c.doubleHour, used: used + 1, max: 5 }
      }
      if (op === 'stop' && w) { c.doubleHour = null; save(d); return { active: false, window: null, used, max: 5 } }
      return { active: !!w && Date.parse(w.startsAt) <= now, window: w, used, max: 5 }
    },
  },
  async snapshot(campaignId) {
    await wait(300); const d = load(); const c = d.campaigns.find((x) => x.id === campaignId)!
    return realSnapshot(c, d)
  },
  reports: {
    async submit(r) {
      await wait(500)
      if (!online()) throw new NetworkError()
      const d = load(); const c = d.campaigns.find((x) => x.id === r.campaignId)!
      const task = c.tasks.find((t) => t.id === r.taskId)
      // ---- ws-participant: same as the server — one report per request id (a replay returns it), R59 rules, R3 photo ----
      const again = d.reports.find((x) => x.id === r.id && x.campaignId === r.campaignId)
      if (again) return again
      const refused = demoRuleRefusal(c.id, d.reports, r)
      if (refused) throw new RejectedError(refused)
      // ---- ws-fixes ---- a hidden bonus task: only after the participant opened their own box that unlocks it (as R56)
      if (demoHiddenTaskIds(c.id).has(r.taskId) && !demoTaskUnlocked(c.id, r.profileId, r.taskId)) throw new RejectedError('MISSION_UNAVAILABLE')
      const photo = demoProofs.has(c.id, r.id)
      if (task?.proof === 'required' && !photo) throw new RejectedError('PROOF_REQUIRED')
      // Same rule as the server (R33/R49): a report SENT inside a double hour is worth x2.
      const dh = c.doubleHour, inHour = !!dh && r.createdAt >= Date.parse(dh.startsAt) && r.createdAt < Date.parse(dh.endsAt)
      // ... and so is today's challenge (R54). Together they are still x2
      const daily = todaysChallenge(c, { demoOn: !!d.features[c.id]?.find((f) => f.id === 'daily-challenge')?.enabled, now: r.createdAt })
      const x2 = inHour || daily?.task.id === r.taskId
      const rep: Report = { ...r, points: x2 ? r.points * 2 : r.points, status: task?.approval === 'manual' || photo ? 'pending' : 'approved', ...(photo ? { hasProof: true } : {}) }
      d.reports.push(rep); save(d); return rep
    },
    async forProfile(campaignId, profileId) { await wait(150); return load().reports.filter((r) => r.campaignId === campaignId && r.profileId === profileId) },
    async list(campaignId) { await wait(350); return load().reports.filter((r) => r.campaignId === campaignId).sort((a, b) => b.createdAt - a.createdAt) },
    async decide(_campaignId, ids, decision, reason) { await wait(400); const d = load(); d.reports.forEach((r) => { if (ids.includes(r.id)) { r.status = decision; r.reason = reason } }); save(d)
      // ws-participant: the campaign's photo choice — delete a rejected report's photo at once when asked to
      if (decision === 'rejected' && demoProofPolicy(_campaignId).deleteOnReject) ids.forEach((id) => demoProofs.drop(_campaignId, id))
      return { done: ids, retry: [], skipped: [] } },
  },
  async participants(campaignId, q) {
    await wait(350); const d = load()
    const term = q?.trim() ?? ''
    return (d.profiles[campaignId] ?? []).filter((p) => !term || p.name.includes(term)).map((p) => {
      const rs = d.reports.filter((r) => r.campaignId === campaignId && r.profileId === p.id)
      return { profileId: p.id, name: p.name, groupId: p.groupId, reports: rs.filter((r) => r.status === 'approved' && r.taskId !== 'bonus').length, approvedPoints: rs.filter((r) => r.status === 'approved').reduce((s, r) => s + r.points, 0), lastAt: rs.length ? Math.max(...rs.map((r) => r.createdAt)) : undefined }
    }) satisfies ParticipantRow[]
  },
  profiles: {
    async restore(campaignId, code) { await wait(400); return (load().profiles[campaignId] ?? []).find((p) => p.restoreCode === code.trim().toUpperCase()) ?? null },
    async register(campaignId, p) {
      await wait(300); const d = load(); const c = d.campaigns.find((x) => x.id === campaignId)!
      const list = d.profiles[campaignId] ?? (d.profiles[campaignId] = [])
      const i = list.findIndex((x) => x.id === p.id)
      if (i < 0 && campaignId !== 'demo' && list.length >= c.entitlement.maxParticipants) throw new Error('limit')
      if (i < 0) list.push(p); else list[i] = p
      save(d); return p
    },
    async assign(campaignId, profileId, groupId) {
      await wait(200); const d = load(); const p = (d.profiles[campaignId] ?? []).find((x) => x.id === profileId); if (p) p.groupId = groupId
      d.reports.forEach((r) => { if (r.campaignId === campaignId && r.profileId === profileId) r.groupId = groupId }); save(d)
    },
    async adjust(campaignId, profileId, delta, reason, request) {
      await wait(300)
      if (!Number.isSafeInteger(delta) || delta === 0 || Math.abs(delta) > 5000 || reason.trim().length < 5) throw new RejectedError('INVALID_ADJUSTMENT')
      const d = load(); const p = (d.profiles[campaignId] ?? []).find((x) => x.id === profileId)
      if (!p) throw new RejectedError('INVALID_ADJUSTMENT')
      const had = !!request && d.reports.some((r) => r.id === request)
      if (!had) d.reports.push({ id: request ?? crypto.randomUUID(), campaignId, taskId: 'bonus', taskTitle: reason.trim(), profileId, profileName: p.name, groupId: p.groupId, createdAt: Date.now(), status: 'approved', points: delta })
      save(d)
      return { points: d.reports.filter((r) => r.campaignId === campaignId && r.profileId === profileId && r.status === 'approved').reduce((a, r) => a + r.points, 0), replayed: had }
    },
    // Demo: the personal goal is a simulation kept in this browser (live keeps it on the server, R48).
    async goal(campaignId, profileId) {
      const c = load().campaigns.find((x) => x.id === campaignId)
      return { server: false, enabled: c?.personalGoal !== false, goal: readLocalGoal(campaignId, profileId) }
    },
    async setGoal(campaignId, profileId, goal) {
      const c = load().campaigns.find((x) => x.id === campaignId)
      if (goal !== null && c?.personalGoal === false) throw new RejectedError('PERSONAL_GOAL_OFF')
      if (goal !== null && !validGoal(goal)) throw new RejectedError('INVALID_GOAL')
      writeLocalGoal(campaignId, profileId, goal)
      return goal
    },
  },
  features: {
    // ws-participant: a list saved before a feature existed gets its default (e.g. 'streak')
    async list(campaignId) { await wait(250); const l = load().features[campaignId]; return l ? [...l, ...DEFAULT_FEATURES.filter((f) => !l.some((x) => x.id === f.id))] : DEFAULT_FEATURES },
    async set(campaignId, id, enabled) {
      await wait(250); const d = load(); const list = d.features[campaignId] ?? (d.features[campaignId] = DEFAULT_FEATURES.map((f) => ({ ...f })))
      let f = list.find((x) => x.id === id)
      if (!f) { f = { ...DEFAULT_FEATURES.find((x) => x.id === id)! }; list.push(f) } // ws-participant: backfill
      if (f.legalApproved === false) return f // server refuses: cannot be enabled from the UI
      f.enabled = enabled; save(d); return f
    },
  },
  billing: {
    async quote(campaignId) {
      // Demo prices come from the build config (same numbers the public pricing shows). Never charged.
      const { demoDiscount } = await demoCommerceModule() // ws-commerce
      const q = (code: 'regular' | 'extended' | 'upgrade', ils: number) => { const pct = demoDiscount(campaignId, code); return { code, listAgorot: ils * 100, discountPercent: pct, amountAgorot: Math.max(100, Math.floor(ils * (100 - pct))) } } // ws-commerce: demo coupon
      return [q('regular', planById('regular').price ?? 0), q('extended', planById('extended').price ?? 0), q('upgrade', UPGRADE_PRICE)]
    },
    async status() { throw new UnavailableError('PAY_LIVE_ONLY') },
    async checkout(campaignId, plan: PlanId, opts = {}) {
      await wait(1400)
      if (opts.outcome === 'failed') return { status: 'failed', reason: 'התשלום לא אושר על ידי חברת האשראי. לא חויבתם.' }
      const d = load(); const c = d.campaigns.find((x) => x.id === campaignId)!; const p = planById(plan)
      const hours = p.hours ?? 720
      const e = c.entitlement
      const runningPaid = opts.upgrade || c.state === 'active' && e.plan !== 'free' && !!e.activatedAt && (!e.expiresAt || Date.parse(e.expiresAt) > now())
      if (runningPaid) {
        // Renewal or upgrade of a running paid period applies at once: an upgrade keeps the end, a renewal adds 30 days to it.
        const end = new Date(Math.max(now(), Date.parse(e.deadlineAt ?? e.expiresAt ?? '') || now()) + hours * 36e5).toISOString()
        c.entitlement = { ...e, plan, maxParticipants: p.participants ?? 1000, ...(opts.upgrade ? {} : { expiresAt: end, deadlineAt: end }) }
      } else {
        // Owner's rule: after paying they activate whenever they choose; the paid days count from activation.
        c.entitlement = { ...e, paidPending: { orderId: crypto.randomUUID(), plan, activateBy: new Date(now() + 30 * 864e5).toISOString() } }
        if (c.state === 'draft') c.state = 'ready'
      }
      save(d)
      ;(await demoCommerceModule()).recordDemoOrder({ orderId: runningPaid ? crypto.randomUUID() : c.entitlement.paidPending?.orderId ?? crypto.randomUUID(), campaignId, plan: plan === 'extended' ? 'extended' : 'regular', upgrade: runningPaid && !!opts.upgrade }) // ws-commerce: purchase history
      return { status: 'success', entitlementHours: hours }
    },
  },
}
