/**
 * Generator server API (R57): campaign plan, owner templates, advanced duplication, AI draft adapter (off).
 * Implemented by the demo store (src/api/demoGenerator.ts, local and labelled) and the live adapter (src/api/live/generator.ts).
 * Capability-gated: every control asks capabilities() first; a server without R57 reports everything false.
 */
import { api } from './index'

export type ComponentId = 'tasks' | 'groups' | 'points' | 'rules' | 'levels' | 'goals' | 'automations' | 'boxes' | 'gamification' | 'prizes' | 'shop' | 'design' | 'flyers' | 'messages' | 'mission_rules'
export const COMPONENTS: { id: ComponentId; label: string; hint: string }[] = [
  { id: 'tasks', label: 'משימות', hint: 'כל המשימות הפעילות, עם החזרתיות והאישור' },
  { id: 'points', label: 'ניקוד', hint: 'הניקוד של כל משימה (בלי: 10 נקודות לכל משימה)' },
  { id: 'groups', label: 'קבוצות', hint: 'שמות וצבעים. בלי משתתפים' },
  { id: 'rules', label: 'תקנון', hint: 'נוסח התקנון' },
  { id: 'levels', label: 'דרגות', hint: 'שמות וספים' },
  { id: 'goals', label: 'יעדים', hint: 'היעד המשותף והיעד האישי' },
  { id: 'gamification', label: 'הגדרות משחק', hint: 'מודולים, אתגר יומי, שעות כפל מתוכננות' },
  { id: 'prizes', label: 'פרסים', hint: 'רשימת הפרסים' },
  { id: 'shop', label: 'חנות פרסים', hint: 'הפריטים, בלי הזמנות ובלי תמונות' },
  { id: 'design', label: 'עיצוב ומיתוג', hint: 'ערכת עיצוב, תיאור וערכת מיתוג. תמונות לא מועתקות' },
  { id: 'flyers', label: 'פליירים', hint: 'תקצירי הפליירים (פליירים שמורים בסטודיו לא מועתקים)' },
  { id: 'messages', label: 'הודעות ותעודות', hint: 'חבילת ההודעות ונוסח התעודה' },
  { id: 'boxes', label: 'תיבות הפתעה', hint: 'התיבות עצמן (בלי תיבות שחולקו או נפתחו ובלי קודים) והתוכנית שלהן. משימות בונוס נשארות מוסתרות' },
  { id: 'automations', label: 'אוטומציות', hint: 'הכללים בלבד, מושהים עד שתפעילו אותם. בלי היסטוריית הרצות' },
  { id: 'mission_rules', label: 'כללי משימות', hint: 'משימות בשלבים, יעד קבוצתי או משותף ומשימות שדורשות משימה קודמת' },
]
export const NEVER_COPIED_LABEL: Record<string, string> = {
  participants: 'משתתפים', reports: 'דיווחים', scores: 'ניקוד שנצבר', entitlements: 'חבילה ותשלומים', runs: 'הפעלות', staff: 'צוות והרשאות', invites: 'הזמנות לצוות', media: 'תמונות', studio_flyers: 'פליירים שמורים בסטודיו',
}

export interface GeneratorCaps { plan: boolean; templates: boolean; duplicate: boolean; ai: boolean; templateLimit: number }
/** Server-stored generator sections (R57 gm_r57_campaign_plans). Plain text, no links. */
export interface CampaignPlan {
  schema: 1
  source?: 'rules' | 'template' | 'ai' | 'clone'
  occasion?: string
  audience?: string
  palette?: { bg: string; accent: string; ink: string }
  boxes?: unknown
  messages?: { opening: string; reminder: string; closing: string; daily: { day: number; text: string }[] }
  flyers?: unknown[]
  certificate?: { title: string; body: string; groupTitle: string; groupBody: string; signature: string }
  daily?: unknown[]
  double_hours?: { starts_at: string; ends_at: string }[]
  notes?: string[]
}
export interface TemplateMeta { id: string; name: string; description: string; version: number; updatedAt: string; tasks: number; sourceKind: 'generator' | 'campaign' }
export interface DuplicatePreview { campaignId: string; name: string; sourceStart: string | null; components: Partial<Record<ComponentId, { available: boolean; count?: number; note?: string }>>; neverCopied: string[] }
export interface DuplicateOptions { name?: string; start?: 'now' | string; components: Partial<Record<ComponentId, boolean>> }
export interface DuplicateResult { campaignId: string; replayed: boolean; copied: Record<string, unknown>; skipped: { component: string; item?: string; reason: string }[] }

export interface GeneratorApi {
  mode: 'demo' | 'live'
  capabilities(): Promise<GeneratorCaps>
  readPlan(campaignId: string): Promise<{ version: number; plan: CampaignPlan | null }>
  savePlan(campaignId: string, plan: CampaignPlan, version: number): Promise<{ version: number; doubleHours: 'none' | 'applied' | 'frozen' | 'unchanged' }>
  listTemplates(): Promise<TemplateMeta[]>
  getTemplate(id: string): Promise<TemplateMeta & { blueprint: unknown }>
  saveTemplate(v: { id: string; version: number; name: string; description: string; blueprint: unknown }): Promise<{ id: string; version: number }>
  deleteTemplate(id: string, version: number): Promise<void>
  templateFromCampaign(campaignId: string, name: string, id?: string): Promise<{ id: string; version: number }>
  duplicatePreview(campaignId: string): Promise<DuplicatePreview>
  /** requestId makes an explicit retry after an uncertain answer create nothing twice */
  duplicate(campaignId: string, options: DuplicateOptions, requestId: string): Promise<DuplicateResult>
  /** AI draft adapter (server flag, OFF). Never called unless capabilities().ai is true. */
  aiDraft(prompt: string): Promise<unknown>
  /** In-product assistant (same flag, key and daily quota as aiDraft). Suggests only. */
  aiAssist(message: string, draft: Record<string, unknown> | null): Promise<{ reply: string; ideas: string[]; features: { id: string; why: string }[] }>
}

export const NO_CAPS: GeneratorCaps = { plan: false, templates: false, duplicate: false, ai: false, templateLimit: 0 }

/** The generator API of this deployment, or null when the adapter has none. */
export function generatorApi(): GeneratorApi | null {
  return (api as typeof api & { generator?: GeneratorApi }).generator ?? null
}

const REASON: Record<string, string> = {
  flash_window_out_of_range: 'חלון משימת הבזק לא נכנס לתאריכים החדשים', source_has_no_active_tasks: 'אין משימות פעילות במקור; נוספה משימת ברירת מחדל',
  double_hour_in_the_past: 'שעת כפל שיוצאת בעבר לא הועתקה', image_not_copied: 'התמונה לא הועתקה', brand_kit_invalid: 'ערכת המיתוג לא תקפה יותר',
  pictures_not_copied: 'תמונות שער ולוגו לא מועתקות', saved_studio_flyers_not_copied: 'פליירים שמורים בסטודיו לא מועתקים', none_in_source: 'אין כאלה במקור',
  hidden_bonus_task_needs_boxes: 'משימת בונוס מוסתרת עוברת רק יחד עם תיבות ההפתעה', task_not_copied: 'קשורה למשימה שלא הועתקה',
  codes_not_copied: 'הקודים לא מועתקים; הוסיפו קודים חדשים לתיבה', invalid_in_copy: 'לא תקפה בקמפיין החדש', linked_item_not_copied: 'קשורה למשימה או לתיבה שלא הועתקו',
  module_absent: 'לא זמין בשרת הזה',
}
export const reasonText = (r: string) => REASON[r] ?? r
