/**
 * Free-text follow-up edits on an existing draft ("יותר תחרותי", "תוסיף משימה יומית", "תוריד נקודות", "תוסיף שלוש דרגות",
 * "פלייר יותר חגיגי", "תיבת הפתעה בכל דרגה שנייה", "לילדים צעירים יותר", "תאריך בשבוע", "הודעות לכל יום" …).
 * Every rule changes STRUCTURE, then finish() rebuilds the derived texts. Several commands in one line are all applied.
 */
import type { Blueprint, BlueprintTask, Topic } from './types'
import { COLOR_CYCLE, OCCASION_TASKS, QUIZZES, TOPIC_TASKS, groupNames, levelSetFor } from './catalog'
import { MAX_TASKS, finish, makeBoxes, makeLevels } from './build'
import { addDays, clip, countBefore, norm, parseDays, parseGoal, parseStart, toNumber } from './hebrew'

type Rule = { id: string; test: RegExp; run: (b: Blueprint, t: string, today: string) => { b: Blueprint; change: string } | null }
const ADD = '(?:תוסיף|תוסיפי|תוסיפו|הוסף|הוסיפו|להוסיף|עוד|תכניס|תשים)'
const roundPts = (n: number) => (n >= 20 ? Math.round(n / 5) * 5 : Math.max(1, Math.round(n)))
const rekey = (tasks: BlueprintTask[]) => tasks.map((t, k) => ({ ...t, key: `t${k + 1}` }))
const grp = (b: Blueprint) => b.competition === 'group' || b.competition === 'both'
const topicOf = (t: string): Topic | null => /זום|מטלה|נוכחות|למידה מרחוק/.test(t) ? 'remote-learning' /* ws-schools */ : /תהילים/.test(t) ? 'tehillim' : /תפילה|תפילות/.test(t) ? 'prayer' : /קריאה|ספרים/.test(t) ? 'reading' : /התנדבות/.test(t) ? 'volunteering' : /חסד/.test(t) ? 'chesed' : /מעשים טובים|מעשה טוב/.test(t) ? 'good-deeds' : /לימוד|תורה|משניות/.test(t) ? 'torah' : /שמירת הלשון/.test(t) ? 'shmirat-halashon' : /כיבוד הורים/.test(t) ? 'kibud-horim' : null

function addTask(b: Blueprint, t: Omit<BlueprintTask, 'key'>): Blueprint | null {
  if (b.tasks.length >= MAX_TASKS || b.tasks.some((x) => x.title === t.title)) return null
  return { ...b, tasks: rekey([...b.tasks, { ...t, key: '' }]) }
}
function relevel(b: Blueprint, n: number): Blueprint {
  const levels = makeLevels(n, b.tasks, b.days, levelSetFor(b.occasion, b.audience, []))
  const mode = b.boxes ? (b.boxes.items.length >= levels.length - 1 ? 'every' : 'every-2') : null
  return { ...b, levels, boxes: mode ? makeBoxes(levels, mode, b.audience) : null }
}

const RULES: Rule[] = [
  { id: 'less-competitive', test: /(פחות תחרותי|בלי תחרות|ללא תחרות|בלי להתחרות|רק יעד משותף|כולם יחד)/, run: (b) => {
    if (b.competition === 'none') return null
    return { b: { ...b, competition: 'none', tasks: rekey(b.tasks.filter((t) => t.kind !== 'group' || !t.special)) }, change: 'בלי תחרות: כולם יחד ליעד משותף.' }
  } },
  { id: 'more-competitive', test: /(יותר תחרותי|תחרותי יותר|יותר תחרות|תגביר את התחרות|להגביר את התחרות|תחרות יותר חזקה)/, run: (b) => {
    let x: Blueprint = { ...b, competition: b.groups.length >= 2 ? 'both' : 'personal' }
    x = { ...x, tasks: x.tasks.map((t) => (t.special ? { ...t, points: roundPts(t.points * 1.5) } : t)) }
    if (grp(x) && !x.tasks.some((t) => t.kind === 'group' && t.special)) x = addTask(x, { kind: 'group', title: `משימה של כל ה${x.groupWord} יחד`, points: 100, repeat: 'once', approval: 'manual', special: true }) ?? x
    if (!x.doubleHours.length) x = { ...x, doubleHours: [{ day: Math.floor(x.days / 2), hour: 19 }] }
    return { b: x, change: `תחרותי יותר: ${x.competition === 'both' ? 'תחרות קבוצתית וגם אישית' : 'טבלת מובילים אישית'}, משימות מיוחדות שוות יותר${x.doubleHours.length ? ', ושעת כפל' : ''}.` }
  } },
  { id: 'add-daily', test: new RegExp(`${ADD}\\s+(?:עוד\\s+)?(?:משימה|משימות|אתגר)\\s+יומי(?:ת|ות)?|משימה יומית נוספת`), run: (b) => {
    const has = b.tasks.some((t) => t.special && t.repeat === 'daily')
    const t: Omit<BlueprintTask, 'key'> = has
      ? { kind: 'good-deed', title: 'מעשה טוב יומי נוסף', points: 10, repeat: 'daily', dailyLimit: 1, approval: 'auto' }
      : { kind: 'custom', title: 'האתגר של היום', points: 30, repeat: 'daily', dailyLimit: 1, approval: 'auto', special: true, description: 'האתגר מתחלף כל יום ומופיע בהודעה היומית' }
    const x = addTask(b, t)
    return x ? { b: x, change: `נוספה משימה יומית: "${t.title}".` } : { b, change: `אי אפשר להוסיף: כבר יש ${MAX_TASKS} משימות בפתיחה (עוד מוסיפים בדשבורד).` }
  } },
  { id: 'lower-points', test: /(תוריד|להוריד|תורידי|הורד|פחות|תקטין)\s+(?:את\s+)?(?:ה)?(?:נקודות|ניקוד)|ניקוד נמוך יותר/, run: (b) => ({
    b: { ...b, tasks: b.tasks.map((t) => ({ ...t, points: roundPts(t.points * 0.5) })), levels: b.levels.map((l) => ({ ...l, at: Math.round(l.at / 2) })) },
    change: 'הניקוד ירד בחצי בכל המשימות, וספי הדרגות ירדו בהתאם.' }) },
  { id: 'raise-points', test: /(תעלה|להעלות|תגדיל|יותר)\s+(?:את\s+)?(?:ה)?(?:נקודות|ניקוד)|ניקוד גבוה יותר/, run: (b) => ({
    b: { ...b, tasks: b.tasks.map((t) => ({ ...t, points: Math.min(1000, roundPts(t.points * 1.5)) })), levels: b.levels.map((l) => ({ ...l, at: Math.round(l.at * 1.5) })) },
    change: 'הניקוד עלה פי 1.5, וספי הדרגות בהתאם.' }) },
  { id: 'levels', test: /דרגות|דרגה|רמות/, run: (b, t) => {
    const add = new RegExp(`${ADD}\\s+(\\S+)\\s+(?:דרגות|רמות)`).exec(t), rem = /(תוריד|תמחק|פחות)\s+(\S+\s+)?(דרגות|דרגה)/.exec(t)
    const exact = countBefore(t, ['דרגות', 'רמות'])
    let n = b.levels.length || 0
    if (add) n += toNumber(add[1]) ?? 1
    else if (/(תוסיף|הוסף|עוד)\s+דרגה/.test(t)) n += 1
    else if (rem) n -= rem[2] ? (toNumber(rem[2].trim()) ?? 1) : 1
    else if (exact) n = exact
    else if (/בלי דרגות/.test(t)) return { b: { ...b, levels: [], boxes: null }, change: 'הדרגות הוסרו.' }
    else return null
    const target = Math.max(2, Math.min(8, n))
    const note = n > 8 ? ' (8 זה המקסימום)' : n < 2 ? ' (2 זה המינימום)' : ''
    return { b: relevel(b, target), change: `עכשיו יש ${target} דרגות${note}.` }
  } },
  { id: 'boxes', test: /תיב(ת|ות) הפתעה|תיבות|הפתעה בכל דרגה/, run: (b, t) => {
    if (/בלי תיבות|תוריד את התיבות|בלי הפתעות/.test(t)) return { b: { ...b, boxes: null }, change: 'תיבות ההפתעה הוסרו.' }
    const x = b.levels.length >= 2 ? b : relevel(b, 5)
    const mode = /כל דרגה שני(י)?ה|כל שתי דרגות/.test(t) ? 'every-2' : 'every'
    const boxes = makeBoxes(x.levels, mode, x.audience)
    return { b: { ...x, boxes }, change: `תיבת הפתעה ${mode === 'every-2' ? 'בכל דרגה שנייה' : 'בכל דרגה'} (${boxes.items.length} תיבות, תוכן קבוע, בלי הגרלה).` }
  } },
  { id: 'festive', test: /(פלייר|פליירים|עיצוב|מודעה).{0,12}(חגיגי|שמח|צבעוני|מרשים)|(חגיגי|שמח) יותר/, run: (b) => ({ b: { ...b, flyers: b.flyers.map((f) => ({ ...f, headline: f.headline.startsWith('✨') ? f.headline : `✨ ${f.headline}`, mood: 'festive' as const })) }, change: 'הפליירים חגיגיים יותר: כותרות מודגשות, מצב רוח חגיגי.' }) },
  { id: 'younger', test: /(לילדים צעירים|צעירים יותר|ילדים קטנים|לקטנים|לגיל צעיר|לגיל הגן|לגן)/, run: (b) => {
    const kidSwap: Record<string, Omit<BlueprintTask, 'key'>> = {
      'חצי שעה לימוד תורה': { kind: 'torah', title: 'לימוד פרשת השבוע עם ההורים', points: 15, repeat: 'daily', dailyLimit: 1, approval: 'auto' },
      'לימוד בחברותא': { kind: 'torah', title: 'סיפור מהתורה עם חבר', points: 15, repeat: 'daily', dailyLimit: 1, approval: 'auto' },
      'ספר תהילים שלם': { kind: 'tehillim', title: 'שלושה פרקי תהילים', points: 15, repeat: 'daily', dailyLimit: 1, approval: 'auto' },
      'תפילת שחרית': { kind: 'custom', title: 'תפילה בבוקר', points: 10, repeat: 'daily', dailyLimit: 1, approval: 'auto' },
      'תפילה בציבור': { kind: 'custom', title: 'ברכה לפני האוכל', points: 5, repeat: 'daily', dailyLimit: 3, approval: 'auto' },
    }
    const tasks = rekey(b.tasks.map((t) => {
      const s = kidSwap[t.title]
      const base = s ? { ...t, ...s } : t
      return { ...base, points: Math.max(1, roundPts(base.points * 0.8)), ...(base.repeat === 'daily' ? { dailyLimit: Math.min(base.dailyLimit ?? 1, 3) } : {}), approval: base.kind === 'volunteer' || base.kind === 'group' || base.kind === 'quiz' ? 'manual' : 'auto' } as BlueprintTask
    }))
    const x: Blueprint = { ...b, audience: 'kids', tasks }
    return { b: relevel(x, Math.min(5, b.levels.length || 5)), change: 'מותאם לילדים צעירים: משימות פשוטות, אישור אוטומטי למשימות קלות, דרגות של צמיחה.' }
  } },
  { id: 'older', test: /(לבוגרים|מבוגרים יותר|לנוער|לתיכון|לישיבה)/, run: (b) => (b.audience === 'teens' ? null : { b: relevel({ ...b, audience: 'teens' }, b.levels.length || 5), change: 'מותאם לבני נוער ותלמידי תיכון.' }) },
  { id: 'shift-date', test: /(תאריך|תזיז|תדחה|דחה|להזיז|לדחות|תתחיל|נתחיל|מתחילים).{0,14}(בשבוע|בעוד שבוע|שבוע אחרי|בשבוע הבא)|(תקדים|להקדים).{0,10}שבוע/, run: (b, t, today) => {
    const back = /(תקדים|להקדים)/.test(t)
    const from = b.startDate ?? today
    let to = addDays(from, back ? -7 : 7)
    if (to < today) to = today
    return { b: { ...b, startDate: to }, change: `תאריך ההתחלה ${back ? 'הוקדם' : 'נדחה'} לשבוע: ${to.split('-').reverse().join('.')}.` }
  } },
  { id: 'set-date', test: /(?:^|\s)(?:מ|ב|ל)?-?(\d{1,2})[./](\d{1,2})|תתחיל מחר|מחר|ביום (ראשון|שני|שלישי|רביעי|חמישי)/, run: (b, t, today) => {
    if (/(בשבוע|בעוד שבוע)/.test(t)) return null
    const d = parseStart(t, today)
    return d && d !== b.startDate ? { b: { ...b, startDate: d }, change: `תאריך ההתחלה: ${d.split('-').reverse().join('.')}.` } : null
  } },
  { id: 'duration', test: /(ימים|יומיים|שבועיים|חודש|לשבוע|במשך|משך|להאריך|לקצר)/, run: (b, t) => {
    if (/(תאריך|תזיז|תדחה|תקדים).{0,14}שבוע/.test(t) || /הודע(ה|ות) (לכל|בכל|כל) יום/.test(t)) return null
    const d = parseDays(t)
    if (!d || d === b.days) return null
    const days = Math.max(1, Math.min(30, d))
    return { b: { ...b, days, tasks: b.tasks.map((x) => (x.dayOffset !== undefined && x.dayOffset >= days ? { ...x, dayOffset: days - 1 } : x)), doubleHours: b.doubleHours.filter((h) => h.day < days), levels: b.levels.length ? makeLevels(b.levels.length, b.tasks, days, levelSetFor(b.occasion, b.audience, [])) : [] }, change: `משך הקמפיין: ${days === 7 ? 'שבוע' : days === 1 ? 'יום אחד' : `${days} ימים`}.` }
  } },
  { id: 'messages-daily', test: /הודע(ה|ות) (לכל|בכל|כל) יום|הודעה יומית|הודעות יומיות/, run: (b) => ({ b, change: `חבילת וואטסאפ: הודעה לכל אחד מ-${Math.min(b.days, 31)} הימים, ועוד פתיחה, תזכורת וסיום.` }) },
  { id: 'quiz', test: new RegExp(`${ADD}.{0,8}חידון`), run: (b) => {
    const q = QUIZZES[b.occasion as keyof typeof QUIZZES] ?? QUIZZES.torah!
    const x = addTask(b, { kind: 'quiz', title: `חידון: ${q.question}`, points: 30, repeat: 'once', approval: 'manual', quiz: { ...q, options: [...q.options] } })
    return x ? { b: x, change: `נוסף חידון: "${q.question}".` } : null
  } },
  { id: 'flash', test: new RegExp(`${ADD}.{0,8}(משימת )?בזק`), run: (b) => {
    const x = addTask(b, { kind: 'custom', title: 'משימת בזק: מעשה טוב בשעתיים', points: 50, repeat: 'once', approval: 'manual', dayOffset: Math.floor(b.days / 2), flash: { startHour: 17, hours: 2 } })
    return x ? { b: x, change: 'נוספה משימת בזק באמצע הקמפיין, לשעתיים.' } : null
  } },
  { id: 'double-hour', test: new RegExp(`${ADD}.{0,8}שע(ת|ות) כפל`), run: (b) => {
    if (b.doubleHours.length >= 5) return null
    const used = new Set(b.doubleHours.map((h) => h.day))
    const day = [...Array(b.days).keys()].find((d) => !used.has(d)) ?? 0
    return { b: { ...b, doubleHours: [...b.doubleHours, { day, hour: 19 }].sort((p, q) => p.day - q.day) }, change: `נוספה שעת כפל ביום ${day + 1} בשעה 19:00.` }
  } },
  { id: 'groups', test: /(שבטים|קבוצות|כיתות|צוותים|משפחות)/, run: (b, t) => {
    if (/בלי (קבוצות|שבטים|כיתות)/.test(t)) return { b: { ...b, competition: b.competition === 'both' ? 'personal' : 'none', groups: [] }, change: 'בלי קבוצות.' }
    const n = countBefore(t, ['שבטים', 'קבוצות', 'כיתות', 'צוותים', 'משפחות'])
    if (!n) return null
    const word = /שבטים/.test(t) ? 'שבט' : /כיתות/.test(t) ? 'כיתה' : /צוותים/.test(t) ? 'צוות' : /משפחות/.test(t) ? 'משפחה' : b.groupWord
    const names = groupNames(word, Math.max(2, Math.min(40, n)), b.occasion)
    return { b: { ...b, groupWord: word, competition: b.competition === 'none' || b.competition === 'personal' ? 'group' : b.competition, groups: names.map((name, k) => ({ name, color: COLOR_CYCLE[k % 4] })) }, change: `${names.length} ${word === 'שבט' ? 'שבטים' : word === 'כיתה' ? 'כיתות' : 'קבוצות'}: ${names.join(', ')}.` }
  } },
  { id: 'approval', test: /אישור (ידני|אוטומטי)|בלי אישור|ללא אישור/, run: (b, t) => {
    const mode = /ידני/.test(t) ? 'manual' : 'auto'
    return { b: { ...b, tasks: b.tasks.map((x) => (x.kind === 'quiz' ? x : { ...x, approval: mode })) }, change: mode === 'manual' ? 'כל הדיווחים מחכים לאישור הצוות.' : 'כל הדיווחים נספרים מיד (חוץ מחידון, שבו רק תשובה נכונה נספרת).' }
  } },
  { id: 'goal', test: /יעד|מטרה/, run: (b, t) => {
    if (/בלי יעד|ללא יעד/.test(t)) return { b: { ...b, goal: null }, change: 'בלי יעד משותף.' }
    const n = parseGoal(t)
    return n ? { b: { ...b, goal: { label: b.goal?.label ?? 'מעשים טובים', target: Math.min(100_000_000, n) } }, change: `יעד משותף: ${n.toLocaleString('he-IL')} ${b.goal?.label ?? 'מעשים טובים'}.` } : null
  } },
  { id: 'prize', test: /פרס/, run: (b, t) => {
    if (/בלי פרס|בלי פרסים/.test(t)) return { b: { ...b, prizes: [] }, change: 'בלי פרסים.' }
    const m = /פרס\s*(?:של|:)?\s*([^,.\n]{3,60})/.exec(t)
    const title = clip(m ? `פרס: ${m[1]}` : grp(b) ? `פרס ל${b.groupWord} המנצח${['כיתה', 'קבוצה', 'פלוגה', 'משפחה'].includes(b.groupWord) ? 'ת' : ''}` : 'פרס למשתתף המתמיד', 90)
    if (b.prizes.some((p) => p.title === title) || b.prizes.length >= 8) return null
    return { b: { ...b, prizes: [...b.prizes, { title, desc: 'יוענק בטקס הסיום. הפרס נקבע מראש, בלי הגרלה.' }] }, change: `נוסף פרס: ${title}.` }
  } },
  { id: 'remove-task', test: /(תוריד|תמחק|תסיר|בלי)\s+(?:את\s+)?(?:ה)?משימ(ה|ת|ות)/, run: (b, t) => {
    const m = /(?:תוריד|תמחק|תסיר|בלי)\s+(?:את\s+)?(?:ה)?משימ(?:ה|ת|ות)\s+(?:של\s+|ה)?(.{2,40})/.exec(t)
    const q = m?.[1]?.trim()
    const hit = q ? b.tasks.find((x) => norm(x.title).includes(q) || q.includes(norm(x.title))) : null
    if (!hit || b.tasks.length <= 1) return null
    return { b: { ...b, tasks: rekey(b.tasks.filter((x) => x !== hit)) }, change: `המשימה "${hit.title}" הוסרה.` }
  } },
  { id: 'add-topic', test: new RegExp(`${ADD}\\s+(?:משימה|משימות)?\\s*(?:של|על|ב)?\\s*(תהילים|לימוד|תפילה|קריאה|התנדבות|חסד|מעשים טובים|שמירת הלשון|כיבוד הורים)`), run: (b, t) => {
    const topic = topicOf(t)
    if (!topic) return null
    const pool = [...(TOPIC_TASKS[topic] ?? []), ...(OCCASION_TASKS[b.occasion] ?? [])].filter((x) => !b.tasks.some((y) => y.title === x.title) && (!x.forAges || x.forAges.includes(b.audience)) && !(x.notFor ?? []).includes(b.audience))
    if (!pool.length) return null
    const { forAges: _a, notFor: _n, ...task } = pool[0]
    const x = addTask(b, task)
    return x ? { b: x, change: `נוספה משימה: "${task.title}".` } : null
  } },
  { id: 'name', test: /(?:^|\s)(?:שם|תקרא לו|תקרא לקמפיין|שנה את השם ל)\s*[:"]?\s*"?([^"\n]{3,40})"?\s*$/, run: (b, t) => {
    const m = /(?:שם|תקרא לו|תקרא לקמפיין|שנה את השם ל)\s*[:"]?\s*"?([^"\n]{3,40})"?\s*$/.exec(t)
    const name = m ? clip(m[1], 40) : ''
    return name.length >= 3 && name !== b.name ? { b: { ...b, name }, change: `שם הקמפיין: ${name}.` } : null
  } },
]

/** Apply every rule that matches the text. Returns `unknown` when nothing matched. */
export function refine(b: Blueprint, text: string, today: string): { blueprint: Blueprint; changes: string[]; unknown: boolean } {
  const t = norm(text)
  let cur = b
  const changes: string[] = []
  const festiveBefore = b.flyers.some((f) => f.headline.startsWith('✨'))
  let festive = festiveBefore
  for (const r of RULES) {
    if (!r.test.test(t)) continue
    const out = r.run(cur, t, today)
    if (out) { cur = out.b; changes.push(out.change); if (r.id === 'festive') festive = true }
  }
  if (!changes.length) return { blueprint: b, changes: [], unknown: true }
  const surprise = b.daily.some((d) => !!d.surprise) || /הפתעה (בכל|כל) יום|הפתעה יומית/.test(t)
  return { blueprint: finish(cur, { festive, surprise }), changes, unknown: false }
}

/** Example follow-ups shown as chips under the draft. */
export const FOLLOW_UPS = ['יותר תחרותי', 'תוסיף משימה יומית', 'תוריד נקודות', 'תוסיף שלוש דרגות', 'פלייר יותר חגיגי', 'תיבת הפתעה בכל דרגה שנייה', 'לילדים צעירים יותר', 'תאריך בשבוע', 'הודעות לכל יום']
