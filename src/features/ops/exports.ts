/** CSV exports from the server aggregates (UTF-8 BOM, CRLF, RFC 4180 quoting, formula protection: src/lib/csv.ts). */
import type { Analytics, OpsApi, OrgOverview, ParticipantStat } from '../../api/ops'
import { toCsv } from '../../lib/csv'

const day = (iso: string | null) => (iso ? new Date(iso).toLocaleString('he-IL', { timeZone: 'Asia/Jerusalem' }) : '')
export const csvDaily = (a: Analytics) => toCsv(['תאריך', 'דיווחים', 'אושרו', 'נדחו', 'ממתינים', 'משתתפים פעילים', 'חדשים', 'חוזרים'], a.byDay.map((d) => [d.date, d.reports, d.approved, d.rejected, d.pending, d.active, d.new, d.returning]))
export const csvGroups = (a: Analytics) => toCsv(['קבוצה', 'משתתפים', 'פעילים', 'דיווחים', 'אושרו', 'נקודות'], a.groups.map((g) => [g.name, g.participants, g.active, g.reports, g.approved, g.points]))
export const csvTasks = (a: Analytics) => toCsv(['משימה', 'פעילה', 'דיווחים', 'אושרו', 'נדחו', 'משתתפים'], a.tasks.map((t) => [t.title, t.active ? 'כן' : 'לא', t.reports, t.approved, t.rejected, t.participants]))
export const csvHours = (a: Analytics) => toCsv(['שעה', 'דיווחים', 'אושרו'], (a.byHour ?? []).map((h) => [`${String(h.hour).padStart(2, '0')}:00`, h.reports, h.approved]))
export function csvParticipants(rows: ParticipantStat[], groupName: (id: string | null) => string) {
  return toCsv(['מקום', 'שם', 'קבוצה', 'נקודות', 'דיווחים', 'אושרו', 'נדחו', 'ממתינים', 'דיווח ראשון', 'דיווח אחרון'], rows.map((r) => [r.rank, r.alias, groupName(r.groupId), r.points, r.reports, r.approved, r.rejected, r.pending, day(r.firstAt), day(r.lastAt)]))
}
export function csvOrg(o: OrgOverview) {
  return toCsv(['קמפיין', 'סטטוס', 'משתתפים', 'פעילים', 'השתתפות %', 'דיווחים', 'אושרו', 'נקודות', 'יעד', 'התקדמות'], o.campaigns.map((c) => [c.name, c.status, c.totals?.participants ?? '', c.totals?.activeParticipants ?? '', c.totals && c.totals.participants ? Math.round((100 * c.totals.activeParticipants) / c.totals.participants) : '', c.totals?.reports ?? '', c.totals?.approved ?? '', c.totals?.points ?? '', c.goal.amount ?? '', c.goal.progress ?? '']))
}
/** Every participant, page by page from the server (500 a page, at most 40 pages = 20,000). */
export async function allParticipants(ops: OpsApi, campaignId: string, onPage?: (n: number) => void): Promise<ParticipantStat[]> {
  const out: ParticipantStat[] = []
  let offset: number | null = 0
  for (let i = 0; i < 40 && offset !== null; i++) {
    const p = await ops.participants(campaignId, { sort: 'points', limit: 500, offset })
    out.push(...p.rows); onPage?.(out.length); offset = p.nextOffset
  }
  return out
}
