/** Plain Hebrew for the automations center (no technical words). */
import { count } from '../../lib/count'
import type { ActionKind, Rule, TriggerKind } from '../../api/ops'

export const TRIGGER: Record<TriggerKind, { t: string; d: string }> = {
  campaign_start: { t: 'כשהקמפיין מתחיל', d: 'ברגע ההפעלה, או כמה זמן אחריו' },
  campaign_end: { t: 'לקראת סוף הקמפיין', d: 'ברגע הסיום, או כמה זמן לפניו' },
  specific_time: { t: 'בתאריך ושעה', d: 'פעם אחת, במועד שתבחרו' },
  specific_day: { t: 'בימים קבועים בשבוע', d: 'למשל כל יום חמישי ב-20:00' },
  goal_reached: { t: 'כשמגיעים ליעד', d: '25%, חצי, 75% או כל היעד' },
  level_reached: { t: 'כשמשתתף עולה דרגה', d: 'לכל משתתף, פעם אחת' },
  new_record: { t: 'שיא יומי חדש', d: 'יותר דיווחים מכל יום קודם' },
  participant_joined: { t: 'כשמשתתף מצטרף', d: 'לכל משתתף חדש, פעם אחת' },
  activity_drop: { t: 'כשהפעילות יורדת', d: 'נבדק כל ערב ב-20:00' },
  task_completed: { t: 'כשמשתתף משלים משימה', d: 'בפעם הראשונה שדיווח שלו אושר' },
  ranking_change: { t: 'כשקבוצה אחרת עוברת למקום הראשון', d: 'בכל החלפה בראש הטבלה' },
  special_event: { t: 'אירוע מיוחד (בלחיצה)', d: 'אתם לוחצים "עכשיו" כשזה קורה' },
}
export const ACTION: Record<ActionKind, { t: string; d: string }> = {
  show_banner: { t: 'להציג באנר בדף הקמפיין', d: 'הודעה קצרה בראש הדף, לכמה שעות' },
  publish_message: { t: 'לפרסם הודעה בדף הקמפיין', d: 'נשארת עד סוף הקמפיין' },
  open_task: { t: 'לפתוח משימה', d: 'משימה כבויה או מתוזמנת נפתחת עכשיו' },
  open_challenge: { t: 'להפעיל אתגר יומי', d: 'משימה מיוחדת שווה כפול כל יום' },
  double_hour: { t: 'לפתוח שעת כפל', d: 'שעה שבה כל דיווח שווה כפול' },
  grant_bonus: { t: 'לתת בונוס נקודות', d: 'למשתתף, דרך מנגנון התיקונים הרגיל' },
  grant_box: { t: 'לתת קופסה', d: 'קופסת הפתעה מוגדרת מראש, פעם אחת לכל אירוע' },
  prepare_whatsapp: { t: 'להכין הודעת WhatsApp', d: 'טיוטה להעתקה. לא נשלחת לבד' },
  prepare_flyer: { t: 'להזכיר לי להכין פלייר', d: 'תזכורת עם המספרים וקישור לסטודיו. את הפלייר עצמו מעצבים שם' },
  prepare_certificates: { t: 'להכין תעודות', d: 'רשימת המצטיינים להדפסה' },
}
export const CODE: Record<string, string> = {
  DRAFT_READY: 'טיוטה מוכנה', BONUS_GRANTED: 'הבונוס ניתן', ALREADY_APPLIED: 'כבר ניתן', DOUBLE_HOUR_STARTED: 'שעת הכפל נפתחה', CHALLENGE_OPENED: 'האתגר הופעל',
  ALREADY_OPEN: 'כבר היה פתוח', TASK_OPENED: 'המשימה נפתחה', MESSAGE_PUBLISHED: 'פורסם בדף', MESSAGE_SAVED_HIDDEN: 'נשמר, אבל "הודעות מנהל" כבויות בדף',
  CAMPAIGN_NOT_ACTIVE: 'דולג: הקמפיין לא פעיל', BOX_MODULE_ABSENT: 'דולג: קופסאות ההפתעה לא זמינות', BOX_GRANTED: 'הקופסה ניתנה', BOX_UNAVAILABLE: 'דולג: הקופסה לא זמינה (כבויה, מלאי או מכסה)', BOX_NOT_SET: 'דולג: לא נבחרה קופסה', CONFLICT: 'דולג: התנגש בכלל קיים (למשל כבר יש שעת כפל)',
  NOT_ALLOWED: 'דולג: אין הרשאה', INVALID: 'דולג: נתונים לא תקינים', REFUSED: 'דולג: הפעולה לא אושרה', LOCKED: 'דולג: נעול', TASK_MISSING: 'דולג: המשימה לא קיימת',
  TEXT_INVALID: 'דולג: הטקסט לא תקין', OWNER_UNAVAILABLE: 'דולג: חשבון הבעלים לא זמין', NO_RUN: 'דולג: הקמפיין לא הופעל', ACTION_FAILED: 'נכשל, ננסה שוב', WATCH_FAILED: 'בדיקה נכשלה',
  PROCESS_ERROR: 'נכשל', UNKNOWN_ACTION: 'דולג',
}
export const codeText = (c: string | null | undefined) => (c ? CODE[c] ?? c : '')
const DAYS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת']

/** One sentence: "כל יום חמישי ב-20:00 → להכין הודעת WhatsApp". */
export function describe(r: Pick<Rule, 'trigger' | 'triggerParams' | 'action' | 'actionParams'>, tasks: { id: string; title: string }[] = [], levels: { name: string }[] = []): string {
  const tp = r.triggerParams, ap = r.actionParams
  let when = TRIGGER[r.trigger]?.t ?? r.trigger
  if (r.trigger === 'campaign_start' && Number(tp.after_minutes)) when = `${mins(Number(tp.after_minutes))} אחרי שהקמפיין מתחיל`
  if (r.trigger === 'campaign_end' && Number(tp.before_minutes)) when = `${mins(Number(tp.before_minutes))} לפני סוף הקמפיין`
  if (r.trigger === 'specific_time' && tp.at) when = new Date(String(tp.at)).toLocaleString('he-IL', { timeZone: 'Asia/Jerusalem', weekday: 'long', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' })
  if (r.trigger === 'specific_day') { const d = (tp.weekdays as number[]) ?? []; when = `${d.length === 7 ? 'כל יום' : `בימי ${d.map((x) => DAYS[x]).join(', ')}`} ב-${tp.time}` }
  if (r.trigger === 'goal_reached') when = Number(tp.percent ?? 100) === 100 ? 'כשמגיעים ליעד' : `כשמגיעים ל-${tp.percent}% מהיעד`
  if (r.trigger === 'level_reached') when = `כשמשתתף מגיע לדרגה "${levels[Number(tp.level)]?.name ?? tp.level}"`
  if (r.trigger === 'task_completed' && tp.mission_id) when = `כשמשתתף משלים את "${tasks.find((t) => t.id === tp.mission_id)?.title ?? 'המשימה'}"`
  if (r.trigger === 'activity_drop') when = `כשהפעילות יורדת ב-${tp.percent ?? 50}%`
  let what = ACTION[r.action]?.t ?? r.action
  if (r.action === 'grant_bonus') what = ap.points === 1 ? 'לתת נקודת בונוס אחת' : ap.points ? `לתת ${ap.points} נקודות בונוס` : 'לתת בונוס נקודות'
  if (r.action === 'show_banner') what = `באנר ל${ap.hours === 1 ? 'שעה אחת' : `-${ap.hours ?? 24} שעות`}${ap.text ? `: "${ap.text}"` : ''}`
  if (r.action === 'publish_message') what = ap.text ? `הודעה בדף: "${ap.text}"` : 'הודעה בדף'
  if (r.action === 'open_task') what = `לפתוח את "${tasks.find((t) => t.id === ap.mission_id)?.title ?? 'המשימה'}"`
  if (r.action === 'prepare_certificates') what = `להכין תעודות ל-${ap.top ?? 10} המובילים`
  return `${when} ← ${what}`
}
function mins(m: number) { return m % 1440 === 0 ? count(m / 1440, 'יום אחד', 'ימים') : m % 60 === 0 ? count(m / 60, 'שעה אחת', 'שעות') : count(m, 'דקה אחת', 'דקות') }
