/**
 * The generator's schema: every limit here is the REAL one of the wizard create path (gm_create_campaign_s39 +
 * gm_save_mission_s39), R46 levels, S29 story (rules/prizes), R54 quiz/flash and R33 double hours, plus plan limits.
 * validate() never fixes silently; normalize() repairs a loaded/foreign draft (template, AI) into a valid one.
 */
import type { Color, Competition, OrgKind, TaskKind, TemplateId } from '../../domain/app'
import { normalizeLevels, TEMPLATES } from '../../domain/app'
import { planById } from '../../config/plans'
import type { Blueprint, BlueprintTask } from './types'
import { MAX_TASKS, finish } from './build'
import { clip } from './hebrew'
import { OCCASIONS } from './catalog'

export const LIMITS = {
  name: [3, 40] as const, // wizard input (server allows 100)
  description: 600, tasks: [1, MAX_TASKS] as const, taskTitle: 120, taskDescription: 400, points: [0, 1000] as const, dailyLimit: [1, 50] as const,
  groups: [2, 40] as const, groupName: 80, goalLabel: 60, goalTarget: [1, 100_000_000] as const, days: [1, 30] as const,
  levels: [2, 8] as const, levelName: 16, rules: 1800, prizes: 8, prizeTitle: 90, prizeDesc: 260, quizOptions: [2, 6] as const, quizOption: 80,
  flashHours: 7 * 24, doubleHours: 5, freeDays: 3,
}
const KINDS: TaskKind[] = ['tehillim', 'torah', 'good-deed', 'volunteer', 'quiz', 'group', 'event', 'custom']
const COLORS: Color[] = ['spark', 'sky', 'coral', 'sun']
const COMPETITIONS: Competition[] = ['none', 'group', 'personal', 'both']
const ORGS: OrgKind[] = ['youth', 'school', 'nonprofit', 'community', 'family', 'other']
const BAD_TEXT = /[<>]|https?:|www\.|javascript:|[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i

export interface Issue { path: string; message: string }
export interface Validation { ok: boolean; errors: Issue[]; warnings: Issue[] }

function textIssues(path: string, v: string, errors: Issue[]) {
  if (BAD_TEXT.test(v)) errors.push({ path, message: 'טקסט רגיל בלבד: בלי קישורים, כתובות מייל או סימני < >.' })
}

export function validate(bp: Blueprint): Validation {
  const errors: Issue[] = [], warnings: Issue[] = []
  const len = (s: string) => [...(s ?? '')].length
  if (bp.schema !== 1) errors.push({ path: 'schema', message: 'גרסת טיוטה לא מוכרת.' })
  if (len(bp.name.trim()) < LIMITS.name[0] || len(bp.name) > LIMITS.name[1]) errors.push({ path: 'name', message: `שם הקמפיין: ${LIMITS.name[0]} עד ${LIMITS.name[1]} תווים.` })
  textIssues('name', bp.name, errors)
  if (len(bp.description) > LIMITS.description) errors.push({ path: 'description', message: `התיאור עד ${LIMITS.description} תווים.` })
  textIssues('description', bp.description, errors)
  if (!ORGS.includes(bp.orgKind)) errors.push({ path: 'orgKind', message: 'סוג ארגון לא מוכר.' })
  if (!TEMPLATES.includes(bp.theme as TemplateId)) errors.push({ path: 'theme', message: 'עיצוב לא מוכר.' })
  if (!COMPETITIONS.includes(bp.competition)) errors.push({ path: 'competition', message: 'סוג תחרות לא מוכר.' })
  if (!Number.isInteger(bp.days) || bp.days < LIMITS.days[0] || bp.days > LIMITS.days[1]) errors.push({ path: 'days', message: 'משך: יום אחד עד 30 ימים.' })
  if (bp.days > LIMITS.freeDays) warnings.push({ path: 'days', message: `חבילת חינם רצה עד ${LIMITS.freeDays} ימים (${planById('free').participants} משתתפים). להפעלה ארוכה יותר צריך חבילה בתשלום.` })
  if (bp.startDate && !/^\d{4}-\d{2}-\d{2}$/.test(bp.startDate)) errors.push({ path: 'startDate', message: 'תאריך התחלה לא תקין.' })
  // tasks
  if (bp.tasks.length < LIMITS.tasks[0] || bp.tasks.length > LIMITS.tasks[1]) errors.push({ path: 'tasks', message: `צריך בין ${LIMITS.tasks[0]} ל-${LIMITS.tasks[1]} משימות בפתיחה (עוד משימות מוסיפים בדשבורד).` })
  const titles = new Set<string>()
  bp.tasks.forEach((t, k) => {
    const p = `tasks.${k}`
    if (!KINDS.includes(t.kind)) errors.push({ path: p, message: 'סוג משימה לא מוכר.' })
    if (!t.title.trim() || len(t.title) > LIMITS.taskTitle) errors.push({ path: `${p}.title`, message: `שם משימה: 1 עד ${LIMITS.taskTitle} תווים.` })
    textIssues(`${p}.title`, t.title, errors)
    if (t.description && len(t.description) > LIMITS.taskDescription) errors.push({ path: `${p}.description`, message: `תיאור משימה עד ${LIMITS.taskDescription} תווים.` })
    if (t.description) textIssues(`${p}.description`, t.description, errors)
    if (!Number.isInteger(t.points) || t.points < LIMITS.points[0] || t.points > LIMITS.points[1]) errors.push({ path: `${p}.points`, message: `ניקוד: ${LIMITS.points[0]} עד ${LIMITS.points[1]}.` })
    if (!['once', 'daily', 'unlimited'].includes(t.repeat)) errors.push({ path: `${p}.repeat`, message: 'תדירות לא מוכרת.' })
    if (t.repeat === 'daily' && (!Number.isInteger(t.dailyLimit ?? 1) || (t.dailyLimit ?? 1) < 1 || (t.dailyLimit ?? 1) > 50)) errors.push({ path: `${p}.dailyLimit`, message: 'מגבלה יומית: 1 עד 50.' })
    if (!['auto', 'manual'].includes(t.approval)) errors.push({ path: `${p}.approval`, message: 'אופן אישור לא מוכר.' })
    if (titles.has(t.title.trim())) warnings.push({ path: `${p}.title`, message: 'יש שתי משימות באותו שם.' })
    titles.add(t.title.trim())
    if (t.quiz) {
      const o = t.quiz.options.map((x) => x.trim())
      if (o.length < 2 || o.length > 6 || o.some((x) => !x || len(x) > 80 || /[<>]/.test(x)) || new Set(o).size !== o.length || !o.includes(t.quiz.correct.trim()))
        errors.push({ path: `${p}.quiz`, message: 'חידון: 2 עד 6 תשובות שונות, ואחת מהן מסומנת כנכונה.' })
      if (t.approval !== 'manual') warnings.push({ path: `${p}.quiz`, message: 'בחידון תשובה נכונה מאושרת מיד, ולכן אין צורך לבחור אופן אישור.' })
    }
    if (t.flash && (t.flash.hours < 1 || t.flash.hours > LIMITS.flashHours || t.flash.startHour < 0 || t.flash.startHour > 23)) errors.push({ path: `${p}.flash`, message: 'משימת בזק: שעת התחלה 0–23, עד 7 ימים.' })
    if (t.dayOffset !== undefined && (t.dayOffset < 0 || t.dayOffset >= bp.days)) warnings.push({ path: `${p}.dayOffset`, message: 'המשימה מתוזמנת אחרי סוף הקמפיין.' })
    if (t.points > 500) warnings.push({ path: `${p}.points`, message: 'ניקוד גבוה מאוד למשימה אחת עלול לטשטש את שאר המשימות.' })
  })
  // groups / competition
  const grp = bp.competition === 'group' || bp.competition === 'both'
  if (grp && (bp.groups.length < LIMITS.groups[0] || bp.groups.length > LIMITS.groups[1])) errors.push({ path: 'groups', message: `תחרות קבוצתית צריכה ${LIMITS.groups[0]} עד ${LIMITS.groups[1]} קבוצות.` })
  const gnames = new Set<string>()
  bp.groups.forEach((g, k) => {
    if (!g.name.trim() || len(g.name) > LIMITS.groupName) errors.push({ path: `groups.${k}`, message: `שם קבוצה: 1 עד ${LIMITS.groupName} תווים.` })
    if (!COLORS.includes(g.color)) errors.push({ path: `groups.${k}.color`, message: 'צבע לא מוכר.' })
    if (gnames.has(g.name.trim())) errors.push({ path: `groups.${k}`, message: 'שני שמות קבוצה זהים.' })
    gnames.add(g.name.trim())
    textIssues(`groups.${k}`, g.name, errors)
  })
  if (bp.goal) {
    if (!bp.goal.label.trim() || len(bp.goal.label) > LIMITS.goalLabel) errors.push({ path: 'goal.label', message: `שם היעד: 1 עד ${LIMITS.goalLabel} תווים.` })
    if (!Number.isFinite(bp.goal.target) || bp.goal.target < LIMITS.goalTarget[0] || bp.goal.target > LIMITS.goalTarget[1]) errors.push({ path: 'goal.target', message: 'יעד: מספר חיובי.' })
  }
  // levels (R46)
  if (bp.levels.length) {
    const n = normalizeLevels(bp.levels)
    if (bp.levels.length < LIMITS.levels[0] || bp.levels.length > LIMITS.levels[1] || JSON.stringify(n) !== JSON.stringify(bp.levels.map((l) => ({ at: l.at, name: l.name, icon: l.icon }))))
      errors.push({ path: 'levels', message: 'דרגות: 2 עד 8, הראשונה מ-0, בסדר עולה, שם עד 16 תווים.' })
  }
  if (bp.boxes && bp.boxes.items.some((b) => b.level < 1 || b.level >= bp.levels.length)) errors.push({ path: 'boxes', message: 'כל תיבת הפתעה צריכה להיות מחוברת לדרגה קיימת.' })
  // story (S29) and planned double hours (R33)
  if (len(bp.rules) > LIMITS.rules) errors.push({ path: 'rules', message: `התקנון עד ${LIMITS.rules} תווים.` })
  textIssues('rules', bp.rules, errors)
  if (bp.prizes.length > LIMITS.prizes) errors.push({ path: 'prizes', message: `עד ${LIMITS.prizes} פרסים.` })
  bp.prizes.forEach((p, k) => {
    if (!p.title.trim() || len(p.title) > LIMITS.prizeTitle || len(p.desc) > LIMITS.prizeDesc) errors.push({ path: `prizes.${k}`, message: 'פרס: שם עד 90 תווים, תיאור עד 260.' })
    textIssues(`prizes.${k}`, p.title + ' ' + p.desc, errors)
  })
  if (bp.doubleHours.length > LIMITS.doubleHours) errors.push({ path: 'doubleHours', message: 'עד 5 שעות כפל.' })
  if (bp.doubleHours.some((h) => h.day < 0 || h.day >= bp.days || h.hour < 0 || h.hour > 22)) errors.push({ path: 'doubleHours', message: 'שעת כפל צריכה להיות בתוך ימי הקמפיין.' })
  if (new Set(bp.doubleHours.map((h) => `${h.day}:${h.hour}`)).size !== bp.doubleHours.length) errors.push({ path: 'doubleHours', message: 'שתי שעות כפל באותה שעה.' })
  for (const [k, v] of Object.entries(bp.messages)) {
    if (typeof v === 'string') textIssues(`messages.${k}`, v.replaceAll('[קישור לקמפיין]', ''), errors)
  }
  bp.messages.daily.forEach((d, k) => textIssues(`messages.daily.${k}`, d.text.replaceAll('[קישור לקמפיין]', ''), errors))
  return { ok: errors.length === 0, errors, warnings }
}

const num = (v: unknown, lo: number, hi: number, d: number) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d }

/** Repair a loaded or foreign draft (template, AI) into the schema. Unknown values become safe defaults. */
export function normalize(raw: unknown, today?: string): Blueprint {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<Blueprint> & Record<string, unknown>
  const days = num(r.days, 1, 30, 3)
  const tasks: BlueprintTask[] = (Array.isArray(r.tasks) ? r.tasks : []).slice(0, MAX_TASKS).map((t0, k) => {
    const t = (t0 ?? {}) as Partial<BlueprintTask>
    const repeat = (['once', 'daily', 'unlimited'] as const).includes(t.repeat as 'once') ? t.repeat! : 'unlimited'
    const q = t.quiz && Array.isArray(t.quiz.options) ? { question: clip(t.quiz.question ?? '', 120), options: t.quiz.options.map((o) => clip(o, 80)).filter(Boolean).slice(0, 6), correct: clip(t.quiz.correct, 80) } : undefined
    return {
      key: `t${k + 1}`, kind: KINDS.includes(t.kind as TaskKind) ? t.kind! : 'custom', title: clip(t.title, 120) || 'משימה', ...(t.description ? { description: clip(t.description, 400) } : {}),
      points: num(t.points, 0, 1000, 10), repeat, ...(repeat === 'daily' ? { dailyLimit: num(t.dailyLimit, 1, 50, 1) } : {}), approval: t.approval === 'auto' ? 'auto' : 'manual',
      ...(t.special ? { special: true } : {}), ...(typeof t.dayOffset === 'number' ? { dayOffset: num(t.dayOffset, 0, days - 1, 0) } : {}),
      ...(t.flash ? { flash: { startHour: num(t.flash.startHour, 0, 23, 17), hours: num(t.flash.hours, 1, 168, 2) } } : {}),
      ...(q && q.options.length >= 2 && q.options.includes(q.correct) ? { quiz: q } : {}),
    }
  })
  const competition = COMPETITIONS.includes(r.competition as Competition) ? (r.competition as Competition) : 'none'
  const groups = (Array.isArray(r.groups) ? r.groups : []).slice(0, 40).map((g, k) => ({ name: clip((g as { name?: string })?.name, 80) || `קבוצה ${k + 1}`, color: COLORS.includes((g as { color?: Color })?.color as Color) ? (g as { color: Color }).color : COLORS[k % 4] }))
  const levels = Array.isArray(r.levels) && r.levels.length >= 2 ? normalizeLevels(r.levels) : []
  const base: Blueprint = {
    schema: 1, source: (['rules', 'template', 'ai', 'clone'] as const).includes(r.source as 'rules') ? r.source! : 'template', ...(typeof r.templateId === 'string' ? { templateId: r.templateId } : {}),
    name: [...clip(r.name, 40)].length >= 3 ? clip(r.name, 40) : 'קמפיין חדש', description: clip(r.description, 600), occasion: typeof r.occasion === 'string' && r.occasion in OCCASIONS ? (r.occasion as Blueprint['occasion']) : 'none', audience: (['kids', 'youth', 'teens', 'adults', 'family', 'mixed'] as const).includes(r.audience as 'kids') ? (r.audience as Blueprint['audience']) : 'youth',
    orgKind: ORGS.includes(r.orgKind as OrgKind) ? (r.orgKind as OrgKind) : 'other', theme: TEMPLATES.includes(r.theme as TemplateId) ? (r.theme as TemplateId) : 'branch',
    palette: r.palette && typeof r.palette === 'object' && /^#[0-9a-f]{6}$/i.test((r.palette as { bg: string }).bg) ? { bg: r.palette.bg, accent: /^#[0-9a-f]{6}$/i.test(r.palette.accent) ? r.palette.accent : '#FBBF24', ink: '#FFFFFF' } : { bg: '#1E3A8A', accent: '#FBBF24', ink: '#FFFFFF' },
    competition: (competition === 'group' || competition === 'both') && groups.length < 2 ? 'none' : competition, groupWord: clip(r.groupWord, 12) || 'קבוצה', groups,
    goal: r.goal && typeof r.goal === 'object' && Number(r.goal.target) > 0 ? { label: clip(r.goal.label, 60) || 'מעשים טובים', target: num(r.goal.target, 1, 100_000_000, 1000) } : null,
    personalGoal: r.personalGoal !== false, days, ...(today ? { startDate: typeof r.startDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.startDate) && r.startDate >= today ? r.startDate : today } : {}),
    tasks: tasks.length ? tasks : [{ key: 't1', kind: 'good-deed', title: 'מעשה טוב', points: 10, repeat: 'unlimited', approval: 'auto' }],
    reporting: { approval: 'mixed', note: '' }, levels, boxes: null, daily: [],
    doubleHours: (Array.isArray(r.doubleHours) ? r.doubleHours : []).slice(0, 5).map((h) => ({ day: num((h as { day: number }).day, 0, days - 1, 0), hour: num((h as { hour: number }).hour, 0, 22, 19) })),
    prizes: (Array.isArray(r.prizes) ? r.prizes : []).slice(0, 8).map((p) => ({ title: clip((p as { title?: string }).title, 90), desc: clip((p as { desc?: string }).desc, 260) })).filter((p) => p.title),
    rules: '', messages: { opening: '', reminder: '', closing: '', daily: [] }, flyers: [], certificate: { title: '', body: '', groupTitle: '', groupBody: '', signature: '' }, notes: [], modules: { dailyChallenge: false },
  }
  // dedupe double hours, strip unsafe text everywhere through clip(), then rebuild derived sections
  base.doubleHours = base.doubleHours.filter((h, k, a) => a.findIndex((x) => x.day === h.day && x.hour === h.hour) === k)
  const boxes = r.boxes && typeof r.boxes === 'object' && Array.isArray((r.boxes as { items?: unknown[] }).items) ? r.boxes as Blueprint['boxes'] : null
  if (boxes && levels.length) base.boxes = { schema: 1, applied: false, unlockBy: 'level', items: boxes.items.filter((b) => b.level >= 1 && b.level < levels.length).slice(0, 8).map((b) => ({ level: b.level, levelName: levels[b.level].name, title: clip(b.title, 40), reveal: (['message', 'badge', 'bonus-task'] as const).includes(b.reveal) ? b.reveal : 'message', content: clip(b.content, 120) })) }
  const out = finish(base, { surprise: Array.isArray(r.daily) && (r.daily as { surprise?: string }[]).some((d) => !!d?.surprise) })
  // keep the manager's own edited texts when they are valid plain text
  if (typeof r.rules === 'string' && r.rules.trim() && !BAD_TEXT.test(r.rules)) out.rules = clip(r.rules, 1800)
  return out
}
