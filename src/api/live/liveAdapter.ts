/**
 * LIVE ADAPTER: implements the UI contract on top of the R37 integration runtime (createProductRuntime).
 * One auth source (Supabase Auth), one scoring engine (server ledger), one report path (runtime participant queue),
 * one public read path (shared CDN snapshot). Nothing here computes points, permissions or winners.
 * Anything not connected or not accepted for this deployment throws UnavailableError. It never falls back to demo data.
 */
import { createProductRuntime, type AccountScope, type CampaignScope, type FlushResult, type ParticipantScope, type ProductRuntime } from 'gm/integration/product-runtime.mjs'
import { createReportTransport } from 'gm/integration/report-batch-client.mjs'
import { withReadRetry } from './retry' // ws-infra
import { thriftyFetch } from './thriftyFetch'
import { createPublicWatch, type PublicWatch } from './publicWatch'
import { prepareCampaignMedia, uploadCampaignMedia } from 'gm/integration/campaign-media-client.mjs'
import type { LiveConfig } from '../../config/live'
import type { Campaign, CampaignState, FeatureId, Profile, Report, Snapshot, Task } from '../../domain/app'
import { COLORS, normalizeLevels, type Level } from '../../domain/app'
import type { Account, CampaignInput, GiveMitzApi, ParticipantRow, PublicView, StaffRole } from '../contracts'
import { ROLE_PERMS } from '../../domain/team'
import { ForbiddenError, NetworkError, RejectedError, UnavailableError, UncertainError, RateLimitedError } from '../contracts'
import * as creds from './credentials'
import { safeLocal, safeTab } from '../../lib/safeStorage'
import { validGoal } from '../../lib/goal'
import { campaignFromAdmin, canonical, doubleHourFrom, draftFromInput, featureModule, featuresFromModules, resultsFromServer, storyFields, storyPatch, taskFromMission } from './mappers'
import type { LiveSession, VerifiedSession } from './session'
import { createLiveStudio } from './studio'
import { createLiveBilling } from './billing'
import { createLiveModules } from './modules'
import { createLiveBoxes } from './boxes' // ws-boxes
import { createLiveExtras } from './extras' // R73/R74/R75
import { createLiveRaffleDraws } from './raffleDraws' // R29/R36/R79
import { createLiveOperatorView } from './operatorView' // R82
import { createLiveAccount } from '../account' // R102
import { createLiveQuiz } from './quiz' // GiveMitz Live (R72)
import { createLiveGenerator } from './generator' // ---- ws-generator ----
import { createLiveOps } from './ops' // ws-ops
import { opsAcceptedFrom } from '../opsAccepted' // ws-ops
import { createLiveMcpDrafts } from './mcpDrafts' // ws-mcp
import { mcpDraftsAcceptedFrom } from '../mcpAccepted' // ws-mcp
// ---- ws-participant ----
import { createLiveParticipantKit, liveProofCalls } from './participantKit'
import { createLiveAdmin, createLiveCommerce } from './commerce' // ws-commerce
import { createLiveSchools } from './schools' // ws-schools
import { createLiveCity } from './city' // ws-city
import { dayStartIso, localDay } from '../../lib/localDay' // ws-datefix

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const KIND_ACTIVITY: Record<string, string> = { tehillim: 'tehillim', torah: 'study', 'good-deed': 'kindness', volunteer: 'volunteer', quiz: 'riddle', group: 'class', event: 'homework', custom: 'custom' }
const KIND_UNIT: Record<string, string> = { tehillim: 'פרקים', torah: 'פעמי לימוד', volunteer: 'שעות' } // one report is one time: nobody asks how many minutes
const CREATE_KEY = 'gm:live:create:v1'

export interface LiveDeps {
  session: LiveSession
  fetchImpl?: typeof fetch
  local?: Storage
  tab?: Storage
  /** current verified session at construction; kept fresh by notifySession */
  now?: () => number
  /** ws-infra: back-off before each retry of a failed idempotent read (default 400 ms, 1200 ms; [] = no retry) */
  readRetryDelays?: readonly number[]
  /** the public page's shared subscription, when the page already opened one (src/api/index.ts) */
  publicWatch?: PublicWatch
}

type Kind = 'read' | 'write'
/** Map transport/runtime failures to UI errors. A failed write is UNCERTAIN, never "failed". */
function staffCampaign(x: Record<string, any>) {
  const role = x.role === 'manager' || x.role === 'guide' ? x.role : 'viewer'
  return { id: String(x.id), name: String(x.name ?? ''), slug: String(x.slug ?? ''), role, groupId: typeof x.group_id === 'string' ? x.group_id : undefined, permissions: Array.isArray(x.permissions) ? x.permissions.map(String) : [] } as const
}

export function mapError(e: unknown, kind: Kind): Error {
  if (e instanceof NetworkError || e instanceof UncertainError || e instanceof RejectedError || e instanceof UnavailableError || e instanceof ForbiddenError) return e
  const x = e as { code?: string; status?: number; name?: string; message?: string }
  if (x?.name === 'AbortError' || x?.name === 'TimeoutError' || x instanceof TypeError) return kind === 'write' ? new UncertainError() : new NetworkError()
  if (x?.code === 'FEATURE_NOT_ACCEPTED') return new UnavailableError('FEATURE_NOT_ACCEPTED')
  if (x?.code === 'UNAUTHENTICATED' || x?.code === 'SESSION_CHANGED' || x?.status === 401) return new ForbiddenError()
  // the operator's second factor is missing or older than 10 minutes: the control pages ask for the code and send again
  if (x?.status === 403 && (x.code === 'REAUTH_REQUIRED' || x.code === 'MFA_REQUIRED')) return new RejectedError(x.code)
  if (x?.status === 403 || x?.message === 'FORBIDDEN') return new ForbiddenError()
  if (typeof x?.status === 'number' && x.status >= 500) return kind === 'write' ? new UncertainError(x.code ?? 'UNAVAILABLE') : new NetworkError()
  if (typeof x?.status === 'number' && x.status >= 400) return new RejectedError(x.code ?? 'REJECTED', x.message)
  if (x?.code === 'SCOPE_CLOSED') return new RejectedError('SCOPE_CLOSED')
  // Another profile's report is still unresolved on this device: nothing was sent for this one; keep it queued.
  if (x?.code === 'REPORT_UNCONFIRMED' || x?.message === 'REPORT_UNCONFIRMED') return new UncertainError('REPORT_UNCONFIRMED')
  return kind === 'write' ? new UncertainError() : new NetworkError()
}

/** settings the owner can take off: an empty value here means "remove it", in the others it means "not sent" */
const CLEARED = { goal: 1, coverUrl: 1, logoUrl: 1 }
/** how many of the latest reports the organiser's lists show */
const LATEST = 50

async function sha256(s: string) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))
  return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, '0')).join('')
}

export function createLiveAdapter(cfg: LiveConfig, deps: LiveDeps): GiveMitzApi & { notifySession(s: VerifiedSession | null): void; dispose(): void } {
  const fetchImpl = thriftyFetch(deps.fetchImpl ?? globalThis.fetch.bind(globalThis))
  const publicWatch = deps.publicWatch ?? createPublicWatch(cfg.projectUrl, fetchImpl)
  const local = deps.local ?? safeLocal()
  const tab = deps.tab ?? safeTab()
  const runtime: ProductRuntime = createProductRuntime({
    projectUrl: cfg.projectUrl, publishableKey: cfg.publishableKey, fetchImpl,
    readSession: async () => { const s = await deps.session.read(); return s && { userId: s.userId, sessionId: s.sessionId, accessToken: s.accessToken } },
    // Studio export review is not connected in the web app yet: refuse rather than export unreviewed facts.
    confirmExport: async () => false,
    // Only features accepted for THIS deployment open a runtime gate; everything else stays closed.
    acceptedFeatures: { resultsCertification: !!cfg.accepted?.results, studioV2Save: !!cfg.accepted?.studioPro, studioHistory: !!cfg.accepted?.studioHistory, rewardShop: !!cfg.accepted?.rewardShop, /* ws-participant F1 */ proofMode: !!cfg.accepted?.privateProof, /* real raffle draws */ raffleDraws: !!cfg.accepted?.raffleDraws, dailySurpriseClaim: !!cfg.accepted?.raffleDraws, dailyRaffles: !!cfg.accepted?.raffleDraws, finalRaffles: !!cfg.accepted?.raffleDraws },
  })
  const transport = createReportTransport({ url: new URL('/functions/v1/campaign-api', cfg.projectUrl).href, publishableKey: cfg.publishableKey, fetchImpl })

  let account: { key: string; scope: AccountScope } | null = null
  let campaignScope: CampaignScope | null = null
  let participant: { key: string; scope: ParticipantScope } | null = null
  const ownerCache = new Map<string, { campaign: Campaign; missionVersions: Map<string, number> }>()
  /** Terminal results of reports that rode along in another report's flush (by request id). */
  const settled = new Map<string, FlushResult>()
  const slugOf = new Map<string, string>()
  /** Reports go one after the other: the queue refuses a second one while it sends, and a refusal here would lose the report. */
  let reportLine: Promise<unknown> = Promise.resolve()
  const inLine = <T>(fn: () => Promise<T>): Promise<T> => { const p = reportLine.then(fn, fn); reportLine = p.catch(() => {}); return p }
  /** The queue on this device is full or was just closed: the server did not refuse anything, so the report waits and is sent again. */
  const notRefused = (e: unknown) => /^(REPORT_BATCH_BUSY|QUEUE_LIMIT|SESSION_CLOSED|SCOPE_CLOSED|REPORT_SCOPE_CHANGED)$/.test(String((e as Error).message))

  async function acct(): Promise<AccountScope> {
    const s = await deps.session.read()
    if (!s) throw new ForbiddenError()
    const key = `${s.userId}:${s.sessionId}`
    if (account?.key !== key) { runtime.resetAccount(); campaignScope = null; account = { key, scope: runtime.openAccount({ userId: s.userId, sessionId: s.sessionId }) } }
    return account.scope
  }
  async function scopeFor(id: string): Promise<CampaignScope> {
    const a = await acct()
    if (campaignScope?.campaignId !== id.toLowerCase()) campaignScope = a.openCampaign(id)
    return campaignScope
  }
  async function run<T>(kind: Kind, fn: () => Promise<T>): Promise<T> {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) throw kind === 'write' ? new UncertainError('OFFLINE') : new NetworkError()
    // ws-infra: an idempotent read that hit the network or a 5xx is tried again (twice, short back-off); writes never are.
    if (kind === 'read') return withReadRetry(async () => { try { return await fn() } catch (e) { throw mapError(e, kind) } }, deps.readRetryDelays)
    try { return await fn() } catch (e) { throw mapError(e, kind) }
  }
  const billing = createLiveBilling({
    cfg, fetchImpl, tab, local,
    readToken: async () => (await deps.session.read())?.accessToken ?? null,
    ownerPrices: async (id) => (await scopeFor(id)).api.ownerPrices(),
  })
  const needUuid = (id: string) => { if (!UUID.test(id)) throw new RejectedError('INVALID_ID') }
  // R54 modules: owner writes go through the same scoped runtime and error mapping; participant calls use the report transport.
  // public pictures (shop prizes, quiz questions): the campaign-media route, cover kind; the campaign cover is not changed
  const pictures = (cfg.accepted?.publicMedia ? { uploadImage: (id: string, file: File) => run('write', async () => { needUuid(id); let blob: Blob; try { blob = await prepareCampaignMedia(file, 'cover') } catch (e) { throw new RejectedError((e as Error).message === 'REQUEST_TOO_LARGE' ? 'IMAGE_TOO_LARGE' : 'INVALID_IMAGE') } const requestId = crypto.randomUUID(); const res = await uploadCampaignMedia({ supabaseUrl: cfg.projectUrl, publishableKey: cfg.publishableKey, getAccessToken: async () => (await deps.session.read())?.accessToken ?? null, campaignId: id, kind: 'cover', file: blob, requestId, fetcher: fetchImpl }); return { requestId, url: res.public_url } }) } : {})
  const modules = createLiveModules({
    owner: (kind, id, action, body) => run(kind, async () => (await scopeFor(id)).api.campaign(action, body)),
    // The owner reward shop lives on campaign-workspace (shop-*), behind the runtime's rewardShop gate.
    workspace: (kind, id, action, body) => run(kind, async () => (await scopeFor(id)).api.workspace(action, body)),
    missionVersion: async (id, missionId) => { if (!ownerCache.has(id)) await loadOwner(id); return ownerCache.get(id)?.missionVersions.get(missionId) },
    invalidate: (id) => { ownerCache.delete(id) },
    transport: (body) => transport(body),
    findProfile: (id, pid) => creds.findProfile(id, pid, local),
    local,
    // ---- ws-shop: prize pictures through the public campaign-media route (cover kind; the campaign cover is not changed) ----
    ...pictures,
  })
  // ws-boxes (R56): same scoped runtime / transport / credentials as the modules above.
  const boxes = createLiveBoxes({ owner: (kind, id, action, body) => run(kind, async () => (await scopeFor(id)).api.campaign(action, body)), transport: (body) => transport(body), findProfile: (id, pid) => creds.findProfile(id, pid, local), local })

  // R73 tehillim / R74 wheel / R75 tickets: same scoped runtime / transport / credentials.
  const extras = createLiveExtras({ owner: (kind, id, action, body) => run(kind, async () => (await scopeFor(id)).api.campaign(action, body)), transport: (body) => transport(body), findProfile: (id, pid) => creds.findProfile(id, pid, local) })

  // GiveMitz Live (R72): same scoped runtime / transport / credentials.
  const quiz = createLiveQuiz({ owner: (kind, id, action, body) => run(kind, async () => (await scopeFor(id)).api.campaign(action, body)), transport: (body) => transport(body), findProfile: (id, pid) => creds.findProfile(id, pid, local), hostName: () => '', ...pictures })

  // ws-ops (R58): analytics / automations / organization through the same scoped runtime and error mapping.
  const ops = createLiveOps({
    campaign: (kind, id, action, body) => run(kind, async () => (await scopeFor(id)).api.campaign(action, body ?? {})),
    account: (kind, action, body) => run(kind, async () => (await acct()).api.campaign(action, body ?? {})),
    accepted: opsAcceptedFrom(), uuid: () => crypto.randomUUID(),
  })

  // ws-schools (R63): organiser/teacher calls through the same scoped runtime; the class-code claim stores the device credential like enrollment.
  const schools = createLiveSchools({ owner: (kind, id, action, body) => run(kind, async () => (await scopeFor(id)).api.campaign(action, body)), transport: (body) => transport(body), tab,
    saveProfile: (id, p) => creds.saveProfile(id, { ...p, color: COLORS[creds.readStore(id, local).profiles.length % 4] }, local), publicBase: () => (cfg.publicOrigin ? `${cfg.publicOrigin}/` : `${location.origin}${location.pathname}`) })

  // ---- ws-participant: advanced tasks (R59), standing, private photo review/policy ----
  const participantKit = createLiveParticipantKit({
    owner: (kind, id, action, body) => run(kind, async () => (await scopeFor(id)).api.campaign(action, body)),
    transport: (body) => transport(body),
    findProfile: (id, pid) => creds.findProfile(id, pid, local),
    accepted: { missionRules: !!cfg.accepted?.missionRules, privateProof: !!cfg.accepted?.privateProof },
    proof: liveProofCalls({ url: new URL('/functions/v1/campaign-proof', cfg.projectUrl).href, publishableKey: cfg.publishableKey, fetchImpl, token: async () => (await deps.session.read())?.accessToken ?? null }),
  })

  // One owner load per campaign at a time: parallel callers (dashboard + queue mapping) share it instead of re-reading.
  const ownerLoading = new Map<string, Promise<Campaign>>()
  function loadOwner(id: string): Promise<Campaign> {
    const k = id.toLowerCase()
    const p = ownerLoading.get(k) ?? loadOwnerNow(id).finally(() => ownerLoading.delete(k))
    ownerLoading.set(k, p)
    return p
  }
  async function loadOwnerNow(id: string): Promise<Campaign> {
    needUuid(id)
    const sc = await scopeFor(id)
    const [rec, cat, story] = await Promise.all([
      sc.api.campaign('get-admin-campaign'), sc.api.campaign('admin-mission-catalog'),
      // The story is secondary: if it cannot be read, the campaign still opens (fields stay empty, never invented).
      sc.api.campaign('admin-get-story').catch(() => null),
    ])
    const raw = rec?.campaign as Record<string, unknown> | undefined
    if (!raw || typeof raw.id !== 'string' || typeof raw.name !== 'string') throw new UncertainError('INVALID_ACK')
    const missions: Record<string, unknown>[] = cat?.catalog?.missions ?? []
    const c = { ...campaignFromAdmin(rec.campaign, missions), ...(story?.story ? storyFields(story.story) : {}) }
    ownerCache.set(c.id, { campaign: c, missionVersions: new Map(missions.map((m) => [String(m.id), Number(m.version)])) })
    if (c.slug) slugOf.set(c.id, c.slug)
    return c
  }

  /** One-shot read of the shared public snapshot (no DB, no cache-busting). */
  function publicOnce(slug: string): Promise<PublicView> {
    return new Promise((resolve) => {
      let stop: (() => void) | null = null, done = false
      const finish = (v: PublicView) => { if (done) return; done = true; queueMicrotask(() => stop?.()); resolve(v) }
      stop = watchPublic(slug, (v) => { if (v.status !== 'loading') finish(v) })
      if (done) stop()
    })
  }

  function watchPublic(slug: string, listener: (v: PublicView) => void) {
    return publicWatch.watch(slug, (v) => { if (v.status === 'ready') slugOf.set(v.campaign.id, v.campaign.slug); listener(v) })
  }

  function participantFor(campaignId: string, p: creds.StoredProfile): ParticipantScope {
    const key = `${campaignId}:${p.profileId}`
    if (participant?.key !== key) {
      // Throws REPORT_UNCONFIRMED if the previous profile still has an unresolved report: the UI must resolve it first.
      participant = { key, scope: runtime.openParticipant({ campaignId, runId: p.runId, profileId: p.profileId, deviceToken: p.deviceToken }) }
    }
    return participant.scope
  }

  const REPORT_STATUS: Record<string, Report['status']> = { APPROVED: 'approved', REJECTED: 'rejected', PENDING: 'pending' }

  function missionSpec(t: Task, prev?: Task) {
    const auto = !!cfg.accepted?.autoApproval
    // D6: the proof type goes out only where this deployment accepted 'private-proof'; a photo task is always MANUAL
    // (DB check: proof_mode='NONE' OR verify_mode='MANUAL').
    const proof = cfg.accepted?.privateProof && t.proof ? t.proof : undefined
    const base = { verify_mode: auto && t.approval === 'auto' && (!proof || proof === 'none') ? 'AUTO_TRUSTED' : 'MANUAL', title: t.title.trim().slice(0, 120), description: (t.description ?? '').trim().slice(0, 400), points_per_step: Math.max(0, Math.round(t.points)), repeat_mode: t.repeat, daily_limit: t.repeat === 'daily' ? Math.max(1, Math.min(50, t.dailyLimit ?? 1)) : null, is_special: !!t.special, is_active: t.active, scheduled_from: t.scheduledFrom ? new Date(t.scheduledFrom).toISOString() : null, ...(proof ? { proof_mode: proof.toUpperCase() } : {}), ...(t.tickets !== undefined ? { entries_per_step: Math.max(0, Math.min(20, Math.round(t.tickets))) } : {}) }
    if (prev) return base
    return { ...base, task_kind: t.kind, activity_key: KIND_ACTIVITY[t.kind] ?? 'custom', impact_unit: KIND_UNIT[t.kind] ?? 'פעולות', step_size: 1, entries_per_step: Math.max(0, Math.min(20, Math.round(t.tickets ?? 0))), field_schema: [{ id: 'quantity', type: 'number', required: true }] }
  }

  const api: GiveMitzApi & { notifySession(s: VerifiedSession | null): void; dispose(): void } = {
    mode: 'live',
    signUpFirst: true,
    modules,
    boxes, // ws-boxes
    extras, // R73/R74/R75
    account: createLiveAccount((kind, action, body) => run(kind, async () => (await acct()).api.campaign(action, body ?? {}))),
    operatorView: cfg.accepted?.operatorView ? createLiveOperatorView({ control: (kind, action, body) => run(kind, async () => (await acct()).api.control(action, body)), workspace: (kind, id, action, body) => run(kind, async () => (await scopeFor(id)).api.workspace(action, body)) }) : undefined, // R82
    raffleDraws: cfg.accepted?.raffleDraws ? createLiveRaffleDraws({ workspace: (kind, id, action, body) => run(kind, async () => (await scopeFor(id)).api.workspace(action, body)), control: (kind, action, body) => run(kind, async () => (await acct()).api.control(action, body)) }) : undefined,
    quiz, // GiveMitz Live (R72)
    ops, // ws-ops
    participantKit, // ws-participant
    schools, // ws-schools
    // ws-city (R67): account-level city routes through the same runtime; the public board and badges come from the CDN only.
    city: createLiveCity({ account: (kind, action, body) => run(kind, async () => (await acct()).api.campaign(action, body)), projectUrl: cfg.projectUrl, fetchImpl }),
    // ws-mcp (R66): inbox of drafts Claude prepared; account-level calls carry the campaign id explicitly. Off unless accepted.
    ...(mcpDraftsAcceptedFrom() ? { mcpDrafts: createLiveMcpDrafts({ call: (kind, action, body) => run(kind, async () => (await acct()).api.campaign(action, body)), oauth: deps.session.oauth }) } : {}),
    capabilities: { enrollment: !!cfg.turnstileSiteKey, reporting: true, checkout: !!cfg.accepted?.billing, autoApproval: !!cfg.accepted?.autoApproval, featureToggles: true, media: !!cfg.accepted?.publicMedia, results: !!cfg.accepted?.results, team: true }, // keep in sync with liveCapabilities()
    notifySession(s) {
      const key = s ? `${s.userId}:${s.sessionId}` : null
      if (account && account.key !== key) { runtime.resetAccount(); account = null; campaignScope = null; ownerCache.clear() }
    },
    dispose() { runtime.dispose() },

    auth: {
      async current(): Promise<Account | null> {
        const s = await deps.session.read()
        return s && { id: s.userId, name: s.name, email: s.email, emailVerified: s.emailVerified }
      },
      async signInWithGoogle(returnTo) { await deps.session.signInWithGoogle(returnTo && /^#\/[a-z0-9/-]*$/i.test(returnTo) ? returnTo : '#/campaigns'); return new Promise<Account>(() => {}) },
      async signInWithEmail(email, password) {
        try {
          const s = await deps.session.signInWithPassword(email, password)
          if (!s) throw new RejectedError('EMAIL_NOT_VERIFIED')
          return { id: s.userId, name: s.name, email: s.email, emailVerified: s.emailVerified }
        } catch (e) {
          if (e instanceof RejectedError) throw e
          const m = (e as { message?: string; code?: string })
          throw new RejectedError(m.code === 'email_not_confirmed' ? 'EMAIL_NOT_VERIFIED' : m.code === 'invalid_credentials' ? 'INVALID_LOGIN' : 'LOGIN_FAILED', m.message)
        }
      },
      async requestReset(email) {
        try { await deps.session.requestReset(email) } catch (e) { throw new RejectedError((e as { code?: string }).code === 'over_email_send_rate_limit' ? 'RESET_TOO_OFTEN' : 'RESET_FAILED') }
      },
      recovering: () => deps.session.recovering(),
      async setPassword(password) {
        try { await deps.session.setPassword(password) } catch (e) { const c = (e as { code?: string }).code; throw new RejectedError(c === 'same_password' ? 'PASSWORD_SAME' : c === 'weak_password' ? 'PASSWORD_WEAK' : 'RESET_LINK') }
      },
      async signUpWithEmail(email, password, returnTo) {
        try { const s = await deps.session.signUp(email, password, returnTo); return s ? { id: s.userId, name: s.name, email: s.email, emailVerified: s.emailVerified } : null }
        catch (e) { const m = e as { message?: string; code?: string }; throw new RejectedError(m.code ?? 'SIGNUP_FAILED', m.message) }
      },
      async signOut() { runtime.resetAccount(); account = null; campaignScope = null; ownerCache.clear(); await deps.session.signOut() },
    },

    campaigns: {
      list: () => run('read', async () => {
        const res = await (await acct()).api.ownedCampaigns()
        if (!Array.isArray(res?.campaigns)) throw new UncertainError('INVALID_ACK')
        return res.campaigns.map((r: Record<string, unknown>) => { const c = campaignFromAdmin(r); if (c.slug) slugOf.set(c.id, c.slug); return c })
      }),
      get: (id) => run('read', async () => { try { return await loadOwner(id) } catch (e) { const m = mapError(e, 'read'); if (m instanceof ForbiddenError || m instanceof RejectedError) return null; throw m } }),
      bySlug: async (slug) => {
        const v = await publicOnce(slug)
        if (v.status === 'ready') return v.campaign
        if (v.status === 'unavailable' && v.code === 'NOT_AVAILABLE') return null
        throw new NetworkError()
      },
      slugAvailable: (slug, exceptId) => run('read', async () => {
        if (!/^[a-z0-9-]{6,100}$/.test(slug)) return false
        if (exceptId && slugOf.get(exceptId) === slug) return true
        const res = await (await acct()).api.campaign('slug-available', { slug })
        return res?.available === true
      }),
      create: (input: CampaignInput) => run('write', async () => {
        const a = await acct()
        const draft = draftFromInput(input, { autoApproval: !!cfg.accepted?.autoApproval })
        const fingerprint = await sha256(canonical(draft))
        let intents: Record<string, { id: string; at: number }> = {}
        try { intents = JSON.parse(tab.getItem(CREATE_KEY) ?? '{}') } catch { intents = {} }
        // Same draft after an uncertain answer = explicit retry with the SAME id. A different draft = a new intent.
        const prior = intents[fingerprint]
        const id = prior && Date.now() - prior.at < 3_600_000 ? prior.id : crypto.randomUUID()
        intents[fingerprint] = { id, at: prior?.at ?? Date.now() }
        tab.setItem(CREATE_KEY, JSON.stringify(intents))
        const res = await a.api.campaign('create-campaign', { client_request_id: id, draft })
        if (!UUID.test(res?.campaign_id ?? '')) throw new UncertainError('INVALID_ACK')
        delete intents[fingerprint]; tab.setItem(CREATE_KEY, JSON.stringify(intents))
        if (input.slug && /^[a-z0-9-]{6,100}$/.test(input.slug)) {
          // Permalink is advisory at creation; a taken slug keeps the server default and is editable in settings.
          try { await a.api.campaign('admin-set-slug', { campaign_id: res.campaign_id, slug: input.slug }) } catch { /* reported by the settings screen */ }
        }
        return loadOwner(res.campaign_id)
      }),
      update: (id, patch) => run('write', async () => {
        needUuid(id)
        if (!ownerCache.has(id)) await loadOwner(id)
        const cached = ownerCache.get(id)!
        const c = cached.campaign
        const p: Record<string, unknown> = {}
        const story: Partial<Pick<Campaign, 'rules' | 'announcement' | 'prizes'>> = {}
        const unsupported: string[] = []
        let searchOn: boolean | undefined
        let personalGoalOn: boolean | undefined
        let levelsSet: unknown[] | undefined
        const same = (k: string, v: unknown) => JSON.stringify(v ?? null) === JSON.stringify((c as unknown as Record<string, unknown>)[k] ?? null)
        for (const [k, v] of Object.entries(patch)) {
          if (k === 'rules' || k === 'announcement' || k === 'prizes') { if (!same(k, v)) (story as Record<string, unknown>)[k] = v; continue }
          if (v === undefined && !(k in CLEARED && c[k as keyof typeof CLEARED])) continue
          // the settings screen sends the whole form: only what really changed is written (after the launch the server refuses the goal
          // and the competition even when they are the same), and an empty field that was never set is no change
          if (same(k, v) || (v === '' && !(c as unknown as Record<string, unknown>)[k])) continue
          if (k === 'groups') { if (!same(k, v)) p.groups = (v as Campaign['groups']).filter((g) => g.name.trim()).map((g) => ({ ...(UUID.test(g.id) ? { id: g.id } : {}), name: g.name.trim().slice(0, 80), color: g.color })); continue }
          if (k === 'durationHours') { if (!same(k, v)) p.duration_days = Math.max(1, Math.min(30, Math.ceil(Number(v) / 24))); continue }
          if (k === 'startsAt') { const day = localDay(String(v)); if (day && day !== localDay(c.startsAt)) p.start_mode = day <= localDay() ? 'now' : day; continue }
          if (k === 'levels') {
            if (same(k, v)) continue
            if (Array.isArray(c.levels)) levelsSet = (v as Level[]).length ? normalizeLevels(v as Level[]) : []
            else unsupported.push(k)
            continue
          }
          if (k === 'personalGoal') {
            if (same(k, v)) continue
            // R48: only writable once the server reports the switch; otherwise refuse before any write.
            if (typeof c.personalGoal === 'boolean') personalGoalOn = !!v
            else unsupported.push(k)
            continue
          }
          if (k === 'searchable') {
            if (same(k, v)) continue
            // Only writable when the server already reports the field (R44 applied); otherwise refuse before any write.
            if (typeof c.searchable === 'boolean') searchOn = !!v
            else unsupported.push(k)
            continue
          }
          if (k === 'name') p.name = String(v)
          else if (k === 'description') p.description = String(v)
          else if (k === 'template') p.theme_key = v
          else if (k === 'privacy') p.name_privacy = v
          else if (k === 'competition') p.competition = v
          else if (k === 'coverUrl' || k === 'logoUrl') {
            if (same(k, v)) continue
            // Only a URL the media service returned is storable; the server validates object, campaign and slot again.
            if (v === undefined || (typeof v === 'string' && v.startsWith('https://'))) p[k === 'coverUrl' ? 'cover_url' : 'logo_url'] = v ?? null
            else unsupported.push(k)
          }
          else if (k === 'goal') { const g = v as Campaign['goal']; p.goal_unit = g?.label ?? null; p.goal_amount = g?.target ?? null }
          else if (k === 'slug' || k === 'tasks') continue
          else if (JSON.stringify(v) !== JSON.stringify((c as unknown as Record<string, unknown>)[k])) unsupported.push(k)
        }
        // Refuse before writing anything: never half-apply a change the server cannot store.
        if (unsupported.length) throw new UnavailableError('FIELD_NOT_CONNECTED:' + unsupported.join(','))
        const sc = await scopeFor(id)
        try { return await writeAll() } catch (e) {
          // Some writes may have landed: drop the cached versions so the next read and attempt start from the server.
          ownerCache.delete(id)
          throw e
        }
        async function writeAll() {
        if (Object.keys(p).length) await sc.api.campaign('admin-update-campaign', { expected_version: c.serverVersion, patch: p })
        if (Object.keys(story).length) {
          await sc.api.campaign('admin-set-story', { patch: storyPatch(story, c.entitlement.expiresAt) })
          // Rules have no switch of their own in the UI: show them publicly exactly when there is text.
          if ('rules' in story) await sc.api.campaign('admin-set-modules', { overrides: { campaign_rules: !!(story.rules ?? '').trim() } })
        }
        if (searchOn !== undefined) await sc.api.campaign('admin-set-search', { on: searchOn })
        if (personalGoalOn !== undefined) await sc.api.campaign('admin-set-personal-goal', { on: personalGoalOn })
        if (levelsSet !== undefined) await sc.api.campaign('admin-set-levels', { levels: levelsSet.length ? levelsSet : null })
        if (patch.slug && patch.slug !== c.slug) {
          try { await sc.api.campaign('admin-set-slug', { slug: patch.slug }) } catch (e) { const m = mapError(e, 'write'); throw m instanceof RejectedError ? new RejectedError(m.code) : m }
        }
        if (patch.tasks) {
          const prev = new Map(c.tasks.map((t) => [t.id, t]))
          const next = patch.tasks
          for (const t of next) {
            const old = prev.get(t.id)
            if (old && JSON.stringify(old) === JSON.stringify(t)) continue
            const missionId = old && UUID.test(t.id) ? t.id : crypto.randomUUID()
            await sc.api.campaign('admin-save-draft-mission', { mission_id: missionId, expected_version: old ? cached.missionVersions.get(t.id) ?? 0 : 0, spec: missionSpec(t, old) })
          }
          for (const old of c.tasks) {
            if (!next.some((t) => t.id === old.id) && old.active) await sc.api.campaign('admin-save-draft-mission', { mission_id: old.id, expected_version: cached.missionVersions.get(old.id) ?? 0, spec: { is_active: false } })
          }
        }
        return loadOwner(id)
        }
      }),
      setState: (id, state: CampaignState, opts) => run('write', async () => {
        needUuid(id)
        const sc = await scopeFor(id)
        const c = ownerCache.get(id)?.campaign ?? (await loadOwner(id))
        if (state === 'active') {
          // A paid purchase waits for the organiser: activating starts its 30 days now (server checks the window).
          if (c.entitlement.paidPending) await billing.activate(id, c.entitlement.paidPending.orderId, opts?.days)
          else if (c.entitlement.plan !== 'free') throw new UnavailableError('PAID_ACTIVATION_NOT_ACCEPTED')
          else await sc.api.campaign('activate-free')
        } else if (state === 'cancelled') await sc.api.campaign('cancel-public-campaign')
        else if (state === 'results') {
          // R107. An older server (no route: 400, no function: MODULE_LOCKED) cannot end a campaign by hand.
          try { await sc.api.campaign('end-campaign') }
          catch (e) { const m = mapError(e, 'write'); throw m instanceof RejectedError && ['INVALID_INPUT', 'MODULE_LOCKED'].includes(m.code) ? new UnavailableError('STATE_CHANGE_NOT_SUPPORTED') : m }
        } else throw new UnavailableError('STATE_CHANGE_NOT_SUPPORTED')
        return loadOwner(id)
      }),
      extend: (id, endsAt) => run('write', async () => {
        needUuid(id)
        const end = Date.parse(endsAt)
        if (!Number.isFinite(end)) throw new RejectedError('EXTEND_NOT_NOW')
        const sc = await scopeFor(id)
        const c = ownerCache.get(id)?.campaign ?? (await loadOwner(id))
        try { await sc.api.campaign(c.entitlement.plan === 'free' ? 'extend-free' : 'extend-paid', { new_end: new Date(end).toISOString() }) }
        catch (e) { const m = mapError(e, 'write'); throw m instanceof RejectedError && m.code !== 'RAFFLE_DATES' ? new RejectedError('EXTEND_NOT_NOW') : m }
        return loadOwner(id)
      }),
      // R49: "שעת כפל". Until the server has it (old Edge: unsupported action; new Edge without SQL: MODULE_LOCKED) it is unavailable.
      doubleHour: (id, op) => run(op === 'read' ? 'read' : 'write', async () => {
        needUuid(id)
        let res
        try { res = await (await scopeFor(id)).api.campaign('admin-double-hour', { op }) }
        catch (e) {
          const m = mapError(e, op === 'read' ? 'read' : 'write')
          if (m instanceof RejectedError && (m.code === 'MODULE_LOCKED' || m.code === 'INVALID_INPUT')) throw new UnavailableError('DOUBLE_HOUR_NOT_CONNECTED')
          if (m instanceof RejectedError && m.code === 'CONFLICT') throw new RejectedError('DOUBLE_HOUR_NOT_NOW')
          throw m
        }
        const d = res?.double_hour
        const w = d?.window === null ? null : doubleHourFrom(d?.window)
        if (!d || typeof d.active !== 'boolean' || w === undefined || !Number.isSafeInteger(d.used) || !Number.isSafeInteger(d.max)) throw new UnavailableError('DOUBLE_HOUR_NOT_CONNECTED')
        return { active: d.active, window: w, used: d.used, max: d.max }
      }),
    },

    async snapshot(campaignId): Promise<Snapshot> {
      // the dashboard asks for the numbers and for the campaign at the same time: the first one here waits for the address
      const c = ownerCache.get(campaignId)?.campaign ?? (slugOf.has(campaignId) || !UUID.test(campaignId) ? undefined : await loadOwner(campaignId).catch(() => undefined))
      if (c && (c.state === 'draft' || c.state === 'ready')) {
        // Nothing is public before launch; zero is the true value, not a placeholder.
        return { campaignId, generatedAt: Date.now(), participants: 0, approvedPoints: 0, approvedReports: 0, groups: c.groups.map((g) => ({ id: g.id, points: 0 })), people: [], feed: [], demo: false }
      }
      const slug = slugOf.get(campaignId) ?? c?.slug
      if (!slug) throw new UnavailableError('SNAPSHOT_UNAVAILABLE')
      const v = await publicOnce(slug)
      if (v.status !== 'ready') throw new UnavailableError(v.status === 'unavailable' ? v.code : 'SNAPSHOT_UNAVAILABLE')
      return v.snapshot
    },
    watchPublic,

    reports: {
      submit: (r, more) => inLine(() => run('write', async () => {
        const p = creds.findProfile(r.campaignId, r.profileId, local)
        if (!p) throw new ForbiddenError()
        needUuid(r.id)
        const key = r.id.toLowerCase()
        const toReport = (out: FlushResult): Report => ({ ...r, status: out.status === 'accepted' ? 'pending' : 'rejected', reason: out.status === 'rejected' ? (['FORBIDDEN', 'UNAUTHORIZED'].includes(out.code ?? '') ? 'PROFILE_MOVED' : out.code) : undefined })
        // Already settled by an earlier flush that carried this report along with another one.
        const earlier = settled.get(key)
        if (earlier) { settled.delete(key); return toReport(earlier) }
        const s = participantFor(r.campaignId, p)
        const unsure = (e: unknown): never => { throw notRefused(e) ? new UncertainError((e as Error).message) : e }
        await s.ready().catch(unsure)
        try { await s.enqueue({ missionId: r.taskId, requestId: r.id, quantity: 1, answers: { quantity: 1 } }) }
        catch (e) { const m = (e as Error).message; if (m === 'QUEUE_LIMIT') await s.flush().catch(() => []); if (m !== 'DUPLICATE_REQUEST') throw notRefused(e) ? new UncertainError(m) : new RejectedError(m) }
        // several of the same task at once ("I said five chapters"): one report each, one call for all of them
        for (const id of more ?? []) try { needUuid(id); await s.enqueue({ missionId: r.taskId, requestId: id, quantity: 1, answers: { quantity: 1 } }) } catch { break /* the rest go one by one */ }
        const results = await s.flush().catch(unsure)
        // The flush sends every unsent report (same ids). Keep the terminal results of the others, acknowledged,
        // so the app can settle them without another send.
        for (const x of results) {
          const id = x.client_request_id.toLowerCase()
          if (id === key || x.status === 'retry') continue
          settled.set(id, x)
          try { s.acknowledge(id) } catch { /* already acknowledged */ }
        }
        const out = results.find((x) => x.client_request_id.toLowerCase() === key)
        if (!out || out.status === 'retry') throw new UncertainError(out?.code ?? 'REPORT_UNCONFIRMED')
        // Terminal and about to be shown: acknowledge so the in-memory queue does not hold it.
        try { s.acknowledge(r.id) } catch { /* already acknowledged */ }
        return toReport(out)
      })),
      forProfile: (campaignId, profileId) => run('read', async () => {
        const p = creds.findProfile(campaignId, profileId, local)
        if (!p) return []
        const page = await participantFor(campaignId, p).history({ limit: 30 })
        const list: Report[] & { total?: number; groupId?: string | null } = page.reports.map((x: Record<string, unknown>): Report => ({
          id: String(x.client_request_id), campaignId, taskId: String(x.mission_id), taskTitle: String(x.mission_title ?? ''), profileId, profileName: p.name, groupId: p.groupId,
          createdAt: Date.parse(String(x.created_at)), status: REPORT_STATUS[String(x.status)] ?? 'pending', points: Number(x.points) || 0, reason: typeof x.reason === 'string' ? x.reason : undefined,
        }))
        if (page.points_total !== undefined) list.total = page.points_total
        if (page.group_id !== undefined) {
          list.groupId = page.group_id
          // the organiser moved them to another group: this phone keeps it too
          if ((page.group_id ?? undefined) !== p.groupId) { const st = creds.readStore(campaignId, local); creds.writeStore(campaignId, { ...st, profiles: st.profiles.map((x) => (x.profileId === p.profileId ? { ...x, groupId: page.group_id ?? undefined } : x)) }, local) }
        }
        return list
      }),
      list: (campaignId) => run('read', async () => {
        // Pending queue pages of 50 (server cursor: created_at + id), bounded to 4 pages per explicit view.
        const sc = await scopeFor(campaignId)
        // the 50 latest of every state, for the history and the "approved" and "refused" lists (one more read, together)
        const latest = sc.api.campaign('admin-submission-queue', { status: 'ALL', limit: LATEST }).then((r) => (Array.isArray(r?.queue?.submissions) ? (r.queue.submissions as Record<string, unknown>[]) : []), () => [])
        const rows: Record<string, unknown>[] = []
        for (let page = 0; page < 4; page++) {
          const last = rows[rows.length - 1]
          const res: any = await sc.api.queue(last ? { before_at: last.created_at, before_id: last.id } : undefined)
          const batch: Record<string, unknown>[] = Array.isArray(res) ? res : res?.queue ?? []
          rows.push(...batch)
          if (batch.length < 50) break
        }
        // The queue projection carries the mission title only; the owner's mission list gives id and points (display only).
        // Mission ids/points come from the owner mission list; wait for it if the dashboard is loading it in parallel.
        const tasks = (ownerCache.get(campaignId)?.campaign ?? (await loadOwner(campaignId).catch(() => null)))?.tasks ?? []
        const seen = new Set(rows.map((x) => String(x.id)))
        rows.push(...(await latest).filter((x) => !seen.has(String(x.id))))
        rows.sort((x, y) => Date.parse(String(y.created_at)) - Date.parse(String(x.created_at)))
        return rows.map((x: Record<string, unknown>): Report => {
          const t = tasks.filter((m) => m.title === String(x.mission_title ?? ''))
          const one = tasks.find((m) => m.id === x.mission_id) ?? (t.length === 1 ? t[0] : undefined)
          return {
            id: String(x.id), campaignId, taskId: one?.id ?? '', taskTitle: String(x.mission_title ?? ''), profileId: typeof x.profile_id === 'string' && UUID.test(x.profile_id) ? x.profile_id : '', profileName: String(x.participant_alias ?? ''), groupId: typeof x.group_id === 'string' ? x.group_id : undefined,
            createdAt: Date.parse(String(x.created_at)), status: REPORT_STATUS[String(x.status)] ?? 'pending', points: typeof x.points === 'number' ? x.points : one?.points ?? 0,
            ...(typeof x.reason === 'string' && x.reason ? { reason: x.reason } : {}),
            ...(x.has_proof === true ? { hasProof: true } : {}), // ws-participant: R3 queue flag (metadata only)
          }
        })
      }),
      decide: (campaignId, ids, decision, reason) => run('write', async () => {
        const sc = await scopeFor(campaignId)
        const size = decision === 'approved' ? 20 : 50
        const out = { done: [] as string[], retry: [] as string[], skipped: [] as string[] }
        for (let i = 0; i < ids.length; i += size) {
          const chunk = ids.slice(i, i + size)
          const res: any = decision === 'approved'
            ? await sc.api.campaign('approve-submissions-batch', { submission_ids: chunk })
            : await sc.api.campaign('reject-submissions-batch', { submission_ids: chunk, reason: (reason ?? '').trim().length >= 3 ? reason!.trim() : 'לא אושר על ידי המארגנים' })
          const list: Record<string, unknown>[] = Array.isArray(res?.results) ? res.results : []
          for (const id of chunk) {
            const x = list.find((y) => String(y.submission_id).toLowerCase() === id.toLowerCase())
            const st = String(x?.status ?? x?.result ?? '')
            if (!x) out.retry.push(id) // no per-item answer: unknown, safe to send again (idempotent)
            else if (st === 'RETRY') out.retry.push(id)
            else if (['APPROVED', 'ALREADY_APPROVED', 'REJECTED', 'ALREADY_REJECTED'].includes(st) && !(decision === 'approved' && st === 'REJECTED')) out.done.push(id)
            else out.skipped.push(id)
          }
        }
        return out
      }),
    },

    participants: (campaignId, q) => run('read', async (): Promise<ParticipantRow[]> => {
      // Cursor pages of 100, bounded (10 pages): one explicit dashboard read, never a background loop.
      const sc = await scopeFor(campaignId)
      const list: Record<string, unknown>[] = []
      let cursor: string | null = null
      const term = (q ?? '').trim().slice(0, 80)
      // a search is one page of 100 matches from the server; the full list is at most 10 pages
      for (let page = 0; page < (term ? 1 : 10); page++) {
        const res: any = await sc.api.campaign('admin-list-participants', { limit: 100, ...(cursor ? { cursor } : {}), ...(term ? { q: term } : {}) })
        list.push(...(res?.participants ?? res?.result?.participants ?? []))
        cursor = typeof res?.next_cursor === 'string' && res.next_cursor ? res.next_cursor : null
        if (!cursor) break
      }
      return list.map((x: Record<string, unknown>) => ({ profileId: String(x.profile_id), name: String(x.alias ?? ''), groupId: typeof x.group_id === 'string' ? x.group_id : undefined, approvedPoints: Number(x.approved_points) || 0, reports: Number(x.approved_reports) || 0, lastAt: x.last_report_at ? Date.parse(String(x.last_report_at)) : undefined }))
    }),

    profiles: {
      async register(campaignId, prof, opts) {
        if (!cfg.turnstileSiteKey) throw new UnavailableError('ENROLLMENT_NOT_CONFIGURED')
        if (!opts?.challenge) throw new RejectedError('CHALLENGE_REQUIRED')
        needUuid(campaignId)
        const alias = prof.name.trim().slice(0, 50), groupId = prof.groupId ?? null
        const pending = creds.pendingEnrollment(campaignId, tab)
        const key = pending && pending.alias === alias && pending.groupId === groupId ? pending.key : creds.newEnrollmentKey()
        creds.rememberEnrollment(campaignId, { key, alias, groupId }, tab)
        let res
        try { res = await transport({ action: 'enroll-participant', campaign_id: campaignId, alias, group_id: groupId, challenge: opts.challenge, enrollment_key: key }) }
        catch { throw new UncertainError('ENROLLMENT_UNCERTAIN') }
        // ws-infra (R62): a 429 is refused before any write (the same key may be retried later); a 5xx may have landed.
        if (res.status === 429) throw new RateLimitedError((res.retryAfterMs ?? 0) / 1000)
        if (res.status >= 500) throw new UncertainError('ENROLLMENT_UNCERTAIN')
        if (res.status === 409 && res.data?.code === 'CAMPAIGN_NOT_ACTIVE') throw new RejectedError('CAMPAIGN_NOT_JOINABLE')
        if (res.status !== 201 || !UUID.test(res.data?.profile_id ?? '')) { if (res.status === 400) creds.clearEnrollment(campaignId, tab); throw new RejectedError(res.data?.code ?? 'ENROLLMENT_REFUSED') }
        const d = res.data
        const stored: creds.StoredProfile = { profileId: d.profile_id.toLowerCase(), runId: d.run_id, deviceToken: d.device_token, recoveryKey: d.recovery_key, name: alias, groupId: groupId ?? undefined, color: prof.color }
        creds.saveProfile(campaignId, stored, local)
        creds.clearEnrollment(campaignId, tab)
        return { id: stored.profileId, name: alias, groupId: stored.groupId, color: prof.color, restoreCode: d.recovery_key }
      },
      async restore(campaignId, code): Promise<Profile | null> {
        // F-02: a random mark of this device, kept before the call: if the answer is lost, only this device may get it again
        const k = `gm:live:recover:v1:${await sha256(code.trim())}`
        const mark = local.getItem(k) ?? crypto.randomUUID().replaceAll('-', '')
        try { local.setItem(k, mark) } catch { /* private mode: no second answer, the manager can send a new way in */ }
        let res
        try { res = await transport({ action: 'recover-profile', campaign_id: campaignId, recovery_key: code.trim(), device_mark: mark }) }
        catch { throw new UncertainError('RECOVERY_UNCERTAIN') }
        if (res.status === 400 || res.status === 403 || res.status === 404) return null
        if (res.status === 429) throw new RateLimitedError((res.retryAfterMs ?? 0) / 1000) // ws-infra (R62)
        if (res.status !== 200 || !UUID.test(res.data?.profile_id ?? '')) throw new UncertainError('RECOVERY_UNCERTAIN')
        const d = res.data
        const existing = creds.findProfile(campaignId, d.profile_id, local)
        const color = existing?.color ?? COLORS[creds.readStore(campaignId, local).profiles.length % 4]
        creds.saveProfile(campaignId, { profileId: d.profile_id.toLowerCase(), runId: d.run_id, deviceToken: d.device_token, recoveryKey: d.recovery_key, name: String(d.alias ?? ''), groupId: d.group_id ?? existing?.groupId, color }, local)
        return { id: d.profile_id.toLowerCase(), name: String(d.alias ?? ''), groupId: d.group_id ?? existing?.groupId, color, restoreCode: d.recovery_key }
      },
      assign: (campaignId, profileId, groupId) => run('write', async () => { await (await scopeFor(campaignId)).api.campaign('admin-assign-group', { profile_id: profileId, group_id: groupId || null }) }),
      adjust: (campaignId, profileId, delta, reason, request) => run('write', async () => {
        needUuid(campaignId); needUuid(profileId)
        const why = reason.trim()
        if (!Number.isSafeInteger(delta) || delta === 0 || delta < -5000 || delta > 5000 || why.length < 5 || why.length > 300) throw new RejectedError('INVALID_ADJUSTMENT')
        const c = ownerCache.get(campaignId)?.campaign ?? (await loadOwner(campaignId))
        if (!c.runId) throw new RejectedError('CAMPAIGN_NOT_ACTIVE')
        // One request id per (profile, delta, reason): an explicit retry after an uncertain answer cannot add twice.
        const k = `gm:live:adjust:v1:${campaignId}:${profileId}:${delta}:${await sha256(why)}`
        const requestId = request ?? tab.getItem(k) ?? crypto.randomUUID()
        if (!request) tab.setItem(k, requestId)
        const res = await (await scopeFor(campaignId)).api.campaign('admin-adjust-score', { run_id: c.runId, profile_id: profileId, request_id: requestId, delta, reason: why })
        const x = res?.correction
        if (!x || typeof x.already_applied !== 'boolean' || !Number.isSafeInteger(x.current_points)) throw new UncertainError()
        tab.removeItem(k)
        return { points: x.current_points, replayed: x.already_applied }
      }),
      // the daily surprise is one ticket for the raffle a day (server: gm_claim_daily_surprise)
      surprise: (campaignId, profileId) => run('write', async () => {
        const p = creds.findProfile(campaignId, profileId, local)
        if (!p) throw new ForbiddenError()
        const x = await participantFor(campaignId, p).claimDailyTicket({ confirmed: true })
        return { fresh: x.claimed }
      }),
      // R48: private personal goal on the server. Until the server reports goal_enabled, the goal stays in this browser.
      async goal(campaignId, profileId) {
        const p = creds.findProfile(campaignId, profileId, local)
        if (!p) throw new ForbiddenError()
        let res
        try { res = await transport({ action: 'participant-progress', run_id: p.runId, profile_id: p.profileId, device_token: p.deviceToken }) } catch { throw new NetworkError() }
        if (res.status === 403) throw new ForbiddenError()
        const g = res.status === 200 ? res.data?.progress : undefined
        if (!g || typeof g.goal_enabled !== 'boolean') return { server: false, enabled: true, goal: null }
        return { server: true, enabled: g.goal_enabled, goal: validGoal(g.goal) ? g.goal : null }
      },
      async setGoal(campaignId, profileId, goal) {
        if (goal !== null && !validGoal(goal)) throw new RejectedError('INVALID_GOAL')
        const p = creds.findProfile(campaignId, profileId, local)
        if (!p) throw new ForbiddenError()
        let res
        try { res = await transport({ action: 'participant-set-goal', run_id: p.runId, profile_id: p.profileId, device_token: p.deviceToken, goal }) } catch { throw new NetworkError() }
        if (res.status === 409) throw res.data?.code === 'MODULE_LOCKED' ? new UnavailableError('PERSONAL_GOAL_NOT_CONNECTED') : new RejectedError('PERSONAL_GOAL_OFF')
        if (res.status === 403) throw new ForbiddenError()
        if (res.status === 400) throw new RejectedError('INVALID_GOAL')
        if (res.status !== 200 || !(res.data?.goal === null || validGoal(res.data?.goal))) throw new UnavailableError('PERSONAL_GOAL_NOT_CONNECTED')
        return res.data.goal
      },
    },

    features: {
      list: (campaignId) => run('read', async () => featuresFromModules((await (await scopeFor(campaignId)).api.campaign('admin-get-modules'))?.modules?.effective)),
      set: (campaignId, id: FeatureId, enabled) => run('write', async () => {
        const module = featureModule(id)
        if (!module) throw new UnavailableError('FEATURE_NOT_IN_SERVER')
        const res = await (await scopeFor(campaignId)).api.campaign('admin-set-modules', { overrides: { [module]: enabled } })
        return featuresFromModules(res?.modules?.effective ?? { [module]: enabled }).find((f) => f.id === id)!
      }),
    },

    team: {
      list: (campaignId) => run('read', async () => {
        const r = await (await scopeFor(campaignId)).api.workspace('team-list')
        const role = (x: unknown): StaffRole => (x === 'manager' || x === 'guide' ? x : 'viewer')
        return {
          staff: (r?.staff ?? []).map((s: Record<string, unknown>) => ({ userId: String(s.user_id), role: role(s.role), groupId: typeof s.group_id === 'string' ? s.group_id : undefined, permissions: Array.isArray(s.permissions) ? (s.permissions as string[]) : [], active: s.active !== false, ...(typeof s.email === 'string' && s.email ? { email: s.email } : {}) })),
          invites: (r?.invites ?? []).map((i: Record<string, unknown>) => ({ id: String(i.id), email: String(i.email), role: role(i.role), groupId: typeof i.group_id === 'string' ? i.group_id : undefined, expiresAt: String(i.expires_at) })),
        }
      }),
      invite: (campaignId, v) => run('write', async () => {
        const r = await (await scopeFor(campaignId)).api.workspace('team-invite', { email: v.email.trim().toLowerCase(), role: v.role, group_id: v.role === 'guide' ? v.groupId ?? null : null, permissions: ROLE_PERMS[v.role] })
        if (typeof r?.invite_token !== 'string' || !/^[a-f0-9]{64}$/.test(r.invite_token)) throw new UncertainError('INVALID_ACK')
        return { token: r.invite_token }
      }),
      revoke: (campaignId, userId) => run('write', async () => { await (await scopeFor(campaignId)).api.workspace('team-revoke', { user_id: userId }) }),
      cancelInvite: (campaignId, inviteId) => run('write', async () => { await (await scopeFor(campaignId)).api.workspace('team-cancel-invite', { invite_id: inviteId }) }),
      accept: (token) => run('write', async () => {
        if (!/^[a-f0-9]{64}$/.test(token)) throw new RejectedError('INVALID_INVITE')
        const r = await (await acct()).api.workspace('team-accept', { invite_token: token })
        if (!UUID.test(r?.campaign_id ?? '')) throw new UncertainError('INVALID_ACK')
        return { campaignId: r.campaign_id, role: r.role === 'manager' || r.role === 'guide' ? r.role : 'viewer' }
      }),
      mine: () => run('read', async () => {
        const r = await (await acct()).api.workspace('my-campaigns')
        return (Array.isArray(r) ? r : []).filter((x: Record<string, unknown>) => UUID.test(String(x.id))).map(staffCampaign)
      }),
      overview: (campaignId) => run('read', async () => {
        const r = await (await scopeFor(campaignId)).api.workspace('team-dashboard')
        if (r?.id !== campaignId) throw new UncertainError('INVALID_ACK')
        const n = (x: unknown) => (Number.isFinite(Number(x)) ? Number(x) : 0)
        return { ...staffCampaign(r), ...(typeof r.group_name === 'string' ? { groupName: r.group_name } : {}), ...(typeof r.org_kind === 'string' ? { orgKind: r.org_kind } : {}), ...(typeof r.run_id === 'string' && UUID.test(r.run_id) ? { runId: r.run_id } : {}), status: String(r.status ?? ''), startsAt: r.starts_at ?? undefined, endsAt: r.ends_at ?? undefined, participants: n(r.participants), pending: n(r.pending), points: n(r.points), impact: Object.fromEntries(Object.entries(r.impact ?? {}).map(([k, v]) => [k, n(v)])) }
      }),
      people: (campaignId) => run('read', async () => {
        const api = (await scopeFor(campaignId)).api, out: { id: string; name: string }[] = []
        let last: Record<string, unknown> | undefined
        for (let page = 0; page < 6; page++) { // pages of 50, the newest first
          const r = await api.workspace('team-participants', last ? { before_at: last.created_at, before_id: last.id } : {})
          const list: Record<string, unknown>[] = Array.isArray(r) ? r : []
          out.push(...list.map((x) => ({ id: String(x.id), name: String(x.alias ?? '') })))
          if (list.length < 50) break
          last = list[list.length - 1]
        }
        return out.sort((a, b) => a.name.localeCompare(b.name, 'he'))
      }),
      queue: (campaignId) => run('read', async () => {
        const r = await (await scopeFor(campaignId)).api.workspace('team-queue')
        return (Array.isArray(r) ? r : []).map((q: Record<string, unknown>) => ({ id: String(q.id), task: String(q.mission_title ?? ''), alias: String(q.participant_alias ?? ''), groupId: typeof q.group_id === 'string' ? q.group_id : undefined, quantity: Number(q.quantity) || 1, at: String(q.created_at), ...(q.has_proof === true ? { hasProof: true } : {}) }))
      }),
    },
    control: {
      async mfaState() {
        const lv = await deps.session.mfa.level()
        if (lv.current === 'aal2') return { status: 'ok' as const }
        const f = await deps.session.mfa.verifiedTotp()
        return f.length ? { status: 'verify' as const, factorId: f[0] } : { status: 'ok' as const, optional: true as const }
      },
      enrollMfa: () => deps.session.mfa.enroll(),
      async verifyMfa(factorId, code) {
        if (!/^\d{6}$/.test(code)) throw new RejectedError('MFA_CODE')
        try { await deps.session.mfa.verify(factorId, code) } catch { throw new RejectedError('MFA_CODE') }
      },
      setEmergency: (name) => run('write', async () => { await (await acct()).api.control('emergency-set', { name }) }),
      overview: () => run('read', async () => {
        const r = await (await acct()).api.control('overview')
        const n = (x: unknown) => Number(x) || 0
        return { campaigns: n(r?.campaigns), active: n(r?.active), organizations: n(r?.organizations), verifiedAgorot: n(r?.verified_amount_agorot), pendingReports: n(r?.pending_reports) }
      }),
      health: () => run('read', async () => {
        const r = await (await acct()).api.health()
        const n = (x: unknown) => Number(x) || 0
        return { snapshotDue: n(r?.snapshot_due), snapshotFailures: n(r?.snapshot_failures), paymentPending: n(r?.payment_pending), verifiedUnapplied: n(r?.verified_unapplied), suspendedAccounts: n(r?.suspended_accounts), grants: n(r?.complimentary_grants) }
      }),
      accounts: (offset) => run('read', async () => {
        const r = await (await acct()).api.accounts({ limit: 50, offset })
        return {
          items: (r?.items ?? []).map((x: Record<string, unknown>) => ({ id: String(x.id), ownerId: String(x.owner_id), name: String(x.display_name ?? ''), createdAt: String(x.created_at), suspended: x.suspended === true })),
          next: Number.isSafeInteger(r?.next_offset) ? r.next_offset : null,
        }
      }),
      suspend: (userId, suspended, reason) => run('write', async () => {
        if (reason.trim().length < 5) throw new RejectedError('REASON_REQUIRED')
        await (await acct()).api.suspend({ user_id: userId, suspended, reason: reason.trim() })
      }),
      campaigns: () => run('read', async () => {
        const r = await (await acct()).api.control('campaigns')
        return (Array.isArray(r) ? r : []).map((x: Record<string, unknown>) => ({ id: String(x.id), name: String(x.name ?? ''), status: String(x.status ?? ''), plan: String(x.plan_code ?? ''), createdAt: String(x.created_at) }))
      }),
      campaign: (id) => run('read', async () => {
        needUuid(id)
        const x = await (await acct()).api.control('campaign', { campaign_id: id })
        if (x?.id !== id) throw new UncertainError('INVALID_ACK')
        return { id, name: String(x.name ?? ''), slug: String(x.slug ?? ''), status: String(x.status ?? ''), plan: String(x.plan_code ?? ''), createdAt: '', endsAt: x.ends_at ?? undefined, deadlineAt: x.deadline_at ?? undefined, capacity: Number(x.capacity) || undefined, pending: Number(x.pending) || 0, staff: Number(x.staff) || 0, paidAgorot: Number(x.paid_agorot) || 0 }
      }),
      extend: (id, endsAt, reason) => run('write', async () => {
        needUuid(id)
        if (reason.trim().length < 5) throw new RejectedError('REASON_REQUIRED')
        await (await acct()).api.control('extend', { campaign_id: id, ends_at: new Date(endsAt).toISOString(), reason: reason.trim() })
      }),
      discounts: (id) => run('read', async () => {
        needUuid(id)
        const r = await (await acct()).api.control('discounts', { campaign_id: id })
        return (Array.isArray(r) ? r : []).map((x: Record<string, unknown>) => ({ code: String(x.code), percent: (Number(x.basis_points) || 0) / 100, expiresAt: typeof x.expires_at === 'string' ? x.expires_at : undefined, version: Number(x.version) || 0 }))
      }),
      saveDiscount: (id, v) => run('write', async () => {
        needUuid(id)
        const reason = v.reason.trim()
        if (reason.length < 5) throw new RejectedError('REASON_REQUIRED')
        const bp = Math.round(v.percent * 100)
        if (!Number.isSafeInteger(bp) || bp < 0 || bp > 9000) throw new RejectedError('DISCOUNT_RANGE')
        if (bp > 0 && !v.expiresAt) throw new RejectedError('DISCOUNT_EXPIRY')
        await (await acct()).api.control('discount-save', { campaign_id: id, code: v.code, basis_points: bp, expires_at: bp > 0 ? dayStartIso(v.expiresAt) : null, version: v.version, reason })
      }),
      grant: (id, v) => run('write', async () => {
        needUuid(id)
        const reason = v.reason.trim()
        if (reason.length < 5) throw new RejectedError('REASON_REQUIRED')
        if (!Number.isSafeInteger(v.days) || v.days < 1 || v.days > 30) throw new RejectedError('GRANT_DAYS')
        const key = `gm:live:grant:v1:${id}:${v.plan}:${v.days}:${reason}`
        let rid = tab.getItem(key)
        if (!rid || !UUID.test(rid)) { rid = crypto.randomUUID(); tab.setItem(key, rid) }
        const r = await (await acct()).api.control('grant', { campaign_id: id, request_id: rid, plan_code: v.plan, days: v.days, reason })
        if (typeof r?.deadline_at !== 'string') throw new UncertainError('INVALID_ACK')
        tab.removeItem(key)
        return { deadlineAt: r.deadline_at, replayed: r.replayed === true }
      }),
      setCapacity: (id, limit, reason) => run('write', async () => {
        needUuid(id)
        const r = await (await acct()).api.control('capacity-set', { campaign_id: id, limit, reason })
        if (r?.participant_limit !== limit) throw new UncertainError('INVALID_ACK')
        return limit
      }),
      recordPayment: (id, v) => run('write', async () => {
        needUuid(id)
        const receipt = v.receipt.trim()
        if (!Number.isSafeInteger(v.amountAgorot) || v.amountAgorot < 100) throw new RejectedError('INVALID_AMOUNT')
        if (receipt.length < 2) throw new RejectedError('REASON_REQUIRED')
        const key = `gm:live:paid-outside:v1:${id}:${v.plan}:${v.amountAgorot}:${v.method}:${receipt}`
        let rid = tab.getItem(key)
        if (!rid || !UUID.test(rid)) { rid = crypto.randomUUID(); tab.setItem(key, rid) }
        const r = await (await acct()).api.control('payment-record', { campaign_id: id, request_id: rid, plan_code: v.plan, amount_agorot: v.amountAgorot, method: v.method, receipt })
        if (!UUID.test(String(r?.order_id ?? ''))) throw new UncertainError('INVALID_ACK')
        tab.removeItem(key)
        return { replayed: r.replayed === true }
      }),
      prices: () => run('read', async () => {
        const r = await (await acct()).api.prices()
        return (Array.isArray(r) ? r : []).map((x: Record<string, unknown>) => ({ code: String(x.code), amountAgorot: Number(x.amount_agorot) || 0, version: Number(x.version) || 0 }))
      }),
    },
    results: {
      preview: (campaignId) => run('read', async () => {
        if (!cfg.accepted?.results) throw new UnavailableError('RESULTS_NOT_ACCEPTED')
        return resultsFromServer(await (await scopeFor(campaignId)).results.preview())
      }),
      approve: (campaignId, v) => run('write', async () => {
        if (!cfg.accepted?.results) throw new UnavailableError('RESULTS_NOT_ACCEPTED')
        // One request id per (campaign, digest, version): an explicit retry after an uncertain answer is the same request.
        const k = `gm:live:results:v1:${campaignId}:${v.digest}:${v.version}`
        const requestId = tab.getItem(k) ?? crypto.randomUUID()
        tab.setItem(k, requestId)
        const res = resultsFromServer(await (await scopeFor(campaignId)).results.approve({ confirmed: true, requestId, digest: v.digest, version: v.version }))
        tab.removeItem(k)
        return res
      }),
    },
    media: {
      upload: (campaignId, kind, file) => run('write', async () => {
        if (!cfg.accepted?.publicMedia) throw new UnavailableError('MEDIA_NOT_ACCEPTED')
        needUuid(campaignId)
        let blob: Blob
        try { blob = await prepareCampaignMedia(file, kind) } catch (e) { throw new RejectedError((e as Error).message === 'REQUEST_TOO_LARGE' ? 'IMAGE_TOO_LARGE' : 'INVALID_IMAGE') }
        const res = await uploadCampaignMedia({ supabaseUrl: cfg.projectUrl, publishableKey: cfg.publishableKey, getAccessToken: async () => (await deps.session.read())?.accessToken ?? null, campaignId, kind, file: blob, requestId: crypto.randomUUID(), fetcher: fetchImpl })
        return res.public_url
      }),
    },
    studio: createLiveStudio({ run, scopeFor, acct, proSave: !!cfg.accepted?.studioPro }),
    // ---- ws-generator: R57 actions on campaign-api, owner from the verified token; off unless the build accepted 'generator'.
    generator: createLiveGenerator({ call: (kind, action, body) => run(kind, async () => (await acct()).api.campaign(action, body)), accepted: !!cfg.accepted?.generator }),
    // ws-commerce (R60): organiser purchase journeys and the platform admin console.
    commerce: createLiveCommerce({ cfg, fetchImpl, tab, readToken: async () => (await deps.session.read())?.accessToken ?? null }),
    admin: createLiveAdmin({ cfg, fetchImpl, tab, readToken: async () => (await deps.session.read())?.accessToken ?? null, mfa: deps.session.mfa }),
    billing: {
      checkout: (campaignId, plan, opts) => run('write', () => billing.checkout(campaignId, plan, opts)),
      quote: (campaignId) => run('read', () => billing.quote(campaignId)),
      status: (orderId, fresh) => run('read', () => billing.status(orderId, fresh)),
    },
  }
  return api
}

export { taskFromMission }
