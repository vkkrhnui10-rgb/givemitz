/**
 * Studio (flyer / WhatsApp message / certificate) types.
 * A saved flyer is the S47 "schema 1" design document: presentation only. Achievement numbers are never stored in it;
 * they are read fresh from the server (studio-draft) every time a flyer is opened or exported.
 */

export const FLYER_TYPES = ['teaser', 'launch', 'encourage', 'daily-summary', 'achievement', 'countdown', 'goal', 'thanks'] as const
export type FlyerType = (typeof FLYER_TYPES)[number]
export const MESSAGE_TYPES = ['teaser', 'launch', 'encourage', 'daily-summary', 'achievement', 'countdown', 'goal', 'participants', 'thanks', 'final-results'] as const
export type MessageType = (typeof MESSAGE_TYPES)[number]

export const THEMES = ['youth', 'torah', 'community', 'school', 'premium', 'bright', 'minimal', 'night'] as const
export type StudioTheme = (typeof THEMES)[number]
export const FORMATS = ['square', 'portrait', 'story'] as const
export type StudioFormat = (typeof FORMATS)[number]

export type LayerId = 'title' | 'headline' | 'value' | 'unit' | 'second' | 'third' | 'footer' | 'badge' | 'logo'
export interface StudioLayer { id: LayerId; x: number; y: number; w: number; h: number; size: number; color: string; align: 'left' | 'center' | 'right'; weight: 400 | 700 | 900; visible: boolean }
export interface FlyerDoc {
  schema: 1
  type: FlyerType
  theme: StudioTheme
  format: StudioFormat
  content: { title: string; headline: string; footer: string; badge: string }
  palette: { bg: string; accent: string }
  fontId: string | null
  numberFontId: string | null
  background: string | null
  logo: string | null
  layers: StudioLayer[]
}

export interface StudioMetric { value: string; label: string }
/** Server facts for one flyer type, fresh at `asOf`. Always needs a human look before it is sent. */
export interface FlyerDraft { type: FlyerType; title: string; headline: string; metrics: StudioMetric[]; groupScoped: boolean; provisional: boolean; asOf: string }
export interface StudioOptions { flyer: FlyerType[]; message: MessageType[]; groupScoped: boolean }
export interface StudioMessage { type: MessageType; text: string; headline: string; groupScoped: boolean; provisional: boolean; asOf: string }
export interface MessageOpts { tone: 'auto' | 'warm' | 'formal' | 'energetic'; length: 'short' | 'normal' | 'long'; emoji: boolean }
export interface StudioDocMeta { id: string; name: string; version: number; updatedAt?: string }
export interface StudioBrand { brand: { theme: StudioTheme; palette: { bg: string; accent: string }; logo: string | null; background: string | null; fontId: string | null; numberFontId: string | null; schema: 1 } | null; version: number; canEdit: boolean }

export const TYPE_LABEL: Record<MessageType, string> = {
  teaser: 'לפני הפתיחה',
  launch: 'יוצאים לדרך',
  encourage: 'עידוד באמצע',
  'daily-summary': 'סיכום יומי',
  achievement: 'הישג',
  countdown: 'ספירה לאחור',
  goal: 'התקדמות ליעד',
  participants: 'כמה משתתפים',
  thanks: 'תודה',
  'final-results': 'תוצאות',
}
export const TYPE_HINT: Record<FlyerType, string> = {
  teaser: 'הודעה מקדימה, לפני שהקמפיין מתחיל',
  launch: 'הקמפיין התחיל, מזמינים להצטרף',
  encourage: 'דחיפה קטנה באמצע הדרך',
  'daily-summary': 'מה הושג היום',
  achievement: 'כל מה שהושג עד עכשיו',
  countdown: 'כמה זמן נשאר עד הסוף',
  goal: 'כמה אחוזים מהיעד',
  thanks: 'תודה בסוף הקמפיין',
}
export const FORMAT_LABEL: Record<StudioFormat, { t: string; d: string }> = {
  square: { t: 'ריבוע', d: '1080×1080' },
  portrait: { t: 'פוסט', d: '1080×1350' },
  story: { t: 'סטטוס', d: '1080×1920' },
}
export const LAYER_LABEL: Record<LayerId, string> = { title: 'שם הקמפיין', headline: 'כותרת', value: 'המספר הגדול', unit: 'מה סופרים', second: 'נתון שני', third: 'נתון שלישי', footer: 'שורה תחתונה', badge: 'תגית', logo: 'לוגו' }
export const EDITABLE: ('title' | 'headline' | 'footer' | 'badge')[] = ['title', 'headline', 'footer', 'badge']
export const TEXT_MAX = { title: 100, headline: 160, footer: 100, badge: 40 } as const

/* ---------- pro documents (S47 schema 2): free layers on top of a schema-1 base ---------- */
export type ColorRef = string // '#rrggbb' or a palette token: '@bg' | '@accent' | '@fg' | '@onAccent' | '@highlight'
export interface ProGradient { from: ColorRef; to: ColorRef; angle: number; fromOpacity: number; toOpacity: number }
export interface ProShadow { color: ColorRef; blur: number; x: number; y: number }
interface ProCommon { id: string; x: number; y: number; w: number; h: number; rotation: number; opacity: number; visible: boolean; locked: boolean }
export type TextBinding = 'title' | 'headline' | 'footer' | 'badge' | 'value' | 'unit' | 'second' | 'third'
export interface ProText extends ProCommon { kind: 'text'; binding: TextBinding | null; text: string; color: ColorRef; size: number; weight: 400 | 700 | 900; align: 'left' | 'center' | 'right'; direction: 'rtl' | 'ltr' | 'auto'; /** the flyer's text font, its number font, the site's default, or the id of a font for this line alone (R120) */ font: string; spacing: number; lineHeight: number; shadow: ProShadow | null; gradient: ProGradient | null; scrim?: boolean }
export interface ProImage extends ProCommon { kind: 'image'; source: string; fit: 'cover' | 'contain'; cropX: number; cropY: number; zoom: number; radius: number }
export interface ProShape extends ProCommon { kind: 'shape'; shape: 'rect' | 'ellipse' | 'line'; fill: ColorRef; stroke: ColorRef; strokeWidth: number; radius: number; gradient: ProGradient | null }
export type ProLayer = ProText | ProImage | ProShape
export interface ProDoc { schema: 2; base: FlyerDoc; scene: ProLayer[]; assets: { id: string; data: string }[] }
export type StudioDoc = FlyerDoc | ProDoc
/** A licensed font from the approved registry (hosted with the app under /studio-fonts/, checked by SHA-256). */
export interface StudioFont { id: string; family: string; name: string; path: string; sha256: string; license: string }

/* ---------- templates made in the editor (R119) ---------- */
export type TemplateMoment = 'daily' | 'open' | 'end' | 'holiday' | 'happy' | 'elegant'
export const TEMPLATE_MOMENTS: readonly TemplateMoment[] = ['daily', 'open', 'end', 'holiday', 'happy', 'elegant']
export const TEMPLATE_NAME_MAX = 60
/** The server keeps up to 900 KB of a template; what we send stays a little under it. */
export const TEMPLATE_MAX = 860_000
/** A finished flyer kept for every campaign. `active` false: only those who may edit templates see it. */
export interface TemplateMeta { id: string; name: string; moment: TemplateMoment; active: boolean; version: number }
export interface TemplateList { canEdit: boolean; items: TemplateMeta[] }

/* ---------- server version history (R28/R53, studio-editor history-list / history-get) ---------- */
/** The server keeps at most this many earlier versions of one design (same author, same group scope). */
export const HISTORY_KEEP = 5
/** One earlier saved version of a design. `savedAt` is when that version was saved. */
export interface StudioRevision { version: number; name: string; savedAt: string }
/** Earlier versions of one design, newest first (at most HISTORY_KEEP). `currentVersion` is the design's version now. */
export interface StudioRevisions { id: string; currentVersion: number; revisions: StudioRevision[] }
export interface StudioRevisionDoc extends StudioRevision { id: string; currentVersion: number; document: StudioDoc }
/**
 * Version history of saved designs. Reading only: a restore is a normal save of the old document on top of the
 * current version (`save({ version: currentVersion })`), so nothing is ever deleted and the server keeps archiving.
 */
export interface StudioHistoryApi {
  history(campaignId: string, id: string): Promise<StudioRevisions>
  historyGet(campaignId: string, id: string, version: number): Promise<StudioRevisionDoc>
}
/** The history methods of a studio api, or null where this api has none (then the UI shows no history). */
export function historyOf(s: object | null | undefined): StudioHistoryApi | null {
  const x = s as Partial<StudioHistoryApi> | null | undefined
  return x && typeof x.history === 'function' && typeof x.historyGet === 'function' ? (x as StudioHistoryApi) : null
}
