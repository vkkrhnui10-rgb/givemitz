/**
 * Intent → full Blueprint (the "almost ready" campaign). Deterministic: the same text on the same day gives the same draft.
 * Limits follow the real wizard/server schema (see validate.ts); validate() runs on the result before anything is shown.
 */
import type { Competition, Level, OrgKind } from '../../domain/app'
import type { Audience, Blueprint, BlueprintTask, BoxPlan, DayPlan, Intent, Topic } from './types'
import { CHALLENGES, COLOR_CYCLE, LEVEL_SETS, OCCASIONS, OCCASION_TASKS, QUIZZES, TOPIC_GOAL_LABEL, TOPIC_LABEL, TOPIC_TASKS, groupNames, levelSetFor, type CatalogTask } from './catalog'
import { holidayWindow } from './calendar'
import { addDays, clip, daysBetween } from './hebrew'
import { buildCertificate, buildFlyers, buildMessages, buildRules, daysLabel, fixedLength, groupsPlural, listHe } from './messages'

export const MAX_TASKS = 12

const nice = (n: number) => { if (n <= 0) return 0; const p = n < 100 ? 10 : n < 1000 ? 50 : n < 10000 ? 100 : 1000; return Math.max(p, Math.round(n / p) * p) }
const quietOcc = (o: Blueprint['occasion']) => o === 'memorial' || o === 'sick' || o === 'emergency'

export function audienceOf(i: Intent): Audience {
  if (i.audience) return i.audience
  return i.orgKind === 'community' || i.orgKind === 'nonprofit' ? 'adults' : i.orgKind === 'family' ? 'family' : 'youth'
}
function orgOf(i: Intent, a: Audience): OrgKind {
  if (i.orgKind) return i.orgKind
  return a === 'adults' ? 'community' : a === 'family' ? 'family' : a === 'kids' ? 'school' : 'youth'
}
const fits = (t: CatalogTask, a: Audience) => (!t.forAges || t.forAges.includes(a)) && !(t.notFor ?? []).includes(a)
const strip = (t: CatalogTask): Omit<BlueprintTask, 'key'> => { const { forAges: _a, notFor: _n, ...rest } = t; return { ...rest } }

export function competitionOf(i: Intent, org: OrgKind): Competition {
  if (i.competition) return i.competition
  if (i.groupWord) return 'group'
  if (quietOcc(i.occasion)) return 'none'
  return org === 'youth' || org === 'school' ? 'group' : 'none'
}

/** Expected points of an engaged participant per day (half of the daily maximum, at most 2 reports a task). */
export function dailyPoints(tasks: BlueprintTask[]): number {
  return Math.max(10, tasks.reduce((s, t) => s + (t.repeat === 'once' ? t.points / 3 : t.points * Math.min(t.repeat === 'daily' ? t.dailyLimit ?? 1 : 2, 2)), 0) * 0.5)
}

export function makeLevels(n: number, tasks: BlueprintTask[], days: number, setId: string): Level[] {
  const count = Math.max(2, Math.min(8, n))
  const set = LEVEL_SETS.find((s) => s.id === setId) ?? LEVEL_SETS[3]
  const total = dailyPoints(tasks) * Math.max(1, days)
  const out: Level[] = []
  for (let k = 0; k < count; k++) {
    const at = k === 0 ? 0 : nice(Math.pow(k / (count - 1), 1.35) * total * 0.9)
    out.push({ at: k ? Math.max(at, (out[k - 1]?.at ?? 0) + 10) : 0, name: set.levels[k].name, icon: set.levels[k].icon })
  }
  return out
}

export function makeBoxes(levels: Level[], mode: 'every' | 'every-2' | 'some', audience: Audience): BoxPlan {
  const pick = levels.map((l, i) => ({ l, i })).filter(({ i }) => i > 0 && (mode === 'every' || i % 2 === 0))
  const contents = audience === 'kids'
    ? [['message', 'מכתב הוקרה אישי מהצוות'], ['badge', 'תג "מתמיד" בדף האישי'], ['bonus-task', 'משימת בונוס: ציור למישהו שאוהבים'], ['message', 'שיר או סיפור מיוחד'], ['badge', 'תג "כוכב"']]
    : [['message', 'מילה אישית מהמדריך'], ['badge', 'תג מיוחד בדף האישי'], ['bonus-task', 'משימת בונוס סודית שנחשפת עכשיו'], ['message', 'רעיון לדבר תורה או לסיפור'], ['badge', 'תג "מוביל"']]
  return {
    schema: 1, applied: false, unlockBy: 'level',
    items: pick.map(({ l, i }, k) => ({ level: i, levelName: l.name, title: `תיבת ${l.name}`, reveal: contents[k % contents.length][0] as BoxPlan['items'][number]['reveal'], content: contents[k % contents.length][1] })),
  }
}

export function makeDaily(bp: Pick<Blueprint, 'days' | 'audience' | 'occasion' | 'tasks' | 'doubleHours'>, surprise: boolean): DayPlan[] {
  const list = bp.tasks.some((t) => t.topic === 'remote-learning') ? CHALLENGES.remote /* ws-schools */ : quietOcc(bp.occasion) ? CHALLENGES.calm : bp.occasion === 'hanukkah' ? CHALLENGES.hanukkah : bp.audience === 'kids' ? CHALLENGES.kids : CHALLENGES.default
  const surprises = ['הפתעה: שיר הקמפיין בהקלטה של הצוות', 'הפתעה: חידה עם פרס קטן לכל מי שפותר', 'הפתעה: משימת בונוס שנחשפת היום בלבד', 'הפתעה: מילה טובה מהצוות לכל מי שדיווח', 'הפתעה: סיפור קצר ומחזק', 'הפתעה: רקע מעוצב לטלפון', 'הפתעה: פעילות משותפת בערב']
  const flash = bp.tasks.find((t) => t.flash)
  return Array.from({ length: Math.min(bp.days, 31) }, (_, k) => {
    const d: DayPlan = { day: k + 1, challenge: list[k % list.length] }
    if (surprise) d.surprise = surprises[k % surprises.length]
    if (flash && (flash.dayOffset ?? 0) === k) d.flash = `משימת בזק: "${flash.title}" פתוחה היום מ-${flash.flash!.startHour}:00 למשך ${flash.flash!.hours} שעות`
    const dh = bp.doubleHours.find((h) => h.day === k)
    if (dh) d.doubleHour = `שעת כפל היום ${dh.hour}:00 עד ${dh.hour + 1}:00`
    return d
  })
}

/** Build tasks: occasion first, then topics, then specials (group task, daily challenge, quiz, flash). At most 12. */
export function makeTasks(i: Intent, a: Audience, topics: Topic[], comp: Competition, groupWord: string, days: number): BlueprintTask[] {
  const specials: Omit<BlueprintTask, 'key'>[] = []
  if (comp === 'group' || comp === 'both') specials.push({ kind: 'group', title: `משימה של כל ה${groupWord} יחד`, points: a === 'kids' ? 60 : 100, repeat: 'once', approval: 'manual', special: true, description: 'משימה משותפת שכל החברים עושים יחד, באישור הצוות' })
  if (i.features.dailyTasks || i.features.dailySurprise) specials.push({ kind: 'custom', title: 'האתגר של היום', points: a === 'kids' ? 20 : 30, repeat: 'daily', dailyLimit: 1, approval: 'auto', special: true, description: 'האתגר מתחלף כל יום ומופיע בהודעה היומית' })
  if (i.features.quiz) {
    const q = QUIZZES[i.occasion as keyof typeof QUIZZES] ?? QUIZZES[topics.includes('tehillim') && !topics.includes('torah') ? 'tehillim' : 'torah']!
    specials.push({ kind: 'quiz', title: `חידון: ${q.question}`, points: 30, repeat: 'once', approval: 'manual', quiz: { ...q, options: [...q.options] }, description: 'בוחרים תשובה אחת.' })
  }
  if (i.features.flash) specials.push({ kind: 'custom', title: 'משימת בזק: מעשה טוב בשעתיים', points: a === 'kids' ? 30 : 50, repeat: 'once', approval: 'manual', dayOffset: Math.min(days - 1, Math.max(0, Math.floor(days / 2))), flash: { startHour: 17, hours: 2 }, description: 'פתוחה רק שעתיים. ההודעה על המשימה יוצאת באותו יום.' })
  const pool: Omit<BlueprintTask, 'key'>[] = []
  const seen = new Set<string>()
  const add = (t: CatalogTask) => { if (fits(t, a) && !seen.has(t.title)) { seen.add(t.title); pool.push(strip(t)) } }
  for (const t of (OCCASION_TASKS[i.occasion] ?? []).slice(0, 3)) add(t)
  const perTopic = topics.length >= 3 ? 1 : 2
  for (const topic of topics) for (const t of TOPIC_TASKS[topic].filter((x) => fits(x, a)).slice(0, topic === 'remote-learning' ? 2 : perTopic)) add(t) // ws-schools: lesson + assignment
  if (!pool.length) for (const t of TOPIC_TASKS['good-deeds'].slice(0, 2)) add(t)
  const room = MAX_TASKS - specials.length
  const tasks = [...pool.slice(0, Math.max(1, room)), ...specials].slice(0, MAX_TASKS)
  return tasks.map((t, k) => {
    const approval = i.approval && t.kind !== 'quiz' ? i.approval : t.approval
    const points = a === 'kids' ? Math.max(1, Math.round(t.points * 0.8)) : t.points
    return { ...t, key: `t${k + 1}`, approval, points, topic: t.topic }
  })
}

export function buildBlueprint(i: Intent, today: string, opts: { source?: Blueprint['source']; templateId?: string } = {}): Blueprint {
  const om = OCCASIONS[i.occasion]
  const audience = audienceOf(i)
  const orgKind = orgOf(i, audience)
  const topics: Topic[] = i.topics.length ? i.topics : om.defaultTopics
  const win = i.occasion !== 'none' ? holidayWindow(i.occasion, today) : null
  const days = Math.max(1, Math.min(30, i.days ?? win?.days ?? 3))
  const near = win && (win.ongoing || daysBetween(today, win.start) <= 45)
  const startDate = i.startDate ?? (near ? win!.start : today)
  const competition = competitionOf(i, orgKind)
  const grp = competition === 'group' || competition === 'both'
  const groupWord = i.groupWord ?? (orgKind === 'school' ? 'כיתה' : orgKind === 'youth' ? 'שבט' : orgKind === 'family' ? 'משפחה' : 'קבוצה')
  const count = i.groupNames.length || i.groupCount || (groupWord === 'שבט' ? 4 : 3)
  const names = i.groupNames.length ? i.groupNames : groupNames(groupWord, count, i.occasion)
  const groups = grp ? names.slice(0, 40).map((name, k) => ({ name: clip(name, 80), color: COLOR_CYCLE[k % 4] })) : []
  const tasks = makeTasks(i, audience, topics, competition, groupWord, days)
  const doubleHours = i.features.doubleHour ? (days >= 3 ? [{ day: Math.floor(days / 2), hour: 19 }, { day: days - 1, hour: 18 }] : [{ day: 0, hour: 19 }]) : []
  const levelsN = i.features.levels ?? (quietOcc(i.occasion) ? 3 : 5)
  const levels = makeLevels(levelsN, tasks, days, levelSetFor(i.occasion, audience, topics))
  const boxes = i.features.boxes && i.features.boxes !== 'none' ? makeBoxes(levels, i.features.boxes, audience) : null
  const goalLabel = i.occasion !== 'none' ? om.goalLabel : TOPIC_GOAL_LABEL[topics[0]] ?? 'מעשים טובים'
  const people = grp ? groups.length * 10 : 30
  const perDay = goalLabel.includes('תהילים') ? 10 : goalLabel.includes('שעות') ? 1 : 3
  const goal = { label: clip(goalLabel, 60), target: i.goalTarget ?? nice(people * days * perDay) }
  const name = clip(i.name ?? (i.occasion === 'memorial' && i.memorialName ? `לזכר ${i.memorialName}` : i.occasion !== 'none' ? om.nameIdea : fixedLength(days) ? `${TOPIC_LABEL[topics[0]]}: ${daysLabel(days)} של עשייה` : `${TOPIC_LABEL[topics[0]]}: עושים טוב יחד`), 40)
  const span = fixedLength(days) ? `${daysLabel(days)} של ` : '' // a longer plan starts with the free 3 days (see fixedLength)
  const description = clip(quietOcc(i.occasion)
    ? `${span}${listHe(topics.map((x) => TOPIC_LABEL[x]))}, יחד ליעד משותף.`
    : `${span}${listHe(topics.map((x) => TOPIC_LABEL[x]))}${grp ? `, בתחרות בין ${groupsPlural(groupWord)}` : competition === 'personal' ? ', עם טבלת מובילים אישית' : ', יחד ליעד משותף'}.${i.features.prize ? ` ${i.features.prize}.` : ''}`, 600)
  const prizes = i.features.prize ? [{ title: clip(i.features.prize, 90), desc: 'יוענק בטקס הסיום. הפרס נקבע מראש, בלי הגרלה.' }] : []
  const reporting: Blueprint['reporting'] = (() => {
    const m = tasks.some((t) => t.approval === 'manual'), au = tasks.some((t) => t.approval === 'auto')
    return { approval: m && au ? 'mixed' : m ? 'manual' : 'auto', note: m && au ? 'משימות פשוטות נספרות מיד; משימות גדולות מחכות לאישור הצוות.' : m ? 'כל דיווח מחכה לאישור הצוות.' : 'דיווחים נספרים מיד.' }
  })()

  const bp: Blueprint = {
    schema: 1, source: opts.source ?? 'rules', ...(opts.templateId ? { templateId: opts.templateId } : {}),
    name, description, occasion: i.occasion, audience, orgKind, theme: om.theme, palette: { ...om.palette }, competition, groupWord, groups,
    goal, personalGoal: i.features.personalGoal ?? true, days, startDate, tasks, reporting, levels, boxes,
    daily: [], doubleHours, prizes, rules: '', messages: { opening: '', reminder: '', closing: '', daily: [] }, flyers: [], certificate: buildCertificate({ name, occasion: i.occasion } as Blueprint),
    notes: [], modules: { dailyChallenge: tasks.some((t) => t.special && t.repeat === 'daily') },
  }
  return finish(bp, { surprise: i.features.dailySurprise })
}

/** Regenerate every derived section (daily plan, rules, messages, flyers, certificate, notes) from the structure. */
export function finish(bp: Blueprint, o: { surprise?: boolean; festive?: boolean } = {}): Blueprint {
  const surprise = o.surprise ?? bp.daily.some((d) => !!d.surprise)
  const festive = o.festive ?? bp.flyers.some((f) => f.headline.startsWith('✨'))
  const b: Blueprint = { ...bp }
  b.daily = makeDaily(b, surprise)
  b.rules = buildRules(b)
  b.messages = buildMessages(b)
  b.flyers = buildFlyers(b, festive)
  b.certificate = buildCertificate(b)
  b.modules = { dailyChallenge: b.tasks.some((t) => t.special && t.repeat === 'daily') }
  b.notes = notesFor(b)
  return b
}

export function notesFor(b: Blueprint): string[] {
  const n: string[] = ['התוכן נבנה מתבניות, בלי בינה מלאכותית. כדאי לעבור על כל סעיף ולהתאים.']
  if (b.days > 3) n.push(`התוכנית היא ל${daysLabel(b.days)}, והחלק החינמי הוא 3 הימים הראשונים. כדי להמשיך מעבר להם מפעילים חבילה בתשלום בדשבורד. הטקסטים למשתתפים לא מבטיחים מספר ימים, אז הם נכונים בשני המקרים.`)
  if (b.tasks.some((t) => t.quiz)) n.push('התשובה הנכונה לחידון שמורה ולא מוצגת למשתתפים.')
  if (b.tasks.some((t) => t.flash)) n.push('משימת בזק נקבעת לשעה מסוימת. אפשר לשנות את השעה בדשבורד.')
  if (b.doubleHours.length) n.push('שעות הכפל נשמרות לפני ההפעלה בלבד, ומתפרסמות למשתתפים מראש.')
  if (b.boxes) n.push('תיבות ההפתעה: בשמירה נוצרת קופסה אמיתית בכל דרגה מתוכננת (תוכן קבוע, בלי הגרלה) כשקופסאות ההפתעה זמינות; אחרת הן נשמרות כתוכנית.')
  if (b.tasks.some((t) => t.topic === 'remote-learning')) n.push('למידה מרחוק: אחרי השמירה, בדשבורד › משתתפים וקבוצות › בית ספר, מייבאים את רשימת התלמידים מאקסל ובוחרים לכל משימה מי מדווח: התלמידים, המורה או שניהם. אין חיבור לזום: הכל על בסיס אמון.') // ws-schools
  if (b.occasion === 'sick') n.push('שם החולה הוא מידע רגיש: מפרסמים רק בהסכמת המשפחה, ורק את מה שהיא ביקשה.')
  if (b.occasion === 'memorial') n.push('כדאי לתאם את נוסח ההנצחה עם המשפחה לפני השיתוף.')
  return n
}

export { addDays }
