/** Real screenshots for the role guides (written by scripts/guide-shots.py; do not edit by hand). */
import iManagerReady from '../../assets/guides/manager-ready.webp'
import iManagerDashboard from '../../assets/guides/manager-dashboard.webp'
import iManagerShare from '../../assets/guides/manager-share.webp'
import iGuideAccept from '../../assets/guides/guide-accept.webp'
import iGuideScreen from '../../assets/guides/guide-screen.webp'
import iTeacherMarked from '../../assets/guides/teacher-marked.webp'
import iParticipantClassCode from '../../assets/guides/participant-class-code.webp'
import iHostLobby from '../../assets/guides/host-lobby.webp'
import iHostQuestion from '../../assets/guides/host-question.webp'
import iHostScreen from '../../assets/guides/host-screen.webp'
import iParticipantProfile from '../../assets/guides/participant-profile.webp'
import iParticipantCode from '../../assets/guides/participant-code.webp'
import iParticipantApproved from '../../assets/guides/participant-approved.webp'

export type GuideShot = { src: string; w: number; h: number; phone: boolean }
export const GUIDE_SHOTS: Record<string, GuideShot> = {
  'manager-ready': { src: iManagerReady, w: 600, h: 730, phone: false },
  'manager-dashboard': { src: iManagerDashboard, w: 960, h: 600, phone: false },
  'manager-share': { src: iManagerShare, w: 520, h: 770, phone: false },
  'guide-accept': { src: iGuideAccept, w: 220, h: 186, phone: true },
  'guide-screen': { src: iGuideScreen, w: 220, h: 338, phone: true },
  'teacher-marked': { src: iTeacherMarked, w: 220, h: 349, phone: true },
  'participant-class-code': { src: iParticipantClassCode, w: 220, h: 352, phone: true },
  'host-lobby': { src: iHostLobby, w: 960, h: 600, phone: false },
  'host-question': { src: iHostQuestion, w: 960, h: 600, phone: false },
  'host-screen': { src: iHostScreen, w: 960, h: 540, phone: false },
  'participant-profile': { src: iParticipantProfile, w: 220, h: 307, phone: true },
  'participant-code': { src: iParticipantCode, w: 220, h: 208, phone: true },
  'participant-approved': { src: iParticipantApproved, w: 220, h: 214, phone: true },
}
