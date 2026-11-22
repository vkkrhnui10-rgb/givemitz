/**
 * MOCK DATA — sample campaign used only for marketing previews and simulation.
 * Never shown as real activity.
 */
import type { CampaignDraft, Participant, TaskTemplate } from '../domain/campaign'

export const demoCampaign: CampaignDraft = {
  orgType: 'branch',
  orgName: 'סניף אריאל קריית מלאכי',
  title: 'סיירת עם כלביא',
  activities: ['good-deeds', 'competition', 'tasks'],
  competition: {
    enabled: true,
    groups: [
      { id: 'g1', name: 'ארזים', color: 'spark' },
      { id: 'g2', name: 'אלונים', color: 'sky' },
      { id: 'g3', name: 'תמרים', color: 'coral' },
      { id: 'g4', name: 'זיתים', color: 'sun' },
    ],
  },
  schedule: { startsAt: '2026-12-01', durationDays: 30 },
  goal: { label: 'מעשים טובים', target: 2000 },
  status: 'draft',
}

export const demoParticipants: Participant[] = [
  { id: 'p1', displayName: 'יוסף מ.', groupId: 'g1' },
  { id: 'p2', displayName: 'אריאל ש.', groupId: 'g2' },
  { id: 'p3', displayName: 'נועם ק.', groupId: 'g3' },
  { id: 'p4', displayName: 'איתי ל.', groupId: 'g4' },
  { id: 'p5', displayName: 'דוד ר.', groupId: 'g1' },
  { id: 'p6', displayName: 'אורי ב.', groupId: 'g2' },
  { id: 'p7', displayName: 'שמואל ג.', groupId: 'g3' },
  { id: 'p8', displayName: 'עידו פ.', groupId: 'g4' },
  { id: 'p9', displayName: 'הראל ט.', groupId: 'g1' },
  { id: 'p10', displayName: 'אליה נ.', groupId: 'g2' },
  { id: 'p11', displayName: 'משפחת כהן', groupId: 'g3' },
  { id: 'p12', displayName: 'יונתן ח.', groupId: 'g4' },
]

export const demoTasks: TaskTemplate[] = [
  { id: 't1', title: 'עזר לשכן עם הקניות', points: 15, activity: 'good-deeds' },
  { id: 't2', title: 'ביקור אצל קשיש בשכונה', points: 25, activity: 'good-deeds' },
  { id: 't3', title: 'איסוף מזון לנזקקים', points: 30, activity: 'good-deeds' },
  { id: 't4', title: 'שיעור לימוד יומי', points: 10, activity: 'learning' },
  { id: 't5', title: 'הכנת כריכים לחיילים', points: 20, activity: 'tasks' },
  { id: 't6', title: 'ניקיון גינה ציבורית', points: 25, activity: 'tasks' },
  { id: 't7', title: 'מכתב תודה לצוות בית החולים', points: 15, activity: 'good-deeds' },
  { id: 't8', title: 'אתגר: 7 ימים ברצף', points: 40, activity: 'tasks' },
]

/** Starting scores so the demo opens mid-campaign, not at zero. */
export const demoSeedScores: Record<string, number> = { g1: 1180, g2: 1240, g3: 1090, g4: 960 }
export const demoSeedCompleted = 1248
