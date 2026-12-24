/**
 * Texts the generator writes from the structured draft: rules (תקנון), WhatsApp pack (opening, per day, closing),
 * flyer briefs, participation certificate. Plain text only (no links, no markup): the campaign link is the
 * placeholder LINK and is filled in only when the manager copies a message after the campaign exists.
 * Participants are addressed in the plural, so no text assumes anyone's gender.
 */
import type { FlyerType } from '../../domain/studio'
import type { Blueprint, Certificate, FlyerBrief, MessagePack } from './types'
import { OCCASIONS } from './catalog'

export const LINK = '[קישור לקמפיין]'
/** "א, ב וג" */
export const listHe = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} ו${xs[xs.length - 1]}`)
const daysWord = (n: number) => (n === 1 ? 'יום אחד' : n === 2 ? 'יומיים' : n === 7 ? 'שבוע' : n === 8 ? 'שמונה ימים' : n === 14 ? 'שבועיים' : n === 30 ? 'חודש' : `${n} ימים`)
export const daysLabel = daysWord
/** A new campaign runs up to 3 days for free; a longer one continues only with a package. */
export const FREE_DAYS = 3
/** Participants read the length as a promise, so a plan longer than the free part names no number of days: the page's own clock says when it ends. */
export const fixedLength = (days: number) => days <= FREE_DAYS
const plural = (word: string) => ({ 'שבט': 'השבטים', 'כיתה': 'הכיתות', 'קבוצה': 'הקבוצות', 'צוות': 'הצוותים', 'פלוגה': 'הפלוגות', 'משפחה': 'המשפחות', 'חברותא': 'החברותות', 'שכבה': 'השכבות' } as Record<string, string>)[word] ?? 'הקבוצות'
export const groupsPlural = plural
const quiet = (bp: Blueprint) => bp.occasion === 'memorial' || bp.occasion === 'sick' || bp.occasion === 'emergency'
const fem = (word: string) => ['כיתה', 'קבוצה', 'פלוגה', 'משפחה', 'חברותא', 'שכבה'].includes(word)

export function buildRules(bp: Blueprint): string {
  const lines: string[] = []
  const grp = bp.competition === 'group' || bp.competition === 'both'
  const add = (x: string) => lines.push(`${lines.length + 1}. ${x}`)
  add(`מטרת הקמפיין: ${(bp.description || bp.name).replace(/[.\s]+$/, '')}.`)
  add(`משך: ${fixedLength(bp.days) ? daysWord(bp.days) : 'עד מועד הסיום שמופיע בדף הקמפיין'}${bp.startDate ? `, החל מ-${bp.startDate.split('-').reverse().join('.')}` : ''}.`)
  add('דיווח: כל משתתף מדווח בעצמו, רק על מה שעשה באמת. דיווח לא נכון נמחק.')
  const manual = bp.tasks.some((t) => t.approval === 'manual'), auto = bp.tasks.some((t) => t.approval === 'auto')
  add(`אישור: ${manual && auto ? 'חלק מהמשימות נספרות מיד, וחלק נספרות רק אחרי אישור של צוות הקמפיין' : manual ? 'כל דיווח נספר רק אחרי אישור של צוות הקמפיין' : 'דיווחים נספרים מיד. צוות הקמפיין רשאי לבטל דיווח שגוי'}.`)
  const limits = bp.tasks.filter((t) => t.repeat === 'daily' && (t.dailyLimit ?? 1) > 1).map((t) => `${t.title} עד ${t.dailyLimit} פעמים ביום`).slice(0, 3)
  add(`ניקוד: לכל משימה ניקוד קבוע שמופיע בדף הקמפיין. משימה יומית נספרת פעם אחת ביום${limits.length ? `, חוץ מ: ${limits.join('; ')}` : ''}.`)
  if (grp) add(`תחרות: הנקודות של כל משתתף מצטרפות ל${bp.groupWord} שלו. ה${bp.groupWord} עם הכי הרבה נקודות בסוף הקמפיין ${fem(bp.groupWord) ? 'מנצחת' : 'מנצח'}.`)
  else if (bp.competition === 'personal') add('טבלת המובילים מציגה את המשתתפים לפי הנקודות, לפי הגדרות הפרטיות של הקמפיין.')
  else add(`אין תחרות: כולנו יחד ליעד משותף${bp.goal ? ` של ${bp.goal.target.toLocaleString('he-IL')} ${bp.goal.label}` : ''}.`)
  if (bp.doubleHours.length) add('שעת כפל: דיווח שנשלח בתוך שעת הכפל שווה פי שניים אחרי שהוא מאושר. השעות מתפרסמות מראש.')
  if (bp.boxes) add('תיבות הפתעה: נפתחות כשמגיעים לדרגה. התוכן נקבע מראש ושווה לכולם. אין בהן הגרלה ואי אפשר לקנות אותן.')
  if (bp.prizes.length) add(`פרסים: ${bp.prizes.map((p) => p.title).join(', ')}. הפרסים נקבעים מראש, בלי הגרלה.`)
  add('פרטיות: שמות מוצגים רק לפי הגדרת הפרטיות של הקמפיין. לא מפרסמים פרטים אישיים, טלפונים או תמונות של משתתפים.')
  add('כבוד הדדי: מפרגנים, לא מלגלגים על אף אחד, ולא לוחצים על אף אחד להשתתף.')
  if (quiet(bp)) add('הקמפיין מתנהל בצניעות ובכבוד. אפשר להשתתף בכל קצב.')
  return lines.join('\n').slice(0, 1800)
}

export function buildMessages(bp: Blueprint): MessagePack {
  const om = OCCASIONS[bp.occasion]
  const grp = bp.competition === 'group' || bp.competition === 'both'
  const e = (s: string) => (quiet(bp) ? '' : s)
  const opening = quiet(bp)
    ? `${bp.name}\n${bp.description}\nמצטרפים בקישור: ${LINK}\nכל פרק, כל לימוד וכל מעשה טוב נספרים. תודה לכל מי שמצטרף.`
    : `${om.emoji} ${bp.name} יוצא לדרך!\n${bp.description}\n${bp.tasks.length ? `\nאפשר להתחיל מאחת מאלה:\n${bp.tasks.slice(0, 3).map((t) => `✅ ${t.title}: ${t.points} נקודות`).join('\n')}\n` : ''}${grp ? `\nכל נקודה נזקפת ל${bp.groupWord} שלכם.` : ''}\nנכנסים, כותבים שם ומתחילים: ${LINK}`
  const daily = Array.from({ length: Math.min(bp.days, 31) }, (_, k) => {
    const d = bp.daily.find((x) => x.day === k + 1)
    const parts = [quiet(bp) ? `יום ${k + 1}` : `${e('☀️ ')}יום ${k + 1}${fixedLength(bp.days) ? ` מתוך ${bp.days}` : ''}`]
    if (d?.challenge) parts.push(`האתגר של היום: ${d.challenge}`)
    if (d?.surprise) parts.push(`${e('🎁 ')}${d.surprise}`)
    if (d?.flash) parts.push(`${e('⚡ ')}${d.flash}`)
    if (d?.doubleHour) parts.push(`${e('⏱️ ')}${d.doubleHour}`)
    if (k === 0) parts.push('מי שעוד לא הצטרף, זה הזמן. מספיקה משימה אחת.')
    else if (k === bp.days - 1) parts.push('היום האחרון! כל דיווח עוד נספר.')
    else if (grp && !quiet(bp)) parts.push(`מי יוביל היום? כל דיווח מקדם את ה${bp.groupWord}.`)
    parts.push(`לדיווח: ${LINK}`)
    return { day: k + 1, text: parts.join('\n') }
  })
  const reminder = quiet(bp) ? `תזכורת עדינה: ${bp.name}. אפשר להוסיף עוד פרק או מעשה טוב היום. ${LINK}` : `👋 עשיתם היום משהו טוב ועוד לא דיווחתם? לוקח חצי דקה.\n${bp.name}: ${LINK}`
  const closing = quiet(bp)
    ? `${bp.name} הסתיים. תודה לכל מי שלקח חלק. יחד הוספנו לימוד, תפילה ומעשים טובים.${bp.goal ? ` היעד היה ${bp.goal.target.toLocaleString('he-IL')} ${bp.goal.label}.` : ''}`
    : `${om.emoji} ${bp.name} הסתיים! תודה לכל אחד מכם, זה קרה בזכותכם.${grp ? ` את התוצאות ואת ה${bp.groupWord} ${fem(bp.groupWord) ? 'המנצחת' : 'המנצח'} נכריז בקרוב.` : ''}${bp.prizes.length ? ' את הפרסים נחלק בקרוב.' : ''}`
  return { opening: opening.slice(0, 700), reminder: reminder.slice(0, 300), closing: closing.slice(0, 500), daily: daily.map((d) => ({ day: d.day, text: d.text.slice(0, 500) })) }
}

export function buildFlyers(bp: Blueprint, festive = false): FlyerBrief[] {
  const om = OCCASIONS[bp.occasion]
  const mood = festive ? 'festive' : om.tone
  const mid = Math.max(1, Math.ceil(bp.days / 2))
  const pal = festive ? { ...bp.palette, accent: bp.palette.accent } : bp.palette
  const spark = festive && !quiet(bp) ? '✨ ' : ''
  const out: FlyerBrief[] = [
    { kind: 'opening', type: 'launch' as FlyerType, day: 1, headline: `${spark}${bp.name}`, sub: `${fixedLength(bp.days) ? `${daysWord(bp.days)} של עשייה` : 'עושים טוב יחד'}${bp.competition === 'group' || bp.competition === 'both' ? ` · ${bp.groups.length} ${plural(bp.groupWord).slice(1)}` : ''}`, badge: quiet(bp) ? 'מצטרפים' : 'יוצאים לדרך!', palette: pal, mood },
  ]
  if (bp.days >= 3) out.push({ kind: 'mid', type: 'encourage' as FlyerType, day: mid, headline: quiet(bp) ? 'ממשיכים יחד' : `${spark}חצי הדרך!`, sub: bp.goal ? `כבר בדרך ל-${bp.goal.target.toLocaleString('he-IL')} ${bp.goal.label}` : 'כל דיווח מקרב', badge: quiet(bp) ? 'תודה' : 'ממשיכים בכל הכוח', palette: pal, mood })
  out.push({ kind: 'closing', type: 'thanks' as FlyerType, day: bp.days, headline: quiet(bp) ? 'תודה לכל המשתתפים' : `${spark}תודה! עשינו את זה`, sub: bp.name, badge: quiet(bp) ? 'יחד' : 'כל הכבוד', palette: pal, mood })
  return out
}

export function buildCertificate(bp: Blueprint): Certificate {
  const quietTone = quiet(bp)
  return {
    title: 'תעודת השתתפות',
    body: quietTone
      ? `תודה ל{name} על השתתפות ב"${bp.name}".\nכל לימוד, תפילה ומעשה טוב שלך הוסיפו אור.`
      : `ל{name}{group}\nעל השתתפות פעילה ב"${bp.name}"${bp.occasion !== 'none' ? ` (${OCCASIONS[bp.occasion].label})` : ''}.\nהוספת טוב, לימוד ושמחה. כל הכבוד!`,
    groupTitle: `תעודת הוקרה ל${bp.groupWord}`,
    groupBody: `ל{group}\nעל עבודת צוות, התמדה ורוח טובה ב"${bp.name}".\n{points}`,
    signature: 'צוות הקמפיין',
  }
}

/** Fill a certificate for one participant or group. Points appear only when the manager asks for them. */
export function fillCertificate(c: Certificate, v: { name?: string; group?: string; points?: number; showPoints?: boolean }, forGroup = false): string {
  const pts = v.showPoints && typeof v.points === 'number' ? `${v.points.toLocaleString('he-IL')} נקודות` : ''
  const tpl = forGroup ? c.groupBody : c.body
  const body = (pts && !tpl.includes('{points}') ? `${tpl}\n{points}` : tpl)
    .replaceAll('{name}', v.name ?? '')
    .replaceAll('{group}', forGroup ? (v.group ?? '') : v.group ? ` (${v.group})` : '')
    .replaceAll('{points}', pts)
  return `${forGroup ? c.groupTitle : c.title}\n\n${body.trim()}\n\n${c.signature}`
}

/** Put the real link into a message (only once the campaign exists). */
export const withLink = (text: string, url: string | null) => (url ? text.replaceAll(LINK, url) : text)
