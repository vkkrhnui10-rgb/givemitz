/**
 * The example campaign's example participants and reports. Seeded into the demo database itself (demoAdapter), so the
 * public page, the overview, the people list, the reports to approve and the analytics all read the SAME numbers.
 */
import type { Campaign, Report } from '../domain/app'

export interface Person { profileId: string; alias: string; groupId: string | null; joinedAt: number }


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

