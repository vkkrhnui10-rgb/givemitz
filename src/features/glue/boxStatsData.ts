/**
 * ws-glue: surprise-box counters for analytics and the end report (data side, no UI). Server: R61 gm_r61_box_stats through R58's
 * extension point (run- and group-scoped, no names, no texts). Demo: the same counters from the local boxes store.
 */
import type { BoxDesign } from '../../api/boxes'
import { demoBoxes } from '../../api/demoBoxes'

export interface BoxStats {
  enabled: boolean; activeBoxes: number; granted: number; opened: number; sealed: number; auto: number; manual: number; participants: number; points: number
  prizesPending: number; prizesRedeemed: number; prizesCancelled: number; byBox: { boxId: string; title: string; design: BoxDesign; granted: number; opened: number }[]
}
const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : 0)
const DESIGNS: BoxDesign[] = ['gift', 'treasure', 'gold', 'parcel', 'trophy', 'hanukkah', 'festive', 'brand']

/** Strict mapping of the server's `extensions.boxes` (unknown keys ignored; a malformed answer shows nothing). */
export function parseBoxStats(raw: unknown): BoxStats | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const x = raw as Record<string, unknown>
  if (typeof x.enabled !== 'boolean') return null
  return {
    enabled: x.enabled, activeBoxes: n(x.active_boxes), granted: n(x.granted), opened: n(x.opened), sealed: n(x.sealed), auto: n(x.auto), manual: n(x.manual),
    participants: n(x.participants), points: n(x.points), prizesPending: n(x.prizes_pending), prizesRedeemed: n(x.prizes_redeemed), prizesCancelled: n(x.prizes_cancelled),
    byBox: (Array.isArray(x.by_box) ? x.by_box : []).slice(0, 8).flatMap((b) => {
      if (!b || typeof b !== 'object') return []
      const y = b as Record<string, unknown>
      return typeof y.box_id === 'string' && typeof y.title === 'string' ? [{ boxId: y.box_id, title: y.title.slice(0, 40), design: (DESIGNS.includes(y.design as BoxDesign) ? y.design : 'gift') as BoxDesign, granted: n(y.granted), opened: n(y.opened) }] : []
    }),
  }
}

/** Demo: the same counters (server field names) from the local boxes store, optionally for one group. */
export async function demoBoxStats(cid: string, groupId: string | null = null): Promise<Record<string, unknown>> {
  const [list, gr] = await Promise.all([demoBoxes.list(cid), demoBoxes.grants(cid, 'all')])
  const g = gr.grants.filter((x) => !groupId || x.groupId === groupId)
  const by = new Map<string, { granted: number; opened: number }>()
  for (const x of g) { const v = by.get(x.boxId) ?? { granted: 0, opened: 0 }; v.granted++; if (x.state === 'opened') v.opened++; by.set(x.boxId, v) }
  return {
    enabled: list.boxes.length > 0, active_boxes: list.boxes.filter((b) => b.active).length, granted: g.length, opened: g.filter((x) => x.state === 'opened').length,
    sealed: g.filter((x) => x.state === 'sealed').length, auto: g.filter((x) => x.source === 'auto').length, manual: g.filter((x) => x.source === 'manual').length,
    participants: new Set(g.map((x) => x.profileId)).size, points: g.reduce((s, x) => s + x.points, 0),
    prizes_pending: g.filter((x) => x.prizeState === 'PENDING').length, prizes_redeemed: g.filter((x) => x.prizeState === 'REDEEMED').length, prizes_cancelled: g.filter((x) => x.prizeState === 'CANCELLED').length,
    by_box: [...by.entries()].sort((a, b) => b[1].granted - a[1].granted).slice(0, 8).map(([id, v]) => { const b = list.boxes.find((y) => y.id === id); return { box_id: id, title: b?.title ?? '', design: b?.design ?? 'gift', ...v } }),
  }
}

