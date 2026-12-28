/**
 * Contract tests: web live adapter ↔ vendored R37 integration runtime, with a mocked transport.
 * This is NOT database, Edge, Turnstile or browser acceptance. It proves the web side keeps the contracts:
 * idempotent create, enrollment key handling, report UUID retry, honest unavailability, no demo fallback.
 */
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { readLiveConfig } from '../src/config/live'
import { liveCapabilities } from '../src/api'
import { createLiveAdapter, mapError } from '../src/api/live/liveAdapter'
import { canonical, draftFromInput, fromSnapshotV2, templateFromServer, taskFromMission } from '../src/api/live/mappers'
import { jwtSessionId } from '../src/api/live/session'
import { ForbiddenError, NetworkError, RejectedError, UnavailableError, UncertainError, type CampaignInput } from '../src/api/contracts'

const URL_ = 'https://abcdefghijklmnop.supabase.co/'
const KEY = 'sb_publishable_test_key_123'
const U = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const USER = U(1), SESSION = U(2), CAMPAIGN = U(10), RUN = U(11), MISSION = U(12), PROFILE = U(13)
const TOKEN = 'a'.repeat(64)

class MemStorage implements Storage {
  m = new Map<string, string>()
  get length() { return this.m.size }
  clear() { this.m.clear() }
  getItem(k: string) { return this.m.get(k) ?? null }
  key(i: number) { return [...this.m.keys()][i] ?? null }
  removeItem(k: string) { this.m.delete(k) }
  setItem(k: string, v: string) { this.m.set(k, String(v)) }
}

type Handler = (body: Record<string, any>, url: string, init: RequestInit) => Response | Promise<Response>
function harness(handlers: Record<string, Handler>, opts: { turnstile?: boolean; auto?: boolean; results?: boolean; billing?: boolean; proof?: boolean } = {}) {
  const calls: { url: string; body: Record<string, any> | null; headers: Record<string, string> }[] = []
  const fetchImpl = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = String(input)
    const body = init.body ? JSON.parse(String(init.body)) : null
    calls.push({ url, body, headers: Object.fromEntries(new Headers(init.headers).entries()) })
    const key = body?.action ?? (url.includes('/storage/v1/object/public/') ? 'snapshot' : 'unknown')
    const h = handlers[key]
    if (!h) return new Response(JSON.stringify({ error: 'unexpected ' + key }), { status: 400 })
    return h(body ?? {}, url, init)
  }) as unknown as typeof fetch
  let session: any = { userId: USER, sessionId: SESSION, accessToken: 'header.payload.sig', email: 'a@b.co', emailVerified: true, name: 'מנהלת' }
  const local = new MemStorage(), tab = new MemStorage()
  const api = createLiveAdapter({ projectUrl: URL_, publishableKey: KEY, turnstileSiteKey: opts.turnstile === false ? null : '0x4AAAAAAAtestsitekey', publicOrigin: null, accepted: { autoApproval: !!opts.auto, results: !!opts.results, billing: !!opts.billing, privateProof: !!opts.proof } }, {
    fetchImpl, local, tab,
    session: { read: async () => session, signInWithGoogle: vi.fn(), signInWithPassword: vi.fn(), signUp: vi.fn(), signOut: vi.fn() } as any,
  })
  return { api, calls, local, tab, setSession: (s: any) => { session = s } }
}
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } })
const record = (over: Record<string, unknown> = {}) => ({ id: CAMPAIGN, slug: 'tribes-war-2026', name: 'מלחמת השבטים', status: 'DRAFT', org_kind: 'youth', plan_code: 'free', goal_unit: 'נקודות', goal_amount: 5000, competition: 'group', theme_key: 'branch', description: '', name_privacy: 'hidden', version: 3, created_at: '2026-12-01T10:00:00Z', duration_hours: 72, groups: [{ id: U(20), name: 'אש', color: 'spark' }, { id: U(21), name: 'מים', color: 'sky' }], entitlement: { plan_code: 'free', participant_limit: 10, starts_at: null, ends_at: null, run_id: RUN, run_status: 'ACTIVE' }, ...over })
const catalog = { catalog: { campaign_id: CAMPAIGN, editable: true, missions: [{ id: MISSION, title: 'פרק תהילים', points_per_step: 5, verify_mode: 'MANUAL', is_active: true, version: 2, task_kind: 'tehillim', repeat_mode: 'DAILY', daily_limit: 10, is_special: false, description: '' }] } }
const input = (over: Partial<CampaignInput> = {}): CampaignInput => ({
  slug: 'tribes-war-2026', name: 'מלחמת השבטים', orgKind: 'youth', template: 'goodday', description: 'יום אחד', taskKinds: ['good-deed'], competition: 'group',
  groups: [{ id: 'g1', name: 'אש', color: 'spark' }, { id: 'g2', name: 'מים', color: 'sky' }], startsAt: new Date().toISOString(), durationHours: 24, plan: 'free',
  goal: { label: 'מעשים טובים', target: 5000 },
  tasks: [{ id: 't1', kind: 'good-deed', title: 'מילה טובה', points: 5, repeat: 'unlimited', approval: 'auto', active: true }, { id: 't2', kind: 'volunteer', title: 'כבוי', points: 1, repeat: 'once', approval: 'manual', active: false }],
  ...over,
})

describe('deployment config', () => {
  it('accepts only an https *.supabase.co origin with a publishable key', () => {
    expect(readLiveConfig({ VITE_GM_SUPABASE_URL: URL_, VITE_GM_PUBLISHABLE_KEY: KEY })?.projectUrl).toBe(URL_)
    expect(readLiveConfig({ VITE_GM_SUPABASE_URL: URL_, VITE_GM_PUBLISHABLE_KEY: 'sb_secret_x' })).toBeNull()
    expect(readLiveConfig({ VITE_GM_SUPABASE_URL: 'http://x.supabase.co', VITE_GM_PUBLISHABLE_KEY: KEY })).toBeNull()
    expect(readLiveConfig({ VITE_GM_SUPABASE_URL: 'https://evil.example/', VITE_GM_PUBLISHABLE_KEY: KEY })).toBeNull()
    expect(readLiveConfig({})).toBeNull()
  })
  it('the synchronous capability facts match the adapter (no drift between the two)', () => {
    for (const turnstile of [true, false]) {
      const h = harness({}, { turnstile })
      expect(liveCapabilities({ projectUrl: URL_, publishableKey: KEY, turnstileSiteKey: turnstile ? '0x4AAAAAAAtestsitekey' : null, publicOrigin: null, accepted: { autoApproval: false, publicMedia: false, results: false } })).toEqual(h.api.capabilities)
    }
  })
  it('reads the session id from the JWT claim, not a fresh UUID', () => {
    const payload = btoa(JSON.stringify({ session_id: SESSION, sub: USER })).replace(/=+$/, '')
    expect(jwtSessionId(`h.${payload}.s`)).toBe(SESSION)
    expect(jwtSessionId('garbage')).toBeNull()
  })
})

describe('mappers', () => {
  it('R105: an operator write refused for a stale second factor keeps its code (the control page asks for the code), other 403 stay "forbidden"', async () => {
    let code = 'REAUTH_REQUIRED'
    const { api } = harness({ 'control-account-suspend': () => json({ code }, 403), 'control-grant': () => json({ code }, 403), 'control-extend': () => json({ code }, 403), 'control-discount-save': () => json({ code }, 403) })
    const writes = () => [
      api.control.suspend(USER, true, 'סיבה טובה'), api.control.grant(CAMPAIGN, { plan: 'regular', days: 3, reason: 'סיבה טובה' }),
      api.control.extend(CAMPAIGN, '2027-01-05T10:00', 'סיבה טובה'), api.control.saveDiscount(CAMPAIGN, { code: 'regular', percent: 10, expiresAt: '2027-01-05', version: 0, reason: 'סיבה טובה' }),
    ]
    for (const p of writes()) await expect(p).rejects.toMatchObject({ code: 'REAUTH_REQUIRED' })
    code = 'FORBIDDEN'
    for (const p of writes()) await expect(p).rejects.toBeInstanceOf(ForbiddenError)
  })
  it('maps legacy themes and keeps unknown ones safe', () => {
    expect(templateFromServer('midnight')).toBe('night')
    expect(templateFromServer('goodday')).toBe('goodday')
    expect(templateFromServer('<script>')).toBe('branch')
  })
  it('treats only an explicit AUTO_TRUSTED mission as automatic', () => {
    expect(taskFromMission({ id: MISSION, verify_mode: 'MANUAL' }).approval).toBe('manual')
    expect(taskFromMission({ id: MISSION }).approval).toBe('manual')
    expect(taskFromMission({ id: MISSION, verify_mode: 'AUTO_TRUSTED' }).approval).toBe('auto')
  })
  it('builds the R35 draft: MANUAL review, active tasks only, groups only for group competition', () => {
    const d = draftFromInput(input())
    expect(d.tasks).toHaveLength(1)
    expect(d.tasks[0].approval).toBe('MANUAL')
    expect(d.groups).toHaveLength(2)
    expect(d.duration_hours).toBe(24)
    expect(d.start_mode).toBe('now')
    expect(draftFromInput(input({ competition: 'none' })).groups).toHaveLength(0)
    expect(canonical({ b: 1, a: [2, { d: 1, c: 2 }] })).toBe('{"a":[2,{"c":2,"d":1}],"b":1}')
  })
  it('maps the public snapshot without inventing private fields', () => {
    const v = fromSnapshotV2(snap())
    expect(v.campaign.source).toBe('public')
    expect(v.campaign.entitlement.maxParticipants).toBe(0)
    expect(v.campaign.state).toBe('active')
    expect(v.snapshot.goalValue).toBe(42)
    expect(v.snapshot.feed[0].name).toBe('משתתף/ת')
    expect(v.features.find((f) => f.id === 'raffle-tickets')?.legalApproved).toBe(false)
    expect(v.features.find((f) => f.id === 'bonus')?.enabled).toBe(false)
  })
})

function snap(over: Record<string, unknown> = {}) {
  return { version: 2, slug: 'tribes-war-2026', generated_at: new Date(Date.now() - 30_000).toISOString(), campaign: { id: CAMPAIGN, name: 'מלחמת השבטים', status: 'RUNNING', theme_key: 'goodday', starts_at: new Date(Date.now() - 3600_000).toISOString(), end_at: new Date(Date.now() + 20 * 3600_000).toISOString(), goal: 5000, goal_unit: 'מעשים', name_privacy: 'hidden' }, totals: { participants: 7, points: 120, approved_reports: 30, goal_impact: 42 }, groups: [{ id: U(20), name: 'אש', color: 'spark', points: 80 }], missions: [{ id: MISSION, title: 'פרק', task_kind: 'tehillim', repeat_mode: 'daily', daily_limit: 10, verify_mode: 'MANUAL' }], feed: [{ mission: 'פרק', points: 5, group_id: U(20), minute: new Date(Date.now() - 300_000).toISOString() }], people: [], modules: { goal_progress: true, group_leaderboard: true, raffle_tickets: false }, ...over }
}

describe('manager journey', () => {
  let h: ReturnType<typeof harness>
  beforeEach(() => {
    h = harness({
      'get-admin-campaign': () => json({ campaign: record() }),
      'admin-mission-catalog': () => json(catalog),
      'list-my-campaigns': () => json({ campaigns: [record()] }),
    })
  })
  it('lists owned campaigns through the account scope with bearer + publishable key', async () => {
    const list = await h.api.campaigns.list()
    expect(list[0]).toMatchObject({ id: CAMPAIGN, state: 'draft', demo: false, source: 'owner' })
    const call = h.calls[0]
    expect(call.url).toBe(`${URL_}functions/v1/campaign-api`)
    expect(call.headers.authorization).toBe('Bearer header.payload.sig')
    expect(call.headers.apikey).toBe(KEY)
  })
  it('create: an uncertain answer keeps ONE intent; the identical retry reuses id and draft; success clears it', async () => {
    let attempt = 0
    const ids: string[] = []
    const drafts: string[] = []
    h = harness({
      'create-campaign': (b) => { ids.push(b.client_request_id); drafts.push(canonical(b.draft)); attempt++; if (attempt === 1) throw new TypeError('network'); return json({ campaign_id: CAMPAIGN, status: 'DRAFT', replayed: true }) },
      'admin-set-slug': () => json({ campaign: { id: CAMPAIGN, slug: 'tribes-war-2026', unchanged: true } }),
      'get-admin-campaign': () => json({ campaign: record() }),
      'admin-mission-catalog': () => json(catalog),
    })
    await expect(h.api.campaigns.create(input())).rejects.toBeInstanceOf(UncertainError)
    const c = await h.api.campaigns.create(input())
    expect(c.id).toBe(CAMPAIGN)
    expect(ids[0]).toBe(ids[1])
    expect(drafts[0]).toBe(drafts[1])
    expect(JSON.parse(h.tab.getItem('gm:live:create:v1')!)).toEqual({})
    await h.api.campaigns.create(input({ name: 'קמפיין אחר' })).catch(() => {})
    expect(ids[2]).not.toBe(ids[0])
  })
  it('update refuses fields the server cannot store BEFORE writing anything', async () => {
    await h.api.campaigns.get(CAMPAIGN)
    const before = h.calls.length
    await expect(h.api.campaigns.update(CAMPAIGN, { coverUrl: 'data:image/png;base64,AAAA', name: 'שם חדש' })).rejects.toBeInstanceOf(UnavailableError)
    expect(h.calls.length).toBe(before)
  })
  it('update sends expected_version and saves only changed missions with their versions', async () => {
    const saved: any[] = []
    h = harness({
      'get-admin-campaign': () => json({ campaign: record() }),
      'admin-mission-catalog': () => json(catalog),
      'admin-update-campaign': (b) => { saved.push(b); return json({ campaign: record({ version: 4 }) }) },
      'admin-save-draft-mission': (b) => { saved.push(b); return json({ mission: { mission_id: b.mission_id, version: 3 } }) },
    })
    const c = (await h.api.campaigns.get(CAMPAIGN))!
    await h.api.campaigns.update(CAMPAIGN, { name: 'שם חדש', tasks: [{ ...c.tasks[0], points: 7 }, { id: 'new1', kind: 'good-deed', title: 'חדשה', points: 3, repeat: 'unlimited', approval: 'manual', active: true }] })
    expect(saved[0]).toMatchObject({ action: 'admin-update-campaign', expected_version: 3, patch: { name: 'שם חדש' }, campaign_id: CAMPAIGN })
    expect(saved[1]).toMatchObject({ action: 'admin-save-draft-mission', mission_id: MISSION, expected_version: 2, spec: { points_per_step: 7 } })
    expect(saved[1].spec.verify_mode).toBe('MANUAL') // explicit; the pre-R39 server accepts MANUAL only
    expect(saved[2]).toMatchObject({ expected_version: 0, spec: { verify_mode: 'MANUAL', task_kind: 'good-deed', activity_key: 'kindness' } })
    expect(saved[2].mission_id).toMatch(/^[0-9a-f-]{36}$/)
  })
  it('paid activation and checkout are honestly unavailable, never a fake success', async () => {
    h = harness({ 'get-admin-campaign': () => json({ campaign: record({ plan_code: 'regular' }) }), 'admin-mission-catalog': () => json(catalog) })
    await expect(h.api.campaigns.setState(CAMPAIGN, 'active')).rejects.toBeInstanceOf(UnavailableError)
    await expect(h.api.billing.checkout(CAMPAIGN, 'regular')).rejects.toBeInstanceOf(UnavailableError)
    expect(h.calls.some((c) => c.url.includes('grow-make-billing'))).toBe(false)
  })
  describe('hosted checkout (Grow page via Make), when the deployment accepted billing', () => {
    const ORDER = U(30)
    const buyer = { name: '  ישראל   ישראלי ', phone: '050-123 4567' }
    const pay = 'https://pay.grow.example/abc'
    it('opens one order, redirects to the provider page and keeps the same request id on retry', async () => {
      const seen: Record<string, any>[] = []
      h = harness({ 'create-checkout': (b) => { seen.push(b); return json({ order_id: ORDER, state: 'PENDING', amount_agorot: 24900, checkout_url: pay }) } }, { billing: true })
      const r = await h.api.billing.checkout(CAMPAIGN, 'regular', { buyer })
      expect(r).toEqual({ status: 'redirect', url: pay, orderId: ORDER, amountAgorot: 24900 })
      expect(seen[0]).toMatchObject({ action: 'create-checkout', campaign_id: CAMPAIGN, plan_code: 'regular', upgrade: false, buyer_name: 'ישראל ישראלי', buyer_phone: '0501234567' })
      expect(h.calls[0].url).toBe(URL_ + 'functions/v1/grow-make-billing')
      expect(h.calls[0].headers.authorization).toBe('Bearer header.payload.sig')
      await h.api.billing.checkout(CAMPAIGN, 'regular', { buyer })
      expect(seen[1].request_id).toBe(seen[0].request_id)
      expect(JSON.parse(h.local.getItem('gm:live:pay:v1')!)).toMatchObject({ orderId: ORDER, campaignId: CAMPAIGN, plan: 'regular' })
    })
    it('refuses bad buyer details and plans that are not sold here before any request', async () => {
      h = harness({}, { billing: true })
      await expect(h.api.billing.checkout(CAMPAIGN, 'regular', { buyer: { name: '', phone: '0501234567' } })).rejects.toMatchObject({ code: 'BUYER_NAME' })
      await expect(h.api.billing.checkout(CAMPAIGN, 'regular', { buyer: { name: 'ישראל כהן', phone: '12' } })).rejects.toMatchObject({ code: 'BUYER_PHONE' })
      await expect(h.api.billing.checkout(CAMPAIGN, 'org', { buyer })).rejects.toMatchObject({ code: 'PLAN_NOT_FOR_SALE' })
      expect(h.calls).toHaveLength(0)
    })
    it('never treats a link outside https, or a missing order, as a checkout', async () => {
      h = harness({ 'create-checkout': () => json({ order_id: ORDER, state: 'PENDING', amount_agorot: 24900, checkout_url: 'javascript:alert(1)' }) }, { billing: true })
      await expect(h.api.billing.checkout(CAMPAIGN, 'regular', { buyer })).rejects.toBeInstanceOf(UnavailableError)
      expect(h.local.getItem('gm:live:pay:v1')).toBeNull()
    })
    it('maps a conflicting open order and an unclear answer honestly', async () => {
      h = harness({ 'create-checkout': () => json({ error: 'x', code: 'CONFLICT' }, 409) }, { billing: true })
      await expect(h.api.billing.checkout(CAMPAIGN, 'extended', { buyer, upgrade: true })).rejects.toMatchObject({ code: 'CHECKOUT_CONFLICT' })
      h = harness({ 'create-checkout': () => json({ error: 'x', code: 'UNAVAILABLE' }, 503) }, { billing: true })
      await expect(h.api.billing.checkout(CAMPAIGN, 'regular', { buyer })).rejects.toBeInstanceOf(UncertainError)
    })
    it('reads the order state only from the server, and a settled order frees the next purchase', async () => {
      let state = 'PENDING'
      const ids: string[] = []
      h = harness({
        'create-checkout': (b) => { ids.push(b.request_id); return json({ order_id: ORDER, state: 'PENDING', amount_agorot: 24900, checkout_url: pay }) },
        'payment-status': () => json({ order: { order_id: ORDER, state, amount_agorot: 24900, plan_code: 'regular', activated: state === 'VERIFIED' } }),
      }, { billing: true })
      await h.api.billing.checkout(CAMPAIGN, 'regular', { buyer })
      expect(await h.api.billing.status(ORDER)).toMatchObject({ state: 'PENDING', activated: false })
      state = 'VERIFIED'
      expect(await h.api.billing.status(ORDER)).toEqual({ orderId: ORDER, state: 'VERIFIED', activated: true, plan: 'regular', amountAgorot: 24900 })
      await h.api.billing.checkout(CAMPAIGN, 'regular', { buyer })
      expect(ids[1]).not.toBe(ids[0])
    })
    it('a verified purchase waits for the organiser, who activates it within the 30-day window', async () => {
      const credit = { order_id: ORDER, plan_code: 'regular', activate_by: '2027-01-09T22:00:00Z' }
      const calls: Record<string, any>[] = []
      h = harness({
        'get-admin-campaign': () => json({ campaign: record({ status: 'DRAFT', paid_credit: credit }) }), 'admin-mission-catalog': () => json(catalog),
        'activate-paid': (b) => { calls.push(b); return json({ entitlement: { run_id: RUN, kind: 'INITIAL' } }) },
        'payment-status': () => json({ order: { order_id: ORDER, state: 'VERIFIED', amount_agorot: 24900, plan_code: 'regular', activated: false, activate_by: credit.activate_by } }),
      }, { billing: true })
      const c = await h.api.campaigns.get(CAMPAIGN)
      expect(c?.entitlement.paidPending).toEqual({ orderId: ORDER, plan: 'regular', activateBy: '2027-01-09T22:00:00.000Z' })
      await h.api.campaigns.setState(CAMPAIGN, 'active')
      expect(calls[0]).toEqual({ action: 'activate-paid', campaign_id: CAMPAIGN, order_id: ORDER })
      expect(h.calls.find((x) => x.body?.action === 'activate-paid')!.url).toBe(URL_ + 'functions/v1/campaign-api')
      expect(await h.api.billing.status(ORDER)).toMatchObject({ state: 'VERIFIED', activated: false, activateBy: '2027-01-09T22:00:00.000Z' })
    })
    it('a closed activation window is an honest refusal; a paid order the server reports can start also before online payment opens', async () => {
      const credit = { order_id: ORDER, plan_code: 'extended', activate_by: '2027-01-09T22:00:00Z' }
      h = harness({ 'get-admin-campaign': () => json({ campaign: record({ paid_credit: credit }) }), 'admin-mission-catalog': () => json(catalog), 'activate-paid': () => json({ error: 'window', code: 'CONFLICT' }, 409) }, { billing: true })
      await expect(h.api.campaigns.setState(CAMPAIGN, 'active')).rejects.toMatchObject({ code: 'PAID_WINDOW_CLOSED' })
      // online payment is not open, but the server says a paid order waits (a transfer the operator recorded, R114): the owner may start it.
      // Without such an order nothing is ever sent.
      h = harness({ 'get-admin-campaign': () => json({ campaign: record({ paid_credit: credit }) }), 'admin-mission-catalog': () => json(catalog), 'activate-paid': () => json({ entitlement: { run_id: RUN, kind: 'INITIAL' } }) })
      await h.api.campaigns.setState(CAMPAIGN, 'active')
      expect(h.calls.filter((x) => x.body?.action === 'activate-paid')).toHaveLength(1)
    })
    it('activation sends the days the owner chose, and a package that cannot be used says it is refunded', async () => {
      const credit = { order_id: ORDER, plan_code: 'regular', activate_by: '2027-01-09T22:00:00Z' }
      const base = { 'get-admin-campaign': () => json({ campaign: record({ paid_credit: credit }) }), 'admin-mission-catalog': () => json(catalog) }
      const calls: Record<string, any>[] = []
      h = harness({ ...base, 'activate-paid': (b) => { calls.push(b); return json({ entitlement: { run_id: RUN, kind: 'INITIAL' } }) } }, { billing: true })
      await h.api.campaigns.setState(CAMPAIGN, 'active', { days: 7 })
      expect(calls[0]).toEqual({ action: 'activate-paid', campaign_id: CAMPAIGN, order_id: ORDER, days: 7 })
      h = harness({ ...base, 'activate-paid': () => json({ code: 'REFUND_DUE' }, 409) }, { billing: true })
      await expect(h.api.campaigns.setState(CAMPAIGN, 'active')).rejects.toMatchObject({ code: 'REFUND_DUE' })
    })
    it('quotes the server price for this campaign, including its discount', async () => {
      h = harness({ 'owner-prices': () => json([{ code: 'regular', list_price_agorot: 24900, discount_basis_points: 2000, amount_agorot: 19920 }, { code: 'bogus', amount_agorot: 1 }]) })
      expect(await h.api.billing.quote(CAMPAIGN)).toEqual([{ code: 'regular', listAgorot: 24900, discountPercent: 20, amountAgorot: 19920 }])
    })
  })
  it('free activation maps the server email rule to a clear refusal', async () => {
    h = harness({ 'get-admin-campaign': () => json({ campaign: record() }), 'admin-mission-catalog': () => json(catalog), 'activate-free': () => json({ error: 'Email verification required', code: 'EMAIL_NOT_VERIFIED' }, 403) })
    await expect(h.api.campaigns.setState(CAMPAIGN, 'active')).rejects.toBeInstanceOf(ForbiddenError)
  })
  it('ends a campaign now; a server without the route says it is not open yet', async () => {
    const base = { 'get-admin-campaign': () => json({ campaign: record() }), 'admin-mission-catalog': () => json(catalog) }
    h = harness({ ...base, 'end-campaign': () => json({ ended: { run_id: RUN, ends_at: '2026-12-02T00:00:00Z', already_ended: false } }) })
    await h.api.campaigns.setState(CAMPAIGN, 'results')
    expect(h.calls.find((x) => x.body?.action === 'end-campaign')!.body.campaign_id).toBe(CAMPAIGN)
    h = harness({ ...base, 'end-campaign': () => json({ code: 'MODULE_LOCKED' }, 409) })
    await expect(h.api.campaigns.setState(CAMPAIGN, 'results')).rejects.toMatchObject({ message: 'STATE_CHANGE_NOT_SUPPORTED' })
    h = harness({ ...base, 'end-campaign': () => json({ code: 'RAFFLE_DATES' }, 409) })
    await expect(h.api.campaigns.setState(CAMPAIGN, 'results')).rejects.toMatchObject({ code: 'RAFFLE_DATES' })
  })
  it('extends through the route of the plan, and a refused date gets its own words', async () => {
    const saved: any[] = [], end = '2027-01-05T10:00:00.000Z'
    const go = (plan: string, res: () => Response) => harness({ 'get-admin-campaign': () => json({ campaign: record({ plan_code: plan }) }), 'admin-mission-catalog': () => json(catalog),
      'extend-free': (b: any) => { saved.push(b); return res() }, 'extend-paid': (b: any) => { saved.push(b); return res() } })
    h = go('regular', () => json({ extension: {} })); await h.api.campaigns.extend(CAMPAIGN, end)
    h = go('free', () => json({ extension: {} })); await h.api.campaigns.extend(CAMPAIGN, end)
    expect(saved.map((x) => [x.action, x.new_end])).toEqual([['extend-paid', end], ['extend-free', end]])
    h = go('regular', () => json({ code: 'CONFLICT' }, 409))
    await expect(h.api.campaigns.extend(CAMPAIGN, end)).rejects.toMatchObject({ code: 'EXTEND_NOT_NOW' })
    await expect(h.api.campaigns.extend(CAMPAIGN, 'soon')).rejects.toMatchObject({ code: 'EXTEND_NOT_NOW' })
  })
  it('a different signed-in session closes the previous account scope', async () => {
    await h.api.campaigns.list()
    h.setSession({ userId: U(3), sessionId: U(4), accessToken: 'other.tok.en', email: '', emailVerified: true, name: '' })
    h.api.notifySession({ userId: U(3), sessionId: U(4) } as any)
    await h.api.campaigns.list()
    expect(h.calls.at(-1)!.headers.authorization).toBe('Bearer other.tok.en')
  })
  it('signed out: owner calls are forbidden, not demo', async () => {
    h.setSession(null)
    await expect(h.api.campaigns.list()).rejects.toBeInstanceOf(ForbiddenError)
  })
})

describe('settings that live in the campaign story and groups', () => {
  it('announcement, prizes and rules go to admin-set-story; rules switch their public module; nothing else is touched', async () => {
    const saved: any[] = []
    const h = harness({
      'get-admin-campaign': () => json({ campaign: record({ entitlement: { plan_code: 'free', participant_limit: 10, starts_at: '2026-12-01T00:00:00Z', ends_at: '2026-12-04T00:00:00Z', run_id: RUN } }) }),
      'admin-mission-catalog': () => json(catalog),
      'admin-get-story': () => json({ story: { version: 1, campaign_id: CAMPAIGN, revision: 0, rules: '', announcements: [], prizes: [], spotlights: [] } }),
      'admin-set-story': (b) => { saved.push(b); return json({ story: {} }) },
      'admin-set-modules': (b) => { saved.push(b); return json({ modules: {} }) },
    })
    await h.api.campaigns.get(CAMPAIGN)
    await h.api.campaigns.update(CAMPAIGN, { announcement: 'מחר פעולה מיוחדת', prizes: [{ title: 'ערב שבט', desc: 'פיצה לכולם' }], rules: 'מדווחים רק על מה שעשיתם' })
    expect(saved[0].action).toBe('admin-set-story')
    expect(saved[0].patch.rules).toBe('מדווחים רק על מה שעשיתם')
    expect(saved[0].patch.prizes).toEqual([{ title: 'ערב שבט', description: 'פיצה לכולם' }])
    const a = saved[0].patch.announcements[0]
    expect(a.text).toBe('מחר פעולה מיוחדת')
    expect(Date.parse(a.ends_at) - Date.parse(a.starts_at)).toBeLessThanOrEqual(31 * 864e5)
    expect(saved[1]).toMatchObject({ action: 'admin-set-modules', overrides: { campaign_rules: true } })
    expect(saved.find((x) => x.action === 'admin-update-campaign')).toBeUndefined()
  })
  it('groups: existing ids kept, new groups without id, empty names dropped', async () => {
    const saved: any[] = []
    const h = harness({ 'get-admin-campaign': () => json({ campaign: record() }), 'admin-mission-catalog': () => json(catalog), 'admin-update-campaign': (b) => { saved.push(b); return json({}) } })
    const c = (await h.api.campaigns.get(CAMPAIGN))!
    await h.api.campaigns.update(CAMPAIGN, { groups: [{ ...c.groups[0], name: 'אש גדולה' }, c.groups[1], { id: 'g-new', name: 'רוח', color: 'sun' }, { id: 'x', name: ' ', color: 'sky' }] })
    expect(saved[0].patch.groups).toEqual([{ id: U(20), name: 'אש גדולה', color: 'spark' }, { id: U(21), name: 'מים', color: 'sky' }, { name: 'רוח', color: 'sun' }])
  })
  it('public page shows only the module-gated story the server published', () => {
    const v = fromSnapshotV2(snap({ story: { version: 1, rules: 'כללים', announcements: [{ text: 'עכשיו', starts_at: new Date(Date.now() - 1000).toISOString(), ends_at: new Date(Date.now() + 864e5).toISOString() }, { text: 'עבר', starts_at: '2020-01-01T00:00:00Z', ends_at: '2020-01-02T00:00:00Z' }], prizes: [{ title: 'פרס', description: 'תיאור' }] } }))
    expect(v.campaign).toMatchObject({ rules: 'כללים', announcement: 'עכשיו', prizes: [{ title: 'פרס', desc: 'תיאור' }] })
    expect(fromSnapshotV2(snap()).campaign.announcement).toBeUndefined()
  })
})

describe('results certification (R21)', () => {
  const D = 'a'.repeat(64)
  const snapR = { schema: 1, campaign_id: CAMPAIGN, run_id: RUN, ends_at: '2026-12-03T20:00:00Z', competition: 'group', config_revision: 3, points: '120', pending: 0, approved: 30, rejected: 1, participants: 7, score_entries: 30, impact: {}, groups: [{ id: U(20), name: 'אש', color: 'spark', points: 80, participants: 4, impact_by_unit: [] }, { id: U(21), name: 'מים', color: 'sky', points: 80, participants: 3, impact_by_unit: [] }], group_score_leaders: [U(20), U(21)] }
  const preview = { version: 0, eligible: true, current_matches_certificate: false, replayed: false, public_final: false, approved_request_version: null, digest: D, certificate: null, snapshot: snapR }
  const approved = { version: 1, eligible: true, current_matches_certificate: true, replayed: false, public_final: false, approved_request_version: 1, digest: D, certificate: { version: 1, digest: D, approved_at: '2026-12-04T05:00:00Z', payload: snapR }, snapshot: snapR }
  it('closed until accepted for the deployment', async () => {
    const h = harness({})
    expect(h.api.capabilities.results).toBe(false)
    await expect(h.api.results.preview(CAMPAIGN)).rejects.toBeInstanceOf(UnavailableError)
  })
  it('preview maps a tie honestly; approve retries with the SAME request id after an uncertain answer', async () => {
    const ids: string[] = []
    let n = 0
    const h = harness({
      'results-preview': (b) => { expect(b.campaign_id).toBe(CAMPAIGN); return json(preview) },
      'results-approve': (b) => { ids.push(b.request_id); expect(b).toMatchObject({ confirmed: true, digest: D, version: 0 }); if (++n === 1) return json({ error: 'busy' }, 503); return json(approved) },
    }, { results: true })
    const v = await h.api.results.preview(CAMPAIGN)
    expect(v).toMatchObject({ eligible: true, pending: 0, points: 120, leaders: [U(20), U(21)], certificate: null })
    await expect(h.api.results.approve(CAMPAIGN, { digest: D, version: 0 })).rejects.toBeInstanceOf(UncertainError)
    const done = await h.api.results.approve(CAMPAIGN, { digest: D, version: 0 })
    expect(ids[0]).toBe(ids[1])
    expect(done.certificate?.version).toBe(1)
    expect(done.currentMatches).toBe(true)
    expect(h.calls.some((c) => c.url.endsWith('/functions/v1/campaign-workspace'))).toBe(true)
  })
  it('an ACK claiming public_final is rejected by the vendored client, never shown', async () => {
    const h = harness({ 'results-preview': () => json({ ...preview, public_final: true }) }, { results: true })
    await expect(h.api.results.preview(CAMPAIGN)).rejects.toBeTruthy()
  })
})

describe('campaign images', () => {
  it('upload is unavailable until public media is accepted for the deployment', async () => {
    const h = harness({})
    expect(h.api.capabilities.media).toBe(false)
    await expect(h.api.media.upload(CAMPAIGN, 'cover', new File([new Uint8Array([1])], 'a.png', { type: 'image/png' }))).rejects.toBeInstanceOf(UnavailableError)
  })
  it('only a URL from the media service is saved; a local data URL is refused before any write', async () => {
    const saved: any[] = []
    const h = harness({ 'get-admin-campaign': () => json({ campaign: record() }), 'admin-mission-catalog': () => json(catalog), 'admin-update-campaign': (b) => { saved.push(b); return json({}) } })
    await h.api.campaigns.get(CAMPAIGN)
    await h.api.campaigns.update(CAMPAIGN, { coverUrl: 'https://media.givemitz.example/campaigns/x/cover-1.png' })
    expect(saved[0].patch).toEqual({ cover_url: 'https://media.givemitz.example/campaigns/x/cover-1.png' })
    await expect(h.api.campaigns.update(CAMPAIGN, { logoUrl: 'data:image/png;base64,AAAA' })).rejects.toBeInstanceOf(UnavailableError)
    expect(saved).toHaveLength(1)
  })
})

describe('automatic approval (R39)', () => {
  const handlers = (saved: any[]) => ({
    'get-admin-campaign': () => json({ campaign: record() }),
    'admin-mission-catalog': () => json(catalog),
    'create-campaign': (b: any) => { saved.push(b); return json({ campaign_id: CAMPAIGN, status: 'DRAFT', replayed: false }) },
    'admin-set-slug': () => json({ campaign: { id: CAMPAIGN } }),
    'admin-save-draft-mission': (b: any) => { saved.push(b); return json({ mission: { mission_id: b.mission_id, version: 3 } }) },
  })
  it('before R39 is accepted: everything is MANUAL and the UI does not offer automatic', async () => {
    const saved: any[] = []
    const h = harness(handlers(saved))
    expect(h.api.capabilities.autoApproval).toBe(false)
    await h.api.campaigns.create(input())
    expect(saved[0].draft.tasks[0].approval).toBe('MANUAL')
  })
  it('after acceptance: per-task AUTO at creation and AUTO_TRUSTED on save; switching back sends MANUAL', async () => {
    const saved: any[] = []
    const h = harness(handlers(saved), { auto: true })
    expect(h.api.capabilities.autoApproval).toBe(true)
    await h.api.campaigns.create(input())
    expect(saved[0].draft.tasks.map((t: any) => t.approval)).toEqual(['AUTO'])
    const c = (await h.api.campaigns.get(CAMPAIGN))!
    await h.api.campaigns.update(CAMPAIGN, { tasks: [{ ...c.tasks[0], approval: 'auto' }] })
    expect(saved.at(-1)).toMatchObject({ action: 'admin-save-draft-mission', mission_id: MISSION, spec: { verify_mode: 'AUTO_TRUSTED' } })
    await h.api.campaigns.update(CAMPAIGN, { tasks: [{ ...c.tasks[0], approval: 'manual', points: 6 }] })
    expect(saved.at(-1).spec.verify_mode).toBe('MANUAL')
  })
  it('proof_mode (D6): never sent without private-proof acceptance', async () => {
    const saved: any[] = []
    const h = harness(handlers(saved), { auto: true })
    const c = (await h.api.campaigns.get(CAMPAIGN))!
    await h.api.campaigns.update(CAMPAIGN, { tasks: [{ ...c.tasks[0], approval: 'auto', proof: 'required' }] })
    expect(saved.at(-1).spec).not.toHaveProperty('proof_mode')
    expect(saved.at(-1).spec.verify_mode).toBe('AUTO_TRUSTED')
  })
  it('proof_mode with private-proof accepted: NONE goes out (AUTO allowed); a photo task goes out as MANUAL (F1 resolved by proofMode)', async () => {
    const saved: any[] = []
    const h = harness(handlers(saved), { auto: true, proof: true })
    const c = (await h.api.campaigns.get(CAMPAIGN))!
    await h.api.campaigns.update(CAMPAIGN, { tasks: [{ ...c.tasks[0], approval: 'auto', proof: 'none' }] })
    expect(saved.at(-1).spec).toMatchObject({ proof_mode: 'NONE', verify_mode: 'AUTO_TRUSTED' })
    await h.api.campaigns.update(CAMPAIGN, { tasks: [{ ...c.tasks[0], approval: 'auto', proof: 'required', points: 7 }] })
    expect(saved.at(-1).spec).toMatchObject({ proof_mode: 'REQUIRED', verify_mode: 'MANUAL' })
  })
  it('reads AUTO_TRUSTED from the config only through the accepted list, never from the browser', () => {
    expect(readLiveConfig({ VITE_GM_SUPABASE_URL: URL_, VITE_GM_PUBLISHABLE_KEY: KEY, VITE_GM_ACCEPTED: 'auto-approval' })?.accepted?.autoApproval).toBe(true)
    expect(readLiveConfig({ VITE_GM_SUPABASE_URL: URL_, VITE_GM_PUBLISHABLE_KEY: KEY })?.accepted?.autoApproval).toBe(false)
  })
  it('studio-history is its own accepted token (not implied by studio-pro)', () => {
    expect(readLiveConfig({ VITE_GM_SUPABASE_URL: URL_, VITE_GM_PUBLISHABLE_KEY: KEY, VITE_GM_ACCEPTED: 'studio-history' })?.accepted).toMatchObject({ studioHistory: true, studioPro: false })
    expect(readLiveConfig({ VITE_GM_SUPABASE_URL: URL_, VITE_GM_PUBLISHABLE_KEY: KEY, VITE_GM_ACCEPTED: 'studio-pro' })?.accepted?.studioHistory).toBe(false)
  })
})

describe('participant journey', () => {
  it('join is unavailable without a Turnstile site key', async () => {
    const h = harness({}, { turnstile: false })
    await expect(h.api.profiles.register(CAMPAIGN, { id: 'x', name: 'נועה', color: 'spark', restoreCode: '' }, { challenge: 't' })).rejects.toBeInstanceOf(UnavailableError)
    expect(h.api.capabilities.enrollment).toBe(false)
  })
  it('enrollment: uncertain → same 64-hex key on explicit retry with a FRESH challenge; success stores credentials, clears the key', async () => {
    const keys: string[] = [], challenges: string[] = []
    let n = 0
    const h = harness({
      snapshot: () => json(snap()),
      'public-get': () => json({ campaign_id: CAMPAIGN, run: { id: RUN } }),
      'enroll-participant': (b) => { keys.push(b.enrollment_key); challenges.push(b.challenge); if (++n === 1) return json({ error: 'x' }, 503); return json({ profile_id: PROFILE, device_token: TOKEN, run_id: RUN, recovery_key: `${PROFILE}.${'b'.repeat(64)}`, replayed: true }, 201) },
    })
    await h.api.campaigns.bySlug('tribes-war-2026')
    const p = { id: 'x', name: 'נועה', color: 'spark' as const, restoreCode: '' }
    await expect(h.api.profiles.register(CAMPAIGN, p, { challenge: 'c1' })).rejects.toBeInstanceOf(UncertainError)
    const made = await h.api.profiles.register(CAMPAIGN, p, { challenge: 'c2' })
    expect(keys[0]).toMatch(/^[0-9a-f]{64}$/)
    expect(keys[1]).toBe(keys[0])
    expect(challenges).toEqual(['c1', 'c2'])
    expect(made.id).toBe(PROFILE)
    expect(h.tab.getItem(`gm:live:enroll:v1:${CAMPAIGN}`)).toBeNull()
    expect(h.local.getItem(`gm:live:cred:v1:${CAMPAIGN}`)).toContain(TOKEN)
    expect(h.calls.every((c) => !c.url.includes(keys[0]) && !c.url.includes(TOKEN))).toBe(true)
  })
  it('report: accepted is "pending" (not points); an uncertain flush keeps the same UUID for the explicit retry', async () => {
    const sent: string[] = []
    let n = 0
    const h = harness({
      'submit-report-batch': (b) => { const id = b.reports[0].client_request_id; sent.push(id); if (++n === 1) return json({ error: 'busy' }, 503); return json({ results: [{ client_request_id: id, status: 'accepted', submission_id: U(30) }] }) },
    })
    h.local.setItem(`gm:live:cred:v1:${CAMPAIGN}`, JSON.stringify({ v: 1, profiles: [{ profileId: PROFILE, runId: RUN, deviceToken: TOKEN, recoveryKey: 'k', name: 'נועה', color: 'spark' }], activeId: PROFILE }))
    const rid = crypto.randomUUID()
    const r = { id: rid, campaignId: CAMPAIGN, taskId: MISSION, profileId: PROFILE, profileName: 'נועה', createdAt: Date.now(), points: 5 }
    await expect(h.api.reports.submit(r)).rejects.toBeInstanceOf(UncertainError)
    const ok = await h.api.reports.submit(r)
    expect(ok.status).toBe('pending')
    expect(sent).toEqual([rid, rid])
  })
  it('an earlier unsent report that rode along in a later flush is settled with no extra send', async () => {
    const batches: string[][] = []
    let n = 0
    const h = harness({
      'submit-report-batch': (b) => { const ids = b.reports.map((x: any) => x.client_request_id); batches.push(ids); if (++n === 1) return json({ error: 'busy' }, 503); return json({ results: ids.map((id: string, i: number) => ({ client_request_id: id, status: 'accepted', submission_id: U(70 + i) })) }) },
    })
    h.local.setItem(`gm:live:cred:v1:${CAMPAIGN}`, JSON.stringify({ v: 1, profiles: [{ profileId: PROFILE, runId: RUN, deviceToken: TOKEN, recoveryKey: 'k', name: 'נועה', color: 'spark' }], activeId: PROFILE }))
    const mk = () => ({ id: crypto.randomUUID(), campaignId: CAMPAIGN, taskId: MISSION, profileId: PROFILE, profileName: 'נועה', createdAt: Date.now(), points: 5 })
    const r1 = mk(), r2 = mk()
    await expect(h.api.reports.submit(r1)).rejects.toBeInstanceOf(UncertainError)
    expect((await h.api.reports.submit(r2)).status).toBe('pending')
    expect(batches).toEqual([[r1.id], [r1.id, r2.id]])
    expect((await h.api.reports.submit(r1)).status).toBe('pending')
    expect(batches).toHaveLength(2)
  })
  it('several of the same task in one tap: one call carries them all, and each settles without another call', async () => {
    const calls: string[][] = []
    const h = harness({
      'submit-report-batch': (b) => { const ids = b.reports.map((x: any) => x.client_request_id); calls.push(ids); return json({ results: ids.map((id: string, i: number) => (i === 4 ? { client_request_id: id, status: 'rejected', code: 'DAILY_LIMIT_REACHED' } : { client_request_id: id, status: 'accepted', submission_id: U(80 + i) })) }) },
    })
    h.local.setItem(`gm:live:cred:v1:${CAMPAIGN}`, JSON.stringify({ v: 1, profiles: [{ profileId: PROFILE, runId: RUN, deviceToken: TOKEN, recoveryKey: 'k', name: 'נועה', color: 'spark' }], activeId: PROFILE }))
    const rs = Array.from({ length: 5 }, () => ({ id: crypto.randomUUID(), campaignId: CAMPAIGN, taskId: MISSION, profileId: PROFILE, profileName: 'x', createdAt: 0, points: 0 }))
    const first = await h.api.reports.submit(rs[0], rs.slice(1).map((x) => x.id))
    const rest = []
    for (const r of rs.slice(1)) rest.push(await h.api.reports.submit(r))
    expect(calls.length).toBe(1)
    expect(calls[0]).toEqual(rs.map((r) => r.id))
    expect([first, ...rest].map((x) => x.status)).toEqual(['pending', 'pending', 'pending', 'pending', 'rejected'])
  })
  it('report with an unknown profile on this device is forbidden', async () => {
    const h = harness({})
    await expect(h.api.reports.submit({ id: crypto.randomUUID(), campaignId: CAMPAIGN, taskId: MISSION, profileId: PROFILE, profileName: 'x', createdAt: 0, points: 0 })).rejects.toBeInstanceOf(ForbiddenError)
  })
  it('recovery replaces both secrets with the rotated ones from the server', async () => {
    const h = harness({ 'recover-profile': () => json({ profile_id: PROFILE, run_id: RUN, alias: 'נועה', device_token: 'c'.repeat(64), recovery_key: `${PROFILE}.${'d'.repeat(64)}` }) })
    const p = await h.api.profiles.restore(CAMPAIGN, `${PROFILE}.${'e'.repeat(64)}`)
    expect(p?.restoreCode).toBe(`${PROFILE}.${'d'.repeat(64)}`)
    expect(h.local.getItem(`gm:live:cred:v1:${CAMPAIGN}`)).toContain('c'.repeat(64))
  })
})

describe('public page', () => {
  it('reads ONE shared CDN object per slug and never the DB projection', async () => {
    const h = harness({ snapshot: () => json(snap()) })
    const states: string[] = []
    await new Promise<void>((resolve) => { const stop = h.api.watchPublic('tribes-war-2026', (v) => { states.push(v.status); if (v.status === 'ready') { stop(); resolve() } }) })
    expect(states).toEqual(['loading', 'ready'])
    expect(h.calls).toHaveLength(1)
    expect(h.calls[0].url).toBe(`${URL_}storage/v1/object/public/givemitz-public-snapshots/snapshots-v2/tribes-war-2026.json`)
  })
  it('a removed or stale snapshot is "unavailable", never old data and never demo', async () => {
    const h = harness({ snapshot: () => json(snap({ generated_at: new Date(Date.now() - 3 * 3600_000).toISOString() })) })
    const c = await h.api.campaigns.bySlug('tribes-war-2026').catch((e) => e)
    expect(c).toBeInstanceOf(NetworkError)
    const gone = harness({ snapshot: () => new Response('', { status: 404 }) })
    expect(await gone.api.campaigns.bySlug('tribes-war-2026')).toBeNull()
  })
})

describe('error mapping', () => {
  it('a failed write is uncertain, a failed read is a network error', () => {
    expect(mapError(new TypeError('x'), 'write')).toBeInstanceOf(UncertainError)
    expect(mapError(new TypeError('x'), 'read')).toBeInstanceOf(NetworkError)
    expect(mapError({ status: 409, code: 'SLUG_TAKEN' }, 'write')).toBeInstanceOf(RejectedError)
    expect(mapError({ code: 'FEATURE_NOT_ACCEPTED' }, 'read')).toBeInstanceOf(UnavailableError)
    const unresolved = mapError(Object.assign(new Error('REPORT_UNCONFIRMED'), { code: 'REPORT_UNCONFIRMED' }), 'write')
    expect(unresolved).toBeInstanceOf(UncertainError)
    expect((unresolved as UncertainError).code).toBe('REPORT_UNCONFIRMED')
  })
})

describe('campaign team', () => {
  it('invite sends the role preset, returns the one-time token, and never sends permissions the role does not have', async () => {
    const sent: any[] = []
    const h = harness({ 'team-invite': (b) => { sent.push(b); return json({ id: U(30), invite_token: 'b'.repeat(64) }) } })
    const r = await h.api.team.invite(CAMPAIGN, { email: ' Guide@Example.COM ', role: 'guide', groupId: U(20) })
    expect(r.token).toBe('b'.repeat(64))
    expect(sent[0]).toMatchObject({ campaign_id: CAMPAIGN, email: 'guide@example.com', role: 'guide', group_id: U(20), permissions: ['read', 'review'] })
    await h.api.team.invite(CAMPAIGN, { email: 'v@x.co', role: 'viewer', groupId: U(20) })
    expect(sent[1]).toMatchObject({ role: 'viewer', group_id: null, permissions: ['read'] })
    expect(h.local.m.size + h.tab.m.size).toBe(0) // the token is not stored anywhere
  })
  it('an invite ACK without a valid token is uncertain, not success', async () => {
    const h = harness({ 'team-invite': () => json({ id: U(30) }) })
    await expect(h.api.team.invite(CAMPAIGN, { email: 'a@b.co', role: 'manager' })).rejects.toBeInstanceOf(UncertainError)
  })
  it('list maps staff and invites; accept validates the token before any request', async () => {
    const h = harness({
      'team-list': () => json({ staff: [{ user_id: U(40), role: 'manager', group_id: null, permissions: ['coach', 'read', 'review', 'studio'], active: true }], invites: [{ id: U(41), email: 'g@x.co', role: 'guide', group_id: U(20), expires_at: '2026-12-11T00:00:00Z' }] }),
      'team-accept': (b) => { expect(b.invite_token).toBe(TOKEN); return json({ campaign_id: CAMPAIGN, role: 'guide' }) },
    })
    const l = await h.api.team.list(CAMPAIGN)
    expect(l.staff[0]).toMatchObject({ userId: U(40), role: 'manager', active: true })
    expect(l.invites[0]).toMatchObject({ id: U(41), role: 'guide', groupId: U(20) })
    const before = h.calls.length
    await expect(h.api.team.accept('not-a-token')).rejects.toBeInstanceOf(RejectedError)
    expect(h.calls.length).toBe(before)
    await expect(h.api.team.accept(TOKEN)).resolves.toEqual({ campaignId: CAMPAIGN, role: 'guide' })
  })
})

describe('team member view', () => {
  it('my campaigns, scoped overview and queue map from the server shape; a mismatched overview is not shown', async () => {
    const h = harness({
      'my-campaigns': () => json([{ id: CAMPAIGN, name: 'מלחמת השבטים', slug: 'tribes', role: 'guide', group_id: U(20), permissions: ['read', 'review'] }, { id: 'not-a-uuid' }]),
      'team-dashboard': () => json({ id: CAMPAIGN, name: 'מלחמת השבטים', slug: 'tribes', role: 'guide', group_id: U(20), status: 'ACTIVE', participants: 7, pending: 2, points: '140', impact: { 'פרקים': 12 }, permissions: ['read', 'review'] }),
      'team-queue': () => json([{ id: U(50), mission_title: 'פרק תהילים', participant_alias: 'נועה', group_id: U(20), quantity: 2, created_at: '2026-12-04T08:00:00Z' }]),
    })
    const mine = await h.api.team.mine()
    expect(mine).toEqual([{ id: CAMPAIGN, name: 'מלחמת השבטים', slug: 'tribes', role: 'guide', groupId: U(20), permissions: ['read', 'review'] }])
    const o = await h.api.team.overview(CAMPAIGN)
    expect(o).toMatchObject({ role: 'guide', groupId: U(20), participants: 7, pending: 2, points: 140, impact: { 'פרקים': 12 } })
    expect((await h.api.team.queue(CAMPAIGN))[0]).toMatchObject({ id: U(50), task: 'פרק תהילים', alias: 'נועה', quantity: 2 })
    const bad = harness({ 'team-dashboard': () => json({ id: U(99) }) })
    await expect(bad.api.team.overview(CAMPAIGN)).rejects.toBeInstanceOf(UncertainError)
  })
})

describe('participants paging', () => {
  it('follows next_cursor (bounded) and keeps order', async () => {
    const seen: any[] = []
    const row = (n: number) => ({ profile_id: U(100 + n), alias: `p${n}`, group_id: null, approved_points: n, approved_reports: 1, last_report_at: null })
    const h = harness({ 'admin-list-participants': (b) => { seen.push(b.cursor ?? null); return json(b.cursor ? { participants: [row(2)], next_cursor: null } : { participants: [row(1)], next_cursor: 'c1' }) } })
    const r = await h.api.participants(CAMPAIGN)
    expect(seen).toEqual([null, 'c1'])
    expect(r.map((x) => x.name)).toEqual(['p1', 'p2'])
  })
})

describe('owner review queue paging', () => {
  it('pages by created_at+id while a full page of 50 comes back, bounded', async () => {
    const cursors: any[] = []
    const mk = (n: number) => ({ id: U(1000 + n), status: 'PENDING', mission_title: 'פרק תהילים', participant_alias: `p${n}`, group_id: null, created_at: new Date(Date.UTC(2026, 11, 4, 8, 0, 0) - n * 1000).toISOString() })
    const h = harness({ 'team-queue': (b) => { cursors.push(b.before_id ?? null); return json(b.before_id ? [mk(50), mk(51)] : Array.from({ length: 50 }, (_, i) => mk(i))) } })
    const r = await h.api.reports.list(CAMPAIGN)
    expect(r).toHaveLength(52)
    expect(cursors).toEqual([null, U(1049)])
    expect(h.calls.find((c) => c.body?.before_id)?.body).toMatchObject({ before_at: mk(49).created_at, before_id: U(1049), campaign_id: CAMPAIGN })
  })
})

describe('control: complimentary grant', () => {
  it('reuses the same request id after an uncertain answer and clears it after success', async () => {
    const ids: string[] = []
    let n = 0
    const h = harness({ 'control-grant': (b) => { ids.push(b.request_id); expect(b).toMatchObject({ campaign_id: CAMPAIGN, plan_code: 'regular', days: 14, reason: 'בית ספר שותף' }); return ++n === 1 ? json({ error: 'busy' }, 503) : json({ run_id: RUN, deadline_at: '2026-12-18T00:00:00Z', plan_code: 'regular', replayed: n > 2 }) } })
    await expect(h.api.control.grant(CAMPAIGN, { plan: 'regular', days: 14, reason: ' בית ספר שותף ' })).rejects.toBeInstanceOf(UncertainError)
    const r = await h.api.control.grant(CAMPAIGN, { plan: 'regular', days: 14, reason: 'בית ספר שותף' })
    expect(ids[0]).toBe(ids[1])
    expect(r.deadlineAt).toBe('2026-12-18T00:00:00Z')
    expect(h.tab.m.size).toBe(0)
  })
  it('refuses bad days or a missing reason before any request', async () => {
    const h = harness({})
    await expect(h.api.control.grant(CAMPAIGN, { plan: 'regular', days: 31, reason: 'סיבה טובה' })).rejects.toBeInstanceOf(RejectedError)
    await expect(h.api.control.grant(CAMPAIGN, { plan: 'regular', days: 3, reason: 'קצר' })).rejects.toBeInstanceOf(RejectedError)
    expect(h.calls).toHaveLength(0)
  })
})

describe('control: discounts', () => {
  it('maps basis points, sends version + ISO expiry + reason; 0% removes without expiry', async () => {
    const sent: any[] = []
    const h = harness({
      discounts: () => json([]),
      'control-discounts': () => json([{ code: 'regular', basis_points: 2000, expires_at: '2027-01-01T00:00:00Z', version: 3 }]),
      'control-discount-save': (b) => { sent.push(b); return json({ code: b.code, basis_points: b.basis_points, version: b.version + 1 }) },
    })
    expect(await h.api.control.discounts(CAMPAIGN)).toEqual([{ code: 'regular', percent: 20, expiresAt: '2027-01-01T00:00:00Z', version: 3 }])
    await h.api.control.saveDiscount(CAMPAIGN, { code: 'regular', percent: 25, expiresAt: '2027-02-01', version: 3, reason: 'עמותה שותפה' })
    expect(sent[0]).toMatchObject({ campaign_id: CAMPAIGN, code: 'regular', basis_points: 2500, version: 3, reason: 'עמותה שותפה' })
    expect(sent[0].expires_at).toBe('2027-01-31T22:00:00.000Z') // the picked day starts at 00:00 Israel time, not UTC midnight (ws-datefix)
    await h.api.control.saveDiscount(CAMPAIGN, { code: 'regular', percent: 0, version: 4, reason: 'הסתיים ההסכם' })
    expect(sent[1]).toMatchObject({ basis_points: 0, expires_at: null })
    await expect(h.api.control.saveDiscount(CAMPAIGN, { code: 'regular', percent: 95, expiresAt: '2027-02-01', version: 4, reason: 'יותר מדי' })).rejects.toBeInstanceOf(RejectedError)
    await expect(h.api.control.saveDiscount(CAMPAIGN, { code: 'regular', percent: 10, version: 4, reason: 'בלי תאריך' })).rejects.toBeInstanceOf(RejectedError)
    expect(sent).toHaveLength(2)
  })
})

describe('owner load sharing', () => {
  it('queue mapping waits for the owner mission list and shares one owner load with the dashboard', async () => {
    let gets = 0
    const h = harness({
      'get-admin-campaign': async () => { gets++; await new Promise((r) => setTimeout(r, 30)); return json({ campaign: record() }) },
      'admin-mission-catalog': () => json(catalog),
      'admin-get-story': () => json({ story: null }),
      'team-queue': () => json([{ id: U(60), status: 'PENDING', mission_title: 'פרק תהילים', participant_alias: 'נועה', group_id: null, created_at: '2026-12-04T08:00:00Z' }]),
    })
    const [c, reports] = await Promise.all([h.api.campaigns.get(CAMPAIGN), h.api.reports.list(CAMPAIGN)])
    expect(c?.id).toBe(CAMPAIGN)
    expect(gets).toBe(1)
    expect(reports[0]).toMatchObject({ taskId: MISSION, points: 5 })
  })
})

describe('approve/reject outcome per report', () => {
  it('splits done / retry / skipped from the batch answers (never "all approved" when some were not)', async () => {
    const ids = [U(80), U(81), U(82), U(83)]
    const h = harness({
      'approve-submissions-batch': (b) => json({ results: [
        { submission_id: b.submission_ids[0], status: 'APPROVED' }, { submission_id: b.submission_ids[1], status: 'ALREADY_APPROVED' },
        { submission_id: b.submission_ids[2], status: 'RETRY' }, { submission_id: b.submission_ids[3], status: 'REJECTED' },
      ] }),
      'reject-submissions-batch': (b) => json({ results: [{ submission_id: b.submission_ids[0], result: 'REJECTED' }, { submission_id: b.submission_ids[1], result: 'NOT_PENDING' }] }),
    })
    expect(await h.api.reports.decide(CAMPAIGN, ids, 'approved')).toEqual({ done: [ids[0], ids[1]], retry: [ids[2]], skipped: [ids[3]] })
    expect(await h.api.reports.decide(CAMPAIGN, ids.slice(0, 2), 'rejected', 'לא רלוונטי')).toEqual({ done: [ids[0]], retry: [], skipped: [ids[1]] })
    const { decideText } = await import('../src/lib/errors')
    expect(decideText({ done: [ids[0], ids[1]], retry: [ids[2]], skipped: [ids[3]] }, 'approved')).toEqual({ text: '2 דיווחים אושרו. דיווח אחד כבר טופל או שאין הרשאה אליו. דיווח אחד לא הושלם, נסו שוב.', tone: 'err' })
  })
})

describe('multi-write save', () => {
  it('after a failure part-way, the next attempt reloads from the server instead of reusing stale versions', async () => {
    let gets = 0, story = 0
    const h = harness({
      'get-admin-campaign': () => { gets++; return json({ campaign: record({ version: 3 + gets }) }) },
      'admin-mission-catalog': () => json(catalog),
      'admin-get-story': () => json({ story: null }),
      'admin-update-campaign': () => json({}),
      'admin-set-story': () => (++story === 1 ? json({ error: 'busy' }, 503) : json({})),
      'admin-set-modules': () => json({}),
    })
    await h.api.campaigns.get(CAMPAIGN)
    await expect(h.api.campaigns.update(CAMPAIGN, { name: 'שם חדש', announcement: 'מחר בשמונה' })).rejects.toBeInstanceOf(UncertainError)
    const before = gets
    await h.api.campaigns.update(CAMPAIGN, { announcement: 'מחר בשמונה' })
    expect(gets).toBeGreaterThan(before)
    const versions = h.calls.filter((c) => c.body?.action === 'admin-update-campaign').map((c) => c.body!.expected_version)
    expect(versions[0]).toBe(4)
  })
})

describe('Google appearance (R44)', () => {
  const base = (saved: any[], over: Record<string, unknown> = {}) => harness({
    'get-admin-campaign': () => json({ campaign: record(over) }),
    'admin-mission-catalog': () => json(catalog),
    'admin-update-campaign': (b) => { saved.push(b); return json({}) },
    'admin-set-search': (b) => { saved.push(b); return json({ search: { campaign_id: CAMPAIGN, search_indexable: b.on } }) },
  })
  it('before the server reports the field: the switch stays locked and a write is refused before anything is sent', async () => {
    const saved: any[] = []
    const h = base(saved)
    const c = (await h.api.campaigns.get(CAMPAIGN))!
    expect(c.searchable).toBeUndefined()
    const before = h.calls.length
    await expect(h.api.campaigns.update(CAMPAIGN, { searchable: true, name: 'שם חדש' })).rejects.toBeInstanceOf(UnavailableError)
    expect(h.calls.length).toBe(before)
    expect(saved).toHaveLength(0)
  })
  it('after R44: only a real change is sent, through admin-set-search with a boolean', async () => {
    const saved: any[] = []
    const h = base(saved, { search_indexable: false })
    const c = (await h.api.campaigns.get(CAMPAIGN))!
    expect(c.searchable).toBe(false)
    await h.api.campaigns.update(CAMPAIGN, { searchable: false })
    expect(saved).toHaveLength(0)
    await h.api.campaigns.update(CAMPAIGN, { searchable: true })
    expect(saved).toHaveLength(1)
    expect(saved[0]).toMatchObject({ action: 'admin-set-search', on: true, campaign_id: CAMPAIGN })
  })
})

describe('owner-defined ranks', () => {
  it('locked until the server stores ranks: a write is refused before anything is sent', async () => {
    const h = harness({ 'get-admin-campaign': () => json({ campaign: record() }), 'admin-mission-catalog': () => json(catalog) })
    const c = (await h.api.campaigns.get(CAMPAIGN))!
    expect(c.levels).toBeUndefined()
    const before = h.calls.length
    await expect(h.api.campaigns.update(CAMPAIGN, { levels: [{ name: 'א', icon: '⭐', at: 0 }, { name: 'ב', icon: '🔥', at: 10 }] })).rejects.toBeInstanceOf(UnavailableError)
    expect(h.calls.length).toBe(before)
  })
})

describe('owner-defined ranks after R46', () => {
  const ok = [{ name: 'מתחיל', icon: '🌱', at: 0 }, { name: 'אלוף', icon: '🏆', at: 100 }]
  const base = (saved: any[], levels: unknown) => harness({
    'get-admin-campaign': () => json({ campaign: record({ levels }) }),
    'admin-mission-catalog': () => json(catalog),
    'admin-set-levels': (b) => { saved.push(b); return json({ levels: b.levels ?? [], changed: true }) },
  })
  it('[] from the server = supported with default ranks; custom ranks are sent normalized', async () => {
    const saved: any[] = []
    const h = base(saved, [])
    const c = (await h.api.campaigns.get(CAMPAIGN))!
    expect(c.levels).toEqual([])
    await h.api.campaigns.update(CAMPAIGN, { levels: [] })
    expect(saved).toHaveLength(0)
    await h.api.campaigns.update(CAMPAIGN, { levels: [{ name: '  מתחיל<b>  ', icon: '🌱', at: 7 }, { name: 'אלוף', icon: '🏆', at: 100 }] })
    expect(saved[0]).toMatchObject({ action: 'admin-set-levels', campaign_id: CAMPAIGN, levels: [{ name: 'מתחילb', icon: '🌱', at: 0 }, { name: 'אלוף', icon: '🏆', at: 100 }] })
  })
  it('turning custom ranks off sends null (back to the defaults)', async () => {
    const saved: any[] = []
    const h = base(saved, ok)
    const c = (await h.api.campaigns.get(CAMPAIGN))!
    expect(c.levels).toEqual(ok)
    await h.api.campaigns.update(CAMPAIGN, { levels: [] })
    expect(saved[0]).toMatchObject({ action: 'admin-set-levels', levels: null })
  })
})

describe('private personal goal (R48)', () => {
  const cred = (h: ReturnType<typeof harness>) => h.local.setItem(`gm:live:cred:v1:${CAMPAIGN}`, JSON.stringify({ v: 1, profiles: [{ profileId: PROFILE, runId: RUN, deviceToken: TOKEN, recoveryKey: 'k', name: 'נועה', color: 'spark' }], activeId: PROFILE }))
  it('before R48 the server reports no goal fields: the goal stays in this browser (server:false), nothing is written', async () => {
    const h = harness({ 'participant-progress': () => json({ progress: { score: 0, entries: 0, impact: 0, approved: 0, pending: 0 } }) })
    cred(h)
    expect(await h.api.profiles.goal(CAMPAIGN, PROFILE)).toEqual({ server: false, enabled: true, goal: null })
    expect(h.calls.filter((c) => c.body?.action === 'participant-set-goal')).toHaveLength(0)
  })
  it('after R48: reads and writes with the profile credential only, never an owner token', async () => {
    let stored: number | null = 40
    const h = harness({
      'participant-progress': () => json({ progress: { score: 12, entries: 0, impact: 0, approved: 2, pending: 0, goal_enabled: true, goal: stored } }),
      'participant-set-goal': (b) => { stored = b.goal; return json({ goal: b.goal, changed: true }) },
    })
    cred(h)
    expect(await h.api.profiles.goal(CAMPAIGN, PROFILE)).toEqual({ server: true, enabled: true, goal: 40 })
    expect(await h.api.profiles.setGoal(CAMPAIGN, PROFILE, 100)).toBe(100)
    expect(await h.api.profiles.setGoal(CAMPAIGN, PROFILE, null)).toBeNull()
    const sets = h.calls.filter((c) => c.body?.action === 'participant-set-goal')
    expect(sets.map((c) => c.body!.goal)).toEqual([100, null])
    for (const c of h.calls) { expect(c.body).toMatchObject({ run_id: RUN, profile_id: PROFILE, device_token: TOKEN }); expect(c.headers.authorization).toBeUndefined() }
  })
  it('an invalid goal is refused before any write; an organizer switch-off maps to PERSONAL_GOAL_OFF', async () => {
    const h = harness({ 'participant-set-goal': () => json({ error: 'off' }, 409) })
    cred(h)
    await expect(h.api.profiles.setGoal(CAMPAIGN, PROFILE, 0)).rejects.toBeInstanceOf(RejectedError)
    await expect(h.api.profiles.setGoal(CAMPAIGN, PROFILE, 1.5)).rejects.toBeInstanceOf(RejectedError)
    expect(h.calls).toHaveLength(0)
    await expect(h.api.profiles.setGoal(CAMPAIGN, PROFILE, 20)).rejects.toMatchObject({ code: 'PERSONAL_GOAL_OFF' })
  })
  it('a profile that is not on this device is forbidden, with no request', async () => {
    const h = harness({})
    await expect(h.api.profiles.goal(CAMPAIGN, PROFILE)).rejects.toBeInstanceOf(ForbiddenError)
    expect(h.calls).toHaveLength(0)
  })
  it('organizer switch: locked until the server reports it; then only a real change goes to admin-set-personal-goal', async () => {
    const saved: any[] = []
    const locked = harness({ 'get-admin-campaign': () => json({ campaign: record() }), 'admin-mission-catalog': () => json(catalog) })
    expect((await locked.api.campaigns.get(CAMPAIGN))!.personalGoal).toBeUndefined()
    const before = locked.calls.length
    await expect(locked.api.campaigns.update(CAMPAIGN, { personalGoal: false })).rejects.toBeInstanceOf(UnavailableError)
    expect(locked.calls.length).toBe(before)
    const h = harness({
      'get-admin-campaign': () => json({ campaign: record({ personal_goal_enabled: true }) }),
      'admin-mission-catalog': () => json(catalog),
      'admin-set-personal-goal': (b) => { saved.push(b); return json({ personal_goal_enabled: b.on, changed: true }) },
    })
    expect((await h.api.campaigns.get(CAMPAIGN))!.personalGoal).toBe(true)
    await h.api.campaigns.update(CAMPAIGN, { personalGoal: true })
    expect(saved).toHaveLength(0)
    await h.api.campaigns.update(CAMPAIGN, { personalGoal: false })
    expect(saved).toEqual([expect.objectContaining({ action: 'admin-set-personal-goal', on: false, campaign_id: CAMPAIGN })])
  })
  it('the public snapshot carries only the switch, never a participant goal', () => {
    const v = fromSnapshotV2(snap({ campaign: { ...snap().campaign, personal_goal_enabled: false } }))
    expect(v.campaign.personalGoal).toBe(false)
  })
})

describe('organizer bonus / correction (existing server correction path)', () => {
  const base = (handler: Handler) => harness({
    'get-admin-campaign': () => json({ campaign: record({ status: 'FREE_ACTIVE' }) }),
    'admin-mission-catalog': () => json(catalog),
    'admin-adjust-score': handler,
  })
  it('invalid input is refused before any write', async () => {
    const h = base(() => json({}))
    await h.api.campaigns.get(CAMPAIGN)
    const before = h.calls.length
    for (const [d, r] of [[0, 'סיבה טובה'], [5001, 'סיבה טובה'], [10, 'קצר'], [1.5, 'סיבה טובה']] as const) await expect(h.api.profiles.adjust(CAMPAIGN, PROFILE, d, r)).rejects.toBeInstanceOf(RejectedError)
    expect(h.calls.length).toBe(before)
  })
  it('an uncertain answer keeps the SAME request id for the explicit retry; success clears it', async () => {
    const ids: string[] = []
    let n = 0
    const h = base((b) => { ids.push(b.request_id); if (++n === 1) throw new TypeError('network'); return json({ correction: { id: U(40), already_applied: true, current_points: 60 } }) })
    await h.api.campaigns.get(CAMPAIGN)
    await expect(h.api.profiles.adjust(CAMPAIGN, PROFILE, 50, 'הגיע ראשון לפעולה')).rejects.toBeInstanceOf(UncertainError)
    expect(await h.api.profiles.adjust(CAMPAIGN, PROFILE, 50, 'הגיע ראשון לפעולה')).toEqual({ points: 60, replayed: true })
    expect(ids[1]).toBe(ids[0])
    const sent = h.calls.filter((c) => c.body?.action === 'admin-adjust-score')
    expect(sent[1].body).toMatchObject({ run_id: RUN, profile_id: PROFILE, delta: 50, reason: 'הגיע ראשון לפעולה', campaign_id: CAMPAIGN })
    await h.api.profiles.adjust(CAMPAIGN, PROFILE, 50, 'הגיע ראשון לפעולה')
    expect(ids[2]).not.toBe(ids[0])
  })
})

describe('what the walk on the real server found (23.12.2026)', () => {
  const owner = { 'get-admin-campaign': () => json({ campaign: record({ status: 'FREE_ACTIVE', competition: 'group' }) }), 'admin-mission-catalog': () => json(catalog) }
  it('the settings screen sends the whole form: only what changed is written, and an empty field that was never set is no change', async () => {
    const h = harness({ ...owner, 'admin-update-campaign': () => json({ campaign: record() }) })
    const c = (await h.api.campaigns.get(CAMPAIGN))!
    await h.api.campaigns.update(CAMPAIGN, { ...c, name: 'שם חדש', description: c.description, goal: c.goal, competition: c.competition, seoTitle: '', seoDescription: '', slug: c.slug } as any)
    expect(h.calls.filter((x) => x.body?.action === 'admin-update-campaign').map((x) => x.body!.patch)).toEqual([{ name: 'שם חדש' }])
  })
  it('taking the shared goal off is written, not silently ignored', async () => {
    const h = harness({ ...owner, 'admin-update-campaign': () => json({ campaign: record() }) })
    await h.api.campaigns.get(CAMPAIGN)
    await h.api.campaigns.update(CAMPAIGN, { goal: undefined })
    expect(h.calls.at(-3)?.body?.patch ?? h.calls.find((x) => x.body?.action === 'admin-update-campaign')!.body!.patch).toEqual({ goal_unit: null, goal_amount: null })
  })
  it('the public podium is by points, whatever the order the server sent', () => {
    const people = [{ name: 'א', group_id: U(20), points: 60 }, { name: 'ב', group_id: U(20), points: 10 }, { name: 'ג', group_id: U(21), points: 165 }]
    const v = fromSnapshotV2({ version: 2, slug: 's', generated_at: new Date().toISOString(), campaign: { id: CAMPAIGN, name: 'ק', starts_at: new Date().toISOString(), ends_at: new Date().toISOString() }, totals: {}, groups: [], missions: [], people, modules: {} } as any)
    expect(v!.snapshot.people.map((p) => p.points)).toEqual([165, 60, 10])
  })
  it('history asks for the run, so the total with boxes and bonuses comes back; a dead device key is told apart from a lost connection', async () => {
    let ok = true
    const h = harness({
      'enroll-participant': () => json({ profile_id: PROFILE, run_id: RUN, device_token: TOKEN, recovery_key: `${PROFILE}.${TOKEN}` }, 201),
      'participant-report-history': () => (ok ? json({ reports: [], next_cursor: null, points_total: 240 }) : json({ error: 'x' }, 403)),
    })
    await h.api.profiles.register(CAMPAIGN, { id: 'n', name: 'רותי', color: 'sky', restoreCode: '' } as any, { challenge: 'c'.repeat(30) })
    expect((await h.api.reports.forProfile(CAMPAIGN, PROFILE)).total).toBe(240)
    expect(h.calls.at(-1)!.body!.run_id).toBe(RUN)
    ok = false
    vi.useFakeTimers({ now: Date.now() + 120_000, toFake: ['Date'] }); onTestFinished(() => { vi.useRealTimers() }) // past the short memory of repeated reads
    await expect(h.api.reports.forProfile(CAMPAIGN, PROFILE)).rejects.toBeInstanceOf(ForbiddenError)
  })
  it('every module of the live adapter can be reached through the entry the screens use', async () => {
    const { readFileSync } = await import('node:fs')
    const top = (f: string) => { const s = readFileSync(f, 'utf8'); return new Set([...s.slice(s.indexOf("mode: 'live'")).matchAll(/^    (?:\.\.\.routed)?([a-zA-Z]+)(?::|\()/gm)].map((m) => m[1].toLowerCase())) }
    const routed = top('src/api/index.ts'), missing = [...top('src/api/live/liveAdapter.ts')].filter((k) => !routed.has(k) && !['admin', 'dispose', 'notifysession'].includes(k)) // admin travels with commerce
    expect(missing).toEqual([])
  })
})
