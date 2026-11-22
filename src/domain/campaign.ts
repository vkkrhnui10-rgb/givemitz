/**
 * Shared campaign data model.
 * The wizard (next sprint) writes a CampaignDraft; the campaign page, the
 * "החיו את הקמפיין" simulation and the dashboard all read the same shape.
 */

export type OrgType = 'branch' | 'school' | 'nonprofit' | 'community' | 'organization'

export type ActivityType = 'good-deeds' | 'competition' | 'tasks' | 'learning'

export type CampaignStatus = 'draft' | 'trial' | 'active' | 'ended'

export type GroupColor = 'spark' | 'sky' | 'coral' | 'sun'

export interface Group {
  id: string
  name: string
  color: GroupColor
}

export interface Participant {
  id: string
  displayName: string
  groupId: string
}

export interface TaskTemplate {
  id: string
  title: string
  points: number
  activity: ActivityType
}

export interface CampaignDraft {
  orgType: OrgType
  orgName: string
  title: string
  activities: ActivityType[]
  competition: { enabled: boolean; groups: Group[] }
  schedule: { startsAt: string; durationDays: number }
  goal: { label: string; target: number }
  status: CampaignStatus
}

/** A single thing that happened in a campaign (real or simulated). */
export interface ActivityEvent {
  id: string
  participantId: string
  groupId: string
  taskTitle: string
  points: number
  at: number
  kind: 'task' | 'surprise' | 'milestone'
  /** true for anything produced by the simulation — never mixed with real data */
  simulated: boolean
}

export const ORG_TYPE_LABEL: Record<OrgType, string> = {
  branch: 'סניף',
  school: 'בית ספר',
  nonprofit: 'עמותה',
  community: 'קהילה',
  organization: 'ארגון',
}

export const ACTIVITY_LABEL: Record<ActivityType, string> = {
  'good-deeds': 'מעשים טובים',
  competition: 'תחרות קבוצות',
  tasks: 'משימות ואתגרים',
  learning: 'לימוד והתמדה',
}
