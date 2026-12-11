/**
 * Game modules API (R54: daily challenge, flash task, quiz; R30/R31+R54: reward shop for participants).
 * Contract: backend/unified/docs/WS_SERVER_CONTRACTS.md. Implemented by the live adapter (src/api/live/modules.ts)
 * and the demo store (src/api/demoModules.ts, local and clearly labelled).
 *
 * Until the integrator wires `modules` into GiveMitzApi (requests/ws-modules.md), `modulesFor` returns the demo
 * implementation for demo campaigns and null for live ones, so every live module control stays "בקרוב".
 */
import type { Campaign } from '../domain/app'
import { api } from './index'
import { demoModules } from './demoModules'
import type { ShopCategory } from './shopCategories'
export type { ShopCategory } from './shopCategories'

export interface QuizKey {
  configured: boolean
  options: string[]
  /** owner only, read from the owner's own record; never sent to participants */
  correct: string | null
  /** the task version (optimistic lock for save/clear) */
  version: number
  /** someone already answered: the key can no longer change */
  locked: boolean
}
export interface QuizResult { correct: boolean; status: 'approved' | 'rejected'; points: number; replayed: boolean }
export interface ShopItem {
  id: string; name: string; description: string; points: number; available: number; version: number; imageUrl?: string
  /** ws-shop: total units (R30 view), per-participant cap (R31, null = none), category (R65; absent on an older server) */
  stock?: number; perProfileLimit?: number | null; category?: ShopCategory | null
}
export interface ShopOrder { id: string; itemId?: string; itemName: string; points: number; state: 'RESERVED' | 'FULFILLED' | 'CANCELLED'; at: string }
export interface ShopView {
  enabled: boolean; canBuy: boolean
  /** earned = approved points in this run (the ranking score); spending lowers only `available`. deficit > 0 after a negative correction. */
  wallet: { earned: number; spent: number; available: number; deficit?: number }
  items: ShopItem[]; orders: ShopOrder[]
  /** demo store only: the labelled starting balance added so the demo can be tried */
  demoBonus?: number
}
export interface ShopReceipt { orderId: string; points: number; replayed: boolean; wallet: ShopView['wallet'] }

export interface ModulesApi {
  mode: 'demo' | 'live'
  /** owner: daily challenge on/off (admin-set-daily-challenge) */
  setDailyChallenge(campaignId: string, on: boolean): Promise<{ on: boolean; changed: boolean }>
  /** owner: flash window (admin-flash-window). endsAt null clears it; startsAt null = from now. */
  flashWindow(campaignId: string, taskId: string, w: { startsAt: string | null; endsAt: string | null }): Promise<{ scheduledFrom: string | null; availableUntil: string | null; changed: boolean }>
  /** owner: the quiz key of one task (admin-quiz read/save/clear) */
  quizRead(campaignId: string, taskId: string): Promise<QuizKey>
  quizSave(campaignId: string, taskId: string, v: { options: string[]; correct: string; version: number }): Promise<QuizKey>
  quizClear(campaignId: string, taskId: string, version: number): Promise<QuizKey>
  /** participant: one answer per task (participant-quiz-answer). The result never names the correct answer. */
  answerQuiz(campaignId: string, profileId: string, taskId: string, answer: string): Promise<QuizResult>
  /** this device's own settled answer for a quiz task (right/wrong only), or null */
  quizAnswered(campaignId: string, profileId: string, taskId: string): { correct: boolean } | null
  /** participant: reward shop (participant-shop-view / participant-shop-buy). Spending never lowers ranking. */
  shopView?(campaignId: string, profileId: string): Promise<ShopView>
  shopBuy?(campaignId: string, profileId: string, item: { id: string; version: number }): Promise<ShopReceipt>
}

/** The modules API for this campaign: the demo store for demo campaigns, the live adapter's once wired, else null. */
export function modulesFor(c: Pick<Campaign, 'demo'> | null | undefined): ModulesApi | null {
  if (!c) return null
  if (c.demo) return demoModules
  return (api as typeof api & { modules?: ModulesApi }).modules ?? null
}

/** Small input rules shared by the owner form and both adapters (server limits: 2–6 options, 1–80 chars, unique, no <>). */
export function quizInputError(options: string[], correct: string): string | null {
  const o = options.map((x) => x.trim())
  if (o.length < 2 || o.length > 6) return 'צריך בין 2 ל-6 תשובות.'
  if (o.some((x) => !x || [...x].length > 80)) return 'כל תשובה צריכה להיות באורך 1 עד 80 תווים.'
  if (o.some((x) => /[<>\u0000-\u001f\u007f]/.test(x))) return 'אי אפשר להשתמש בתווים < או > בתשובות.'
  if (new Set(o).size !== o.length) return 'יש שתי תשובות זהות.'
  if (!o.includes(correct.trim())) return 'סמנו איזו תשובה נכונה.'
  return null
}

/** Flash window rules (server: end in the future, end after start, at most 7 days). */
export function flashInputError(startsAt: string | null, endsAt: string, now = Date.now()): string | null {
  const s = startsAt ? Date.parse(startsAt) : now, e = Date.parse(endsAt)
  if (!Number.isFinite(e) || !Number.isFinite(s)) return 'בחרו שעת סיום.'
  if (e <= now) return 'שעת הסיום כבר עברה.'
  if (e <= s) return 'שעת הסיום צריכה להיות אחרי שעת ההתחלה.'
  if (e - s > 7 * 864e5) return 'משימת בזק יכולה להימשך עד 7 ימים.'
  return null
}
