/**
 * LIVE game modules (R54 + reward shop exposure). Two parts:
 *  1. pure parsers that turn the owner record / public snapshot fields into `Campaign.modules` (mappers.ts calls them);
 *  2. `createLiveModules`, the ModulesApi on top of campaign-api, given the live adapter's own call paths.
 * Contract: backend/unified/docs/WS_SERVER_CONTRACTS.md. Unknown or malformed values are dropped, never guessed.
 */
import { createRewardShopParticipant } from 'gm/integration/reward-shop-client.mjs'
import type { CampaignModules, DailyChallenge, ModuleCaps } from '../../domain/modules'
import type { ModulesApi, QuizKey, ShopView } from '../modules'
import { createRewardShopOwner } from 'gm/integration/reward-shop-client.mjs'
import { shopItemInputError, type OwnerShopApi, type OwnerShopCatalog, type OwnerShopItem } from '../ownerShop'
import { flashInputError, quizInputError } from '../modules'
import { quizDoneKey, quizReqKey, readQuizDone, shopReqKey } from '../moduleKeys'
import { ForbiddenError, NetworkError, RejectedError, UnavailableError, UncertainError, RateLimitedError } from '../contracts'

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
    const caps: ModuleCaps = { dailyChallenge: x.daily_challenge === true, flashTasks: x.flash_tasks === true, quiz: x.quiz === true, rewardShop: x.reward_shop === true, raffles: false, wheel: false, studioHistory: x.studio_history_v1 === true }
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

// ws-shop: image reference (R31) and category (R65) pass through when the (validated) server answer has them.
const shopExtras = (i: any) => ({ ...(i.image_url ? { imageUrl: i.image_url } : {}), ...(Object.hasOwn(i, 'category') ? { category: i.category } : {}) })
const ownerItem = (i: any): OwnerShopItem => ({ id: i.id, name: i.name, description: i.description, points: i.points, stock: i.stock, available: i.available, active: i.active, version: i.version, perProfileLimit: i.per_profile_limit ?? null, ...shopExtras(i), ...(Object.hasOwn(i, 'image_request_id') ? { imageRequestId: i.image_request_id } : {}) })
const ownerCatalogView = (x: any): OwnerShopCatalog => ({ enabled: x.enabled, version: x.version, items: x.items.map(ownerItem), ...(x.categories === true ? { categories: true } : {}) })

export interface LiveModulesDeps {
  /** owner call through the live adapter's scoped runtime (adds campaign_id) with its error mapping. */
  owner(kind: 'read' | 'write', campaignId: string, action: string, body: J): Promise<any>
  /** owner call to campaign-workspace through the same scoped runtime (reward shop shop-* routes). */
  workspace(kind: 'read' | 'write', campaignId: string, action: string, body: J): Promise<any>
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
  /** ws-shop: public prize-picture upload (campaign-media). Absent unless this build accepted public media. */
  uploadImage?(campaignId: string, file: File): Promise<{ requestId: string; url: string }>
}

const codeOf = (data: any) => (typeof data?.code === 'string' ? data.code : '')
function participantError(res: { status: number; data: any; retryAfterMs?: number }): Error {
  const code = codeOf(res.data)
  if (res.status === 403) return new ForbiddenError()
  if (res.status === 409 && code === 'MODULE_LOCKED') return new UnavailableError('MODULE_NOT_CONNECTED')
  if (res.status === 429) return new RateLimitedError((res.retryAfterMs ?? 0) / 1000) // ws-infra (R62)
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

export function createLiveModules(d: LiveModulesDeps): ModulesApi & OwnerShopApi {
  const needId = (...ids: string[]) => { if (ids.some((i) => !UUID.test(i))) throw new RejectedError('INVALID_ID') }
  const reqKey = quizReqKey, doneKey = quizDoneKey, shopKey = shopReqKey
  const cred = (cid: string, pid: string) => { const p = d.findProfile(cid, pid); if (!p) throw new ForbiddenError(); return p }

  // Owner shop: the shared validating client (gm/integration) over the scoped campaign-workspace call (only that
  // function serves shop-*). 'catalog'/'orders' are reads.
  const shopOwner = (cid: string) => createRewardShopOwner({ enabled: true, campaignId: cid, call: (action: string, body: J) => d.workspace(action === 'shop-catalog' || action === 'shop-orders' ? 'read' : 'write', cid, action, body) })
  const ownerShop = async <T,>(write: boolean, fn: () => Promise<T>): Promise<T> => { try { return await fn() } catch (e) { throw ownerShopError(e, write) } }

  const api: ModulesApi & OwnerShopApi = {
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
    quizAnswered: (cid, pid, taskId) => readQuizDone(d.local, cid, pid, taskId),
    async shopView(cid, pid) {
      needId(cid, pid)
      const p = cred(cid, pid)
      const shop = createRewardShopParticipant({ enabled: true, campaignId: cid, runId: p.runId, profileId: p.profileId, deviceToken: p.deviceToken, transport: d.transport })
      let v: any
      try { v = await shop.view() } catch (e) { throw shopError(e) }
      settleShopRequests(d.local, cid, pid, v.orders.map((o: any) => o.request_id))
      return {
        enabled: v.enabled, canBuy: v.can_buy, wallet: { earned: v.wallet.earned, spent: v.wallet.spent, available: v.wallet.available, deficit: v.wallet.deficit },
        items: v.items.filter((i: any) => i.active).map((i: any) => ({ id: i.id, name: i.name, description: i.description, points: i.points, available: i.available, version: i.version, stock: i.stock, perProfileLimit: i.per_profile_limit ?? null, ...shopExtras(i) })),
        orders: v.orders.map((o: any) => ({ id: o.order_id, itemId: o.item_id, itemName: o.item_name, points: o.points, state: o.state, at: o.created_at })),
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
      return { orderId: r.order_id, points: r.points, replayed: r.replayed, wallet: { earned: r.wallet.earned, spent: r.wallet.spent, available: r.wallet.available, deficit: r.wallet.deficit } }
    },
    async shopCatalog(cid) {
      needId(cid)
      return ownerShop(false, async () => ownerCatalogView(await shopOwner(cid).catalog()))
    },
    async shopToggle(cid, enabled, version) {
      needId(cid)
      return ownerShop(true, async () => { const r = ownerCatalogView(await shopOwner(cid).toggle({ enabled, version, confirmed: true })); d.invalidate(cid); return r })
    },
    async shopSaveItem(cid, item) {
      needId(cid, item.id)
      const err = shopItemInputError(item)
      if (err) throw new RejectedError('INVALID_SHOP_ITEM', err)
      // ws-shop: category / image only when given (undefined keeps what the server stores; null clears).
      const extra = { ...(item.category !== undefined ? { category: item.category } : {}), ...(item.imageRequestId !== undefined ? { image_request_id: item.imageRequestId } : {}) }
      return ownerShop(true, async () => (await shopOwner(cid).saveItem({ id: item.id, name: item.name.trim(), description: item.description, points: item.points, stock: item.stock, active: item.active, version: item.version, per_profile_limit: item.perProfileLimit, ...extra, confirmed: true })).items.map(ownerItem))
    },
    async shopOrders(cid, afterId = null) {
      needId(cid)
      if (afterId) needId(afterId)
      return ownerShop(false, async () => {
        const r = await shopOwner(cid).orders({ afterId: afterId ?? null, limit: 50 })
        return { orders: r.orders.map((o: any) => ({ id: o.id, alias: o.alias, itemName: o.item_name, points: o.points, state: o.state, at: o.created_at, itemId: o.item_id })), nextCursor: r.next_cursor }
      })
    },
    async shopResolve(cid, orderId, state) {
      needId(cid, orderId)
      return ownerShop(true, async () => { const r = await shopOwner(cid).resolve({ orderId, state, confirmed: true }); return { orderId: r.order_id, state: r.state } })
    },
    // ws-shop: only where the build accepted public media (the deps carry the uploader); otherwise the owner form shows no upload.
    ...(d.uploadImage ? { shopUploadImage: async (cid: string, file: File) => { needId(cid); return d.uploadImage!(cid, file) } } : {}),
  }
  return api
}

/** ws-shop: a buy whose answer was lost keeps its request id on this device (a retry is the same request). Once the
 * server's own order list shows that id, the stored key is settled and removed. */
function settleShopRequests(local: Storage, cid: string, pid: string, seen: string[]) {
  try {
    const prefix = `gm:live:shop:v1:${cid}:${pid}:`.toLowerCase(), done = new Set(seen.map((x) => x.toLowerCase()))
    for (let n = local.length - 1; n >= 0; n--) { const k = local.key(n); if (k?.startsWith(prefix) && done.has((local.getItem(k) ?? '').toLowerCase())) local.removeItem(k) }
  } catch { /* storage unavailable: nothing to settle */ }
}

/** Owner shop errors: env gate off (409 DISABLED) or R30 missing = "not connected"; a bad server shape = uncertain. */
function ownerShopError(e: unknown, write: boolean): Error {
  if (e instanceof RejectedError && (e.code === 'DISABLED' || e.code === 'MODULE_LOCKED')) return new UnavailableError('MODULE_NOT_CONNECTED')
  const m = (e as Error)?.message ?? ''
  if (m === 'FEATURE_NOT_ACCEPTED') return new UnavailableError('MODULE_NOT_CONNECTED')
  if (m === 'INVALID_REWARD_SHOP') return write ? new UncertainError('INVALID_ACK') : new NetworkError()
  return e as Error
}

function shopError(e: unknown, write = false): Error {
  const m = (e as Error)?.message ?? ''
  if (m === 'MODULE_LOCKED' || m === 'FEATURE_NOT_ACCEPTED') return new UnavailableError('MODULE_NOT_CONNECTED')
  if (m === 'INVALID_REWARD_SHOP') return new UncertainError('INVALID_ACK')
  if (/^[A-Z_]+$/.test(m) && m !== 'REWARD_SHOP_UNAVAILABLE') return new RejectedError(m)
  return write ? new UncertainError() : new NetworkError()
}
