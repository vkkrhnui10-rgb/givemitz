/**
 * What a visitor typed on an audience page (the name, the tribes or classes) opens the campaign wizard already filled, on the
 * first question that is still open. Same browser draft the wizard keeps for itself; nothing is sent anywhere.
 */
import type { Draft } from '../pages/start/StartPage'
import { COLORS, type OrgKind } from '../domain/app'

export const DRAFT_KEY = 'givemitz:wizard-draft'
export type Seed = { orgKind: OrgKind; name?: string; groups?: string[]; focus?: Draft['focus']; hours?: number; competition?: Draft['competition'] }

export function seedWizard(s: Seed) {
  const groups = (s.groups ?? []).map((n) => n.trim()).filter(Boolean)
  const d: Partial<Draft> = {
    fromPage: true, orgKind: s.orgKind, name: s.name?.trim() ?? '',
    competition: s.competition ?? 'group',
    ...(s.focus ? { focus: s.focus } : {}), ...(s.hours ? { durationHours: s.hours } : {}),
    ...(groups.length >= 2 ? { groups: groups.map((name, i) => ({ id: `g${i + 1}`, name, color: COLORS[i % COLORS.length] })) } : {}),
  }
  try { localStorage.setItem(DRAFT_KEY, JSON.stringify(d)) } catch { /* private mode: the wizard opens empty */ }
}
