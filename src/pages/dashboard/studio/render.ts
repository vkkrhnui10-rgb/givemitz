/**
 * The looks of GiveMitz flyers: the campaign page's templates (flat colour fields, soft translucent cells, pill
 * marks, heavy numbers). The server stores `theme` as one of its 8 ids; here each id is one of the campaign page's
 * looks. compose.ts turns a look into layers; proRender.ts draws them.
 */
import type { FlyerDoc, StudioTheme } from '../../../domain/studio'
import type { TemplateId } from '../../../domain/app'

export interface Look { label: string; bg: string; fg: string; accent: string; mark: 'none' | 'blob' | 'stars' | 'frame' | 'leaf' | 'dots' | 'rule' | 'double' }
/** Colours taken from the campaign page templates (components/app/app.css), so a flyer matches its campaign. */
export const LOOKS: Record<StudioTheme, Look> = {
  youth: { label: 'סניף', bg: '#2c3544', fg: '#ffffff', accent: '#16b89d', mark: 'none' },
  school: { label: 'שמח', bg: '#ffc933', fg: '#1f2530', accent: '#ff5a6e', mark: 'blob' },
  night: { label: 'לילה', bg: '#101a3d', fg: '#f3f5ff', accent: '#ffc933', mark: 'stars' },
  premium: { label: 'יוקרתי', bg: '#121418', fg: '#efe4c8', accent: '#d6b25e', mark: 'frame' },
  community: { label: 'טבע', bg: '#2f5d50', fg: '#f6f3e8', accent: '#f2a541', mark: 'leaf' },
  bright: { label: 'יום המעשים הטובים', bg: '#a8105a', fg: '#ffffff', accent: '#ffd23f', mark: 'dots' },
  minimal: { label: 'נקי', bg: '#ffffff', fg: '#343e4e', accent: '#16b89d', mark: 'rule' },
  torah: { label: 'קלאסי', bg: '#1d3557', fg: '#f4efe2', accent: '#e9c46a', mark: 'double' },
}
export const TEMPLATE_LOOK: Record<TemplateId, StudioTheme> = { branch: 'youth', happy: 'school', night: 'night', luxury: 'premium', garden: 'community', goodday: 'bright', blank: 'minimal' }


/** Re-colour a document for a look, keeping its layout. Accent goes to the number and the tag, text gets the look's ink. */
export function applyLook(d: FlyerDoc, theme: StudioTheme): FlyerDoc {
  const l = LOOKS[theme]
  return { ...d, theme, palette: { bg: l.bg, accent: l.accent }, layers: d.layers.map((x) => ({ ...x, color: x.id === 'value' ? l.accent : x.id === 'badge' ? l.accent : l.fg })) }
}
