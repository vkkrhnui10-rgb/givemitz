/**
 * The show around the quiz: when things happen on stage. Pure functions, shared by the big screen and the phones, so both
 * reveal an answer in the same beat without a single extra message. The game itself (state, points, time) stays in engine.ts.
 */
import { count } from '../../lib/count'
import type { Distribution, PublicView, QOption, Theme } from './engine'

/** Every track and every light runs on one tempo (120), counted from the SERVER clock: phones and screen pulse together. */
export const BEAT_MS = 500
/** Negative delay that puts a CSS animation of `period` ms on the shared beat. */
export const beatDelay = (offset: number, period = BEAT_MS * 2, now = Date.now()) => -Math.round((now + offset) % period)

/** 0 = the question just opened, 1 = the buzzer. The last five seconds always feel tense, also in a long question. */
export function tensionAt(remainingMs: number, totalMs: number): number {
  if (totalMs <= 0) return 0
  const t = 1 - Math.min(Math.max(remainingMs / totalMs, 0), 1)
  return remainingMs <= 5000 ? Math.max(t, 0.86 + (1 - Math.max(remainingMs, 0) / 5000) * 0.14) : Math.min(t, 0.85)
}

export interface RevealPlan { out: { id: string; at: number }[]; hitAt: number }
/** Wrong answers leave the stage one by one, the most tempting one last; then the right answer is hit. */
export function revealPlan(options: QOption[], correct: string[], dist: Pick<Distribution, 'counts'>): RevealPlan {
  const wrong = options.map((o, i) => ({ id: o.id, i, n: dist.counts[o.id] ?? 0 })).filter((o) => !correct.includes(o.id))
  wrong.sort((a, b) => a.n - b.n || b.i - a.i)
  const out = wrong.map((o, k) => ({ id: o.id, at: BEAT_MS * (k + 1) }))
  return { out, hitAt: BEAT_MS * (wrong.length + 2) }
}

type Row = NonNullable<PublicView['board']>[number]
export interface RaceRow extends Row { fromPlace: number | null; fromScore: number }
/** Where each racer starts: its row and score on the previous board. A newcomer has no start row and enters from below. */
export function raceRows(prev: Row[] | null, cur: Row[]): RaceRow[] {
  return cur.map((r) => {
    const i = (prev ?? []).findIndex((p) => p.name === r.name && p.avatar === r.avatar)
    return { ...r, fromPlace: i < 0 ? null : i, fromScore: i < 0 ? 0 : Math.min(prev![i].score, r.score) }
  })
}
/** One true sentence about the race, or nothing. */
export function raceNews(prev: Row[] | null, cur: Row[]): string {
  if (!prev?.length || !cur.length) return ''
  const was = prev.filter((p) => p.rank === 1), now = cur.filter((p) => p.rank === 1)
  if (now.length === 1 && was.length && !was.some((p) => p.name === now[0].name)) return `הובלה חדשה: ${now[0].name}`
  const jump = [...cur].sort((a, b) => b.up - a.up)[0]
  if (jump.up >= 2) return `זינוק של ${jump.up} מקומות: ${jump.name}`
  if (cur.length > 1 && cur[0].score > cur[1].score && cur[0].score - cur[1].score <= 150) return `רק ${count(cur[0].score - cur[1].score, 'נקודה אחת', 'נקודות')} בין המקום הראשון לשני`
  return ''
}

export type PodiumAct = { a: 'title' | 'rest' | 'third' | 'second' | 'drum' | 'winner'; ms: number }
/** Only acts that have someone to show; nobody with zero points is ever on stage. */
export function podiumActs(rows: Row[]): PodiumAct[] {
  const has = (r: number) => rows.some((x) => x.rank === r && x.score > 0)
  if (!has(1)) return [{ a: 'title', ms: 0 }]
  const out: PodiumAct[] = [{ a: 'title', ms: 1500 }]
  if (has(4) || has(5)) out.push({ a: 'rest', ms: 1500 })
  if (has(3)) out.push({ a: 'third', ms: 2000 })
  if (has(2)) out.push({ a: 'second', ms: 2000 })
  out.push({ a: 'drum', ms: 3000 }, { a: 'winner', ms: 0 })
  return out
}

/** Text size step for the big screen: a short question is huge, a long one still fits without scrolling. */
export const fit = (text: string) => (text.length <= 34 ? 'xl' : text.length <= 80 ? 'l' : text.length <= 150 ? 'm' : 's')

export type Dust = 'dust' | 'stars' | 'embers' | 'leaves' | 'bubbles' | 'flags'
/** What floats in the air, and how the band plays, per theme. */
export const MOOD: Record<Theme, { dust: Dust; key: number; drums: number }> = {
  classic: { dust: 'dust', key: 0, drums: 1 }, sport: { dust: 'flags', key: 2, drums: 1.1 }, adventure: { dust: 'leaves', key: -2, drums: 0.9 }, space: { dust: 'stars', key: -3, drums: 0.85 },
  holiday: { dust: 'embers', key: 0, drums: 1 }, youth: { dust: 'flags', key: 1, drums: 1.1 }, school: { dust: 'dust', key: 3, drums: 0.9 }, calm: { dust: 'bubbles', key: -4, drums: 0.4 },
}
