import type { StaffRole } from '../api/contracts'
/** Role → server permissions (S42 allows read|review|studio|coach; viewer = read only; guide is scoped to one group). */
export const ROLE_PERMS: Record<StaffRole, string[]> = { manager: ['coach', 'read', 'review', 'studio'], guide: ['read', 'review'], viewer: ['read'] }
export const ROLE_LABEL: Record<StaffRole, { t: string; d: string }> = {
  manager: { t: 'מנהל/ת שותף/ה', d: 'רואה הכל, מאשר דיווחים ועורך עיצוב והודעות' },
  guide: { t: 'מדריך/ה של קבוצה', d: 'רואה ומאשר דיווחים של הקבוצה שלו בלבד' },
  viewer: { t: 'צפייה בלבד', d: 'רואה את הנתונים בלי לשנות כלום' },
}
