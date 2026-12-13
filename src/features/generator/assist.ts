/** In-product assistant: ideas + which platform features fit the draft. AI when the server has it, rules otherwise. Suggests only. */
import type { Blueprint } from './types'

export type FeatureId = 'levels' | 'boxes' | 'daily' | 'doubleHours' | 'prizes' | 'groups' | 'certificate' | 'flyers' | 'reporting' | 'city'
export interface AssistReply { reply: string; ideas: string[]; features: { id: FeatureId; why: string }[]; source: 'ai' | 'rules' }

export const FEATURE_LABEL: Record<FeatureId, string> = {
  levels: 'דרגות', boxes: 'קופסאות הפתעה', daily: 'אתגר יומי', doubleHours: 'שעות כפולות', prizes: 'פרסים', groups: 'תחרות קבוצות',
  certificate: 'תעודה', flyers: 'פליירים', reporting: 'דיווח ואישור', city: 'מבצע עירוני',
}

/** Small, plain summary of the draft: this is all the model ever sees of it. */
export function draftSummary(bp: Blueprint | null): Record<string, unknown> | null {
  if (!bp) return null
  return { name: bp.name, occasion: bp.occasion, audience: bp.audience, competition: bp.competition, days: bp.days, groups: bp.groups.length,
    tasks: bp.tasks.map((t) => t.title).slice(0, 12), levels: bp.levels.length, boxes: !!bp.boxes, daily: bp.daily.length, doubleHours: bp.doubleHours.length, prizes: bp.prizes.length }
}

const IDEAS: Record<string, string[]> = {
  hanukkah: ['נר ליום: מעשה טוב אחד בכל ערב', 'חג של חסד משפחתי: משימה שעושים יחד בבית'],
  purim: ['משלוחי מנות לקשישים ולמשפחות', 'מתנות לאביונים כמשימה קבוצתית'],
  pesach: ['מבצע ליל הסדר לכל משפחה', 'חסד לפני החג: עזרה בניקיון ובקניות'],
  default: ['שבוע של מעשים טובים עם אתגר יומי', 'תחרות ידידותית בין קבוצות עם יעד משותף', 'משימה משפחתית שעושים יחד'],
}

export function ruleAssist(bp: Blueprint | null): AssistReply {
  const features: AssistReply['features'] = []
  if (bp) {
    if (!bp.levels.length) features.push({ id: 'levels', why: 'דרגות נותנות תחושת התקדמות' })
    if (!bp.boxes) features.push({ id: 'boxes', why: 'קופסת הפתעה בכל דרגה מוסיפה חגיגה' })
    if (!bp.daily.length) features.push({ id: 'daily', why: 'אתגר יומי מחזיר משתתפים כל יום' })
    if (bp.competition === 'none' && bp.groups.length < 2 && !['memorial', 'sick', 'emergency'].includes(bp.occasion)) features.push({ id: 'groups', why: 'תחרות בין קבוצות מעלה מעורבות' })
    if (!bp.prizes.length) features.push({ id: 'prizes', why: 'פרס קטן מחזק מוטיבציה' })
  } else {
    features.push({ id: 'levels', why: 'דרגות נותנות תחושת התקדמות' }, { id: 'boxes', why: 'קופסאות הפתעה מוסיפות חגיגה' }, { id: 'daily', why: 'אתגר יומי מחזיר משתתפים' })
  }
  const ideas = (bp ? IDEAS[bp.occasion] : null) ?? IDEAS.default
  return { reply: 'הצעות מובנות. הבינה המלאכותית עוד לא הופעלה, ולכן אלה המלצות כלליות לפי הטיוטה.', ideas, features: features.slice(0, 4), source: 'rules' }
}
