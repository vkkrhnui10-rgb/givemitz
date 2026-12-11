/**
 * LIVE game modules (R54 + reward shop exposure). Two parts:
 *  1. pure parsers that turn the owner record / public snapshot fields into `Campaign.modules` (mappers.ts calls them);
 *  2. `createLiveModules`, the ModulesApi on top of campaign-api, given the live adapter's own call paths.
 * Contract: backend/unified/docs/WS_SERVER_CONTRACTS.md. Unknown or malformed values are dropped, never guessed.
 */
import { createRewardShopParticipant } from 'gm/integration/reward-shop-client.mjs'
import type { CampaignModules, DailyChallenge, ModuleCaps } from '../../domain/modules'
import type { ModulesApi, QuizKey, ShopView } from '../modules'
import { flashInputError, quizInputError } from '../modules'
import { ForbiddenError, NetworkError, RejectedError, UnavailableError, UncertainError } from '../contracts'

type J = Record<string, unknown>
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const iso = (v: unknown) => typeof v === 'string' && v.length <= 40 && Number.isFinite(Date.parse(v))
const isObj = (v: unknown): v is J => !!v && typeof v === 'object' && !Array.isArray(v)

/** Owner record (get-admin-campaign → campaign). Returns {} when the server reports none of the R54 fields. */
export function adminModuleFields(rec: unknown): { modules?: CampaignModules } {
  const r = isObj(rec) ? rec : {}
  const m: CampaignModules = {}
  if (isObj(r.capabilities)) {
    const x = r.capabilities
    const caps: ModuleCaps = { dailyChallenge: x.daily_challenge === true, flashTasks: x.flash_tasks === true, quiz: x.quiz === true, rewardShop: x.reward_shop === true, raffles: false, wheel: false }
    m.caps = caps
  }
  if (typeof r.daily_challenge_enabled === 'boolean') m.dailyChallengeOn = r.daily_challenge_enabled
  if (typeof r.reward_shop_enabled === 'boolean') m.rewardShop = r.reward_shop_enabled
  return Object.keys(m).length ? { modules: m } : {}
}

/** `campaign.daily_challenge` of snapshot v2: null, or {multiplier:2, days:[…]}. Anything else → undefined. */
export function dailyChallengeFrom(v: unknown): DailyChallenge | null | undefined {
  if (v === null) return null
  if (!isObj(v) || v.multiplier !== 2 || !Array.isArray(v.days)) return undefined
  const days = (v.days as unknown[]).flatMap((d) => (isObj(d) && typeof d.mission_id === 'string' && UUID.test(d.mission_id) && iso(d.starts_at) && iso(d.ends_at) && Date.parse(d.ends_at as string) > Date.parse(d.starts_at as string)
    ? [{ missionId: d.mission_id.toLowerCase(), startsAt: d.starts_at as string, endsAt: d.ends_at as string }] : [])).slice(0, 7)
  return { multiplier: 2, days }
}

/** Public snapshot v2 `campaign` object. Returns {} when it carries none of the R54 fields. */
export function publicModuleFields(c: unknown): { modules?: CampaignModules } {
  const x = isObj(c) ? c : {}
  const m: CampaignModules = {}
  if ('daily_challenge' in x) { const dc = dailyChallengeFrom(x.daily_challenge); if (dc !== undefined) m.dailyChallenge = dc }
  if (typeof x.reward_shop === 'boolean') m.rewardShop = x.reward_shop
  return Object.keys(m).length ? { modules: m } : {}
}

export interface LiveModulesDeps {
  /** owner call through the live adapter's scoped runtime (adds campaign_id) with its error mapping. */
  owner(kind: 'read' | 'write', campaignId: string, action: string, body: J): Promise<any>
  /** current version of a mission from the owner's cache (loads the owner record if needed) */
  missionVersion(campaignId: string, missionId: string): Promise<number | undefined>
  /** drop the cached owner record after a module write changed a mission (next read is fresh) */
  invalidate(campaignId: string): void
  /** participant transport (campaign-api, publishable key only) */
  transport(body: J): Promise<{ status: number; data: any }>
  /** the stored participant credential on this device */
  findProfile(campaignId: string, profileId: string): { runId: string; profileId: string; deviceToken: string } | null
  /** device storage for request ids and settled quiz outcomes (localStorage) */
  local: Storage
}

const codeOf = (data: any) => (typeof data?.code === 'string' ? data.code : '')
function participantError(res: { status: number; data: any }): Error {
  const code = codeOf(res.data)
  if (res.status === 403) return new ForbiddenError()
  if (res.status === 409 && code === 'MODULE_LOCKED') return new UnavailableError('MODULE_NOT_CONNECTED')
  if (res.status === 429) return new RejectedError('RATE_LIMITED')
  if (res.status >= 500) return new UncertainError(code || 'UNAVAILABLE')
  return new RejectedError(code || (res.status === 400 ? 'INVALID_INPUT' : 'REJECTED'))
}
/** Owner-side MODULE_LOCKED (R54 not applied) is "not connected yet", never a failure of the person's action. */
function ownerError(e: unknown): Error {
  if (e instanceof RejectedError && e.code === 'MODULE_LOCKED') return new UnavailableError('MODULE_NOT_CONNECTED')
  return e as Error
}

function quizKey(x: any, taskId: string): QuizKey {
  const q = x?.quiz
  if (!isObj(q) || String(q.mission_id).toLowerCase() !== taskId.toLowerCase() || typeof q.configured !== 'boolean' || typeof q.locked !== 'boolean' || !Number.isSafeInteger(q.version)) throw new UncertainError('INVALID_ACK')
  const options = q.configured && Array.isArray(q.options) ? (q.options as unknown[]).filter((o): o is string => typeof o === 'string') : []
  return { configured: q.configured, options, correct: q.configured && typeof q.correct === 'string' ? q.correct : null, version: q.version as number, locked: q.locked }
}

export function createLiveModules(d: LiveModulesDeps): ModulesApi {
  const needId = (...ids: string[]) => { if (ids.some((i) => !UUID.test(i))) throw new RejectedError('INVALID_ID') }
  const reqKey = (cid: string, pid: string, tid: string) => `gm:live:quiz:v1:${cid}:${pid}:${tid}`.toLowerCase()
  const doneKey = (cid: string, pid: string, tid: string) => `gm:live:quiz-done:v1:${cid}:${pid}:${tid}`.toLowerCase()
  const cred = (cid: string, pid: string) => { const p = d.findProfile(cid, pid); if (!p) throw new ForbiddenError(); return p }
  const shopKey = (cid: string, pid: string, item: string, v: number) => `gm:live:shop:v1:${cid}:${pid}:${item}:${v}`.toLowerCase()

  const api: ModulesApi = {
    mode: 'live',
    async setDailyChallenge(cid, on) {
      needId(cid)
      try {
        const r = await d.owner('write', cid, 'admin-set-daily-challenge', { on })
        if (typeof r?.daily_challenge_enabled !== 'boolean' || typeof r?.changed !== 'boolean') throw new UncertainError('INVALID_ACK')
        d.invalidate(cid)
        return { on: r.daily_challenge_enabled, changed: r.changed }
      } catch (e) { throw ownerError(e) }
    },
    async flashWindow(cid, taskId, w) {
      needId(cid, taskId)
      if (w.endsAt) { const err = flashInputError(w.startsAt, w.endsAt); if (err) throw new RejectedError('INVALID_FLASH_WINDOW', err) }
      else if (w.startsAt) throw new RejectedError('INVALID_FLASH_WINDOW')
      const version = await d.missionVersion(cid, taskId)
      if (!version) throw new RejectedError('VERSION_CONFLICT')
      try {
        const r = await d.owner('write', cid, 'admin-flash-window', { mission_id: taskId, expected_version: version, starts_at: w.startsAt ? new Date(w.startsAt).toISOString() : null, ends_at: w.endsAt ? new Date(w.endsAt).toISOString() : null })
        if (String(r?.mission_id).toLowerCase() !== taskId.toLowerCase() || typeof r?.changed !== 'boolean') throw new UncertainError('INVALID_ACK')
        d.invalidate(cid)
        return { scheduledFrom: iso(r.scheduled_from) ? r.scheduled_from : null, availableUntil: iso(r.available_until) ? r.available_until : null, changed: r.changed }
      } catch (e) { throw ownerError(e) }
    },
    async quizRead(cid, taskId) {
      needId(cid, taskId)
      try { return quizKey(await d.owner('read', cid, 'admin-quiz', { op: 'read', mission_id: taskId }), taskId) } catch (e) { throw ownerError(e) }
    },
    async quizSave(cid, taskId, v) {
      needId(cid, taskId)
      const err = quizInputError(v.options, v.correct)
      if (err) throw new RejectedError('INVALID_QUIZ', err)
      try {
        const k = quizKey(await d.owner('write', cid, 'admin-quiz', { op: 'save', mission_id: taskId, expected_version: v.version, options: v.options.map((o) => o.trim()), correct: v.correct.trim() }), taskId)
        d.invalidate(cid)
        return k
      } catch (e) { throw ownerError(e) }
    },
    async quizClear(cid, taskId, version) {
      needId(cid, taskId)
      try {
        const k = quizKey(await d.owner('write', cid, 'admin-quiz', { op: 'clear', mission_id: taskId, expected_version: version }), taskId)
        d.invalidate(cid)
        return k
      } catch (e) { throw ownerError(e) }
    },
    async answerQuiz(cid, pid, taskId, answer) {
      needId(cid, pid, taskId)
      const a = answer.trim()
      if (!a || [...a].length > 80) throw new RejectedError('INVALID_INPUT')
      const p = cred(cid, pid)
      // One request id per (profile, task, answer): an explicit retry after an unknown outcome is the SAME request.
      const slots = (() => { try { return JSON.parse(d.local.getItem(reqKey(cid, pid, taskId)) ?? '{}') as Record<string, string> } catch { return {} } })()
      const requestId = slots[a] ?? crypto.randomUUID()
      slots[a] = requestId
      d.local.setItem(reqKey(cid, pid, taskId), JSON.stringify(slots))
      let res: { status: number; data: any }
      try { res = await d.transport({ action: 'participant-quiz-answer', campaign_id: cid, run_id: p.runId, mission_id: taskId, profile_id: p.profileId, device_token: p.deviceToken, client_request_id: requestId, answer: a }) }
      catch { throw new UncertainError() }
      if (res.status !== 200) throw participantError(res)
      const x = res.data
      if (typeof x?.correct !== 'boolean' || !['APPROVED', 'REJECTED'].includes(x?.status) || x.correct !== (x.status === 'APPROVED') || !Number.isSafeInteger(x?.points) || typeof x?.replayed !== 'boolean') throw new UncertainError('INVALID_ACK')
      d.local.removeItem(reqKey(cid, pid, taskId))
      d.local.setItem(doneKey(cid, pid, taskId), JSON.stringify({ correct: x.correct }))
      return { correct: x.correct, status: x.correct ? 'approved' : 'rejected', points: x.points, replayed: x.replayed }
    },
    quizAnswered(cid, pid, taskId) {
      try { const v = JSON.parse(d.local.getItem(doneKey(cid, pid, taskId)) ?? 'null'); return v && typeof v.correct === 'boolean' ? { correct: v.correct } : null } catch { return null }
    },
    async shopView(cid, pid) {
      needId(cid, pid)
      const p = cred(cid, pid)
      const shop = createRewardShopParticipant({ enabled: true, campaignId: cid, runId: p.runId, profileId: p.profileId, deviceToken: p.deviceToken, transport: d.transport })
      let v: any
      try { v = await shop.view() } catch (e) { throw shopError(e) }
      return {
        enabled: v.enabled, canBuy: v.can_buy, wallet: { earned: v.wallet.earned, spent: v.wallet.spent, available: v.wallet.available },
        items: v.items.filter((i: any) => i.active).map((i: any) => ({ id: i.id, name: i.name, description: i.description, points: i.points, available: i.available, version: i.version, ...(i.image_url ? { imageUrl: i.image_url } : {}) })),
        orders: v.orders.map((o: any) => ({ id: o.order_id, itemName: o.item_name, points: o.points, state: o.state, at: o.created_at })),
      } satisfies ShopView
    },
    async shopBuy(cid, pid, item) {
      needId(cid, pid, item.id)
      const p = cred(cid, pid)
      const k = shopKey(cid, pid, item.id, item.version)
      const requestId = d.local.getItem(k) ?? crypto.randomUUID()
      d.local.setItem(k, requestId)
      const shop = createRewardShopParticipant({ enabled: true, campaignId: cid, runId: p.runId, profileId: p.profileId, deviceToken: p.deviceToken, transport: d.transport })
      let r: any
      try { r = await shop.buy({ itemId: item.id, version: item.version, requestId, confirmed: true }) } catch (e) { throw shopError(e, true) }
      d.local.removeItem(k)
      return { orderId: r.order_id, points: r.points, replayed: r.replayed, wallet: { earned: r.wallet.earned, spent: r.wallet.spent, available: r.wallet.available } }
    },
  }
  return api
}

function shopError(e: unknown, write = false): Error {
  const m = (e as Error)?.message ?? ''
  if (m === 'MODULE_LOCKED' || m === 'FEATURE_NOT_ACCEPTED') return new UnavailableError('MODULE_NOT_CONNECTED')
  if (m === 'INVALID_REWARD_SHOP') return new UncertainError('INVALID_ACK')
  if (/^[A-Z_]+$/.test(m) && m !== 'REWARD_SHOP_UNAVAILABLE') return new RejectedError(m)
  return write ? new UncertainError() : new NetworkError()
}
