import type { StaffRole } from '../api/contracts'
/** Role → server permissions (S42 allows read|review|studio|coach; viewer = read only; guide is scoped to one group). */
export const ROLE_PERMS: Record<StaffRole, string[]> = { manager: ['coach', 'read', 'review', 'studio'], guide: ['read', 'review'], viewer: ['read'] }
export const ROLE_LABEL: Record<StaffRole, { t: string; d: string }> = {
  manager: { t: 'מנהל/ת שותף/ה', d: 'רואה את כל הקמפיין ומאשר דיווחים. עריכה, תשלום והפעלה נשארים אצלכם' },
  guide: { t: 'מדריך/ה של קבוצה', d: 'רואה ומאשר דיווחים של הקבוצה שלו בלבד' },
  viewer: { t: 'צפייה בלבד', d: 'רואה את הנתונים בלי לשנות כלום' },
}

/**
 * A second invite to the same email (round 2, "יום בחיי קמפיין"): the server keeps ONE staff row per person per campaign
 * (gm_campaign_staff primary key), so accepting the newer invite replaces the role and group of the first. A branch
 * coordinator who invites one counselor for two tribes ends up with one tribe that has no counselor, and nothing says so.
 * Returns the pending invite this email already has, so the form can warn before a second link is made.
 */
export function pendingInviteFor<T extends { email: string }>(email: string, invites: readonly T[]): T | null {
  const e = email.trim().toLowerCase()
  return e ? invites.find((i) => i.email.trim().toLowerCase() === e) ?? null : null
}
