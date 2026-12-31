/**
 * Free Hebrew text → Intent (what the manager asked for). Deterministic keyword / number / date rules, zero cost.
 * Nothing here is "AI": it is labelled in the UI as "נבנה מתבניות".
 */
import type { Competition, OrgKind } from '../../domain/app'
import type { Audience, Intent, Occasion, Question, Topic } from './types'
import { clip, countAfter, countBefore, norm, parseDays, parseGoal, parseStart, toNumber } from './hebrew'
import { holidayWindow } from './calendar'

const has = (t: string, re: RegExp) => re.test(t)
/** word boundary for Hebrew: start or a non-letter before, with optional prefix letters ו/ב/ל/ה/מ/ש/כ */
const W = (alts: string) => new RegExp(`(^|[^א-ת])[ובלהמשכ]{0,3}(?:${alts})(?![א-ת])`)

const OCCASION_RULES: [Occasion, RegExp][] = [
  ['hanukkah', W('חנוכה|חנוכיה|חנוכייה|נרות חנוכה|סופגניות|סופגנייה|מכבים|חשמונאים')],
  ['purim', W('פורים|מגילת אסתר|קריאת המגילה|משלוח מנות|משלוחי מנות|עדלאידע')],
  ['pesach', W('פסח|ליל הסדר|הגדה של פסח|ביעור חמץ')],
  ['lag-baomer', /ל"?ג בעומר|לג בעומר|מדורות?(?![א-ת])/],
  ['omer', /ספירת העומר|ספירת ה?עומר/],
  ['shavuot', W('שבועות|מתן תורה|ליל שבועות')],
  ['elul', W('אלול|סליחות|ימים נוראים|ימי תשובה|עשרת ימי תשובה')],
  ['tishrei', W('ראש השנה|סוכות|סוכה|שמחת תורה|תשרי|יום כיפור')],
  ['tu-bishvat', /ט"?ו בשבט|טו בשבט|ראש השנה לאילנות/],
  ['summer', W('חופש הגדול|החופש|חופשת הקיץ|קיץ|חופש')],
  ['school-year', /פתיחת שנה|תחילת השנה|שנת הלימודים/],
  ['memorial', /לזכר|לעילוי נשמת|לע"?נ|יום השנה|אזכרה|הנצחה|לזכרו|לזכרה/],
  ['sick', /לרפואת|רפואה שלמה|למען ה?חולים|לרפואה|להחלמת|החלמה מהירה/],
  ['emergency', /חירום|מלחמה|מלחמת|לשלום החיילים|חיילינו|מילואים|מפונים|ביטחון/],
  ['good-deeds-day', /יום המעשים הטובים/],
]

const TOPIC_RULES: [Topic, RegExp][] = [
  ['torah', W('לימוד|תורה|משניות|משנה|גמרא|חומש|הלכה|הלכות|פרשה|פרשת|שיעור|שיעורים|חברותא|דף יומי|ללמוד')],
  ['prayer', W('תפילה|תפילות|להתפלל|מניין|שחרית|מנחה|ערבית|ברכות|ברכת המזון')],
  ['good-deeds', W('מעשים טובים|מעשה טוב|מעשי טוב|מצוות|מצווה|עזרה|לעזור|טוב לב')],
  ['tehillim', W('תהילים|תהלים|פרקי תהילים')],
  ['reading', W('קריאה|לקרוא|ספרים|ספר קריאה|ספרייה')],
  ['volunteering', W('התנדבות|מתנדבים|להתנדב|התנדבויות')],
  ['chesed', W('חסד|חסדים|גמילות חסדים|ביקור חולים|קשישים|בודדים')],
  ['shmirat-halashon', /שמירת הלשון|לשון הרע/],
  ['kibud-horim', /כיבוד הורים|כבוד הורים/],
  // ws-schools: remote learning (lesson in Zoom, assignment, attendance)
  ['remote-learning', /זום|zoom|למידה מרחוק|למידה מקוונת|שיעור מקוון|שיעורים מקוונים|מטלה|מטלות|הגשת|הגשה|נוכחות|שיעור בזום|לימוד מרחוק/i],
]

const GROUP_WORDS: { word: string; plural: string[]; org?: OrgKind }[] = [
  { word: 'שבט', plural: ['שבטים', 'שבטי'], org: 'youth' },
  { word: 'כיתה', plural: ['כיתות', 'כתות'], org: 'school' },
  { word: 'בית ספר', plural: ['בתי ספר', 'בתי הספר'], org: 'community' },
  { word: 'סניף', plural: ['סניפים'], org: 'community' },
  { word: 'צוות', plural: ['צוותים'] },
  { word: 'פלוגה', plural: ['פלוגות'], org: 'youth' },
  { word: 'קבוצה', plural: ['קבוצות'] },
  { word: 'משפחה', plural: ['משפחות'], org: 'family' },
  { word: 'חברותא', plural: ['חברותות'] },
  { word: 'שכבה', plural: ['שכבות'], org: 'school' },
]

const FEM = ['כיתה', 'קבוצה', 'פלוגה', 'משפחה', 'חברותא', 'שכבה']
function prizeTitle(t: string, word: string | null): string {
  const m = /ל(שבט|כיתה|קבוצה|צוות|פלוגה|משפחה|שכבה)\s+ה?מנצח/.exec(t)
  const w = m?.[1] ?? word
  if (!w) return /מנצח|זוכה/.test(t) ? 'פרס למנצחים' : 'פרס'
  return `פרס ל${w} ${FEM.includes(w) ? 'המנצחת' : 'המנצח'}`
}

export function detectOccasion(t: string): Occasion {
  for (const [o, re] of OCCASION_RULES) if (has(t, re)) return o
  return 'none'
}

function detectAudience(t: string): Audience | null {
  if (/(ילדים צעירים|(?:^|\s)(?:ב|ל|ה)?גן(?![א-ת])|גנים|גננת|כיתות א|כיתה א(?![א-ת])|א'-ג'|א-ג(?![א-ת])|קטנים|פעוטות|ילדי הגן)/.test(t)) return 'kids'
  if (/(תיכון|ישיבה|ישיבת|אולפנה|בחורים|בחורות|(?:כיתה|כיתות|שכבה|שכבת)\s*(?:ט|י|י"א|י"ב|יא|יב)(?![א-ת])|(?:^|\s)י"[אב](?![א-ת]))/.test(t)) return 'teens'
  if (/(מבוגרים|הורים|קהילה|בית כנסת|בית הכנסת|כולל|שכונה|מתפללים|ותיקים)/.test(t)) return 'adults'
  if (/(משפחה|משפחות|משפחתי)/.test(t)) return 'family'
  if (/(נוער|חניכים|חניכות|סניף|שבט|שבטים|תנועה|בני עקיבא|אריאל|עזרא|צופים|מדריכים|ד'-ו'|ד-ו|כיתות ד|כיתה ה|כיתה ו|יסודי|בית ספר יסודי)/.test(t)) return 'youth'
  if (/ילדים|תלמידים/.test(t)) return 'youth'
  return null
}

function detectOrg(t: string): OrgKind | null {
  if (/(בית ספר|בית הספר|ביה"?ס|כיתה|כיתות|תלמידים|מורה|מורות|שכבה)/.test(t)) return 'school'
  if (/(סניף|שבט|שבטים|תנועה|תנועת|חניכים|מדריכים|בני עקיבא|אריאל|עזרא|צופים|ישיבה|אולפנה)/.test(t)) return 'youth'
  if (/(עמותה|עמותת|מתנדבים|ארגון)/.test(t)) return 'nonprofit'
  if (/(קהילה|קהילת|בית כנסת|שכונה|יישוב|מושב|קיבוץ)/.test(t)) return 'community'
  if (/(משפחה|משפחות|נכדים|בני הדודים)/.test(t)) return 'family'
  return null
}

function detectCompetition(t: string, groups: boolean): Competition | null {
  const none = /(בלי תחרות|ללא תחרות|לא תחרות|בלי להתחרות|יעד משותף|כולם יחד|כולנו יחד|ביחד ליעד|מטרה משותפת)/.test(t)
  if (none) return 'none'
  const personal = /(אישי|אישית|כל אחד לעצמו|טבלת מובילים|מקום אישי|מצטיין|מצטיינים)/.test(t)
  const vs = /(תחרות|מתחרים|מתחרות|להתחרות|נגד|בין ה?שבטים|בין ה?כיתות|בין ה?קבוצות|מנצח|המנצחת|המנצח|ניצחון)/.test(t)
  if (groups && vs && personal) return 'both'
  if (groups) return personal ? 'both' : 'group'
  if (personal || vs) return 'personal'
  return null
}

/** The manager's free text → Intent. `today` is YYYY-MM-DD (injected for tests). */
export function analyze(prompt: string, today: string): Intent {
  const raw = clip(prompt, 600)
  const t = norm(raw)
  const understood: string[] = []
  const occasion = detectOccasion(t)
  const topics: Topic[] = []
  for (const [topic, re] of TOPIC_RULES) if (has(t, re)) topics.push(topic)
  // ws-schools: in a remote-learning request "שיעור" means a school lesson, not Torah study (unless Torah words are there too)
  if (topics.includes('remote-learning') && topics.includes('torah') && !has(t, W('תורה|משניות|משנה|גמרא|חומש|הלכה|הלכות|פרשה|פרשת|חברותא|דף יומי'))) topics.splice(topics.indexOf('torah'), 1)
  if (topics.includes('remote-learning')) topics.unshift(...topics.splice(topics.indexOf('remote-learning'), 1))
  // "מעשים טובים" also matches chesed words; keep the order the manager used where both appear
  // Only a plural ("שבטים", "6 כיתות") makes a group structure; "חברה מהכיתה" is not a competition between classes.
  const gw = GROUP_WORDS.find((g) => g.plural.some((p) => has(t, W(p))))
  const groupWord = gw?.word ?? null
  let groupCount = gw ? (countBefore(t, gw.plural) ?? countAfter(t, gw.plural)) : null
  const genericCount = countBefore(t, ['קבוצות', 'צוותים'])
  if (!groupCount && genericCount) groupCount = genericCount
  // explicit names: "שבטים: אש, מים, רוח" / "קבוצות: א, ב, ג"
  let groupNames: string[] = []
  const list = /(?:שבטים|כיתות|בתי ספר|בתי הספר|סניפים|קבוצות|צוותים|משפחות)\s*:\s*([^.\n]+)/.exec(raw)
  if (list) {
    const names = list[1].split(/[,،]|\s+ו(?=\S)/).map((x) => clip(x, 40)).filter((x) => x && !/^\d+$/.test(x))
    if (names.length >= 2) { groupNames = names.slice(0, 40); groupCount = groupNames.length }
  }
  if (!groupNames.length && groupWord === 'כיתה') {
    // "כיתות ז עד י", "ז'-י'": the classes that were named, not the first letters
    const all = ['א', 'ב', 'ג', 'ד', 'ה', 'ו', 'ז', 'ח', 'ט', 'י', 'יא', 'יב'], one = `(י"?[אב]|[א-י])['׳]?`
    const m = new RegExp(`(?:כיתות|שכבות)\\s+${one}\\s*(?:עד|-|–)\\s*${one}(?![א-ת])`).exec(t), at = (x: string) => all.indexOf(x.replace(/"/g, ''))
    if (m && at(m[1]) >= 0 && at(m[2]) > at(m[1])) { groupNames = all.slice(at(m[1]), at(m[2]) + 1).map((x) => `כיתה ${x.length === 1 ? `${x}׳` : `${x[0]}״${x[1]}`}`); groupCount = groupNames.length }
  }
  const audience = detectAudience(t)
  const orgKind = (gw?.org === 'community' ? 'community' : null) ?? detectOrg(t) ?? gw?.org ?? null // several schools together are a city or a network, not one school
  const quietOcc = occasion === 'memorial' || occasion === 'sick' || occasion === 'emergency'
  // In a memorial / prayer-for-the-sick / emergency campaign, groups mean "who is taking part", not a race: no competition unless asked.
  const competition = quietOcc && !/(תחרות|מתחרים|להתחרות|מנצח)/.test(t) ? (/(אישי|טבלת מובילים)/.test(t) ? 'personal' : 'none') : detectCompetition(t, !!groupWord)
  let days = parseDays(t)
  let startDate = parseStart(t, today)
  if (occasion !== 'none' && /(כל ה?חג|כל ימי|לאורך החג|לחג כולו)/.test(t) && !days) {
    const w = holidayWindow(occasion, today); if (w) days = w.days
  }
  const levelsN = countBefore(t, ['דרגות', 'רמות', 'שלבים'])
  const features: Intent['features'] = {
    levels: levelsN ?? (/(דרגות|דרגה|רמות|שלבים|דירוג)/.test(t) ? 5 : null),
    boxes: /(תיבות|תיבה|קופסאות|קופסת) הפתעה|תיבות הפתעה|תיבת הפתעה/.test(t) ? (/כל דרגה שנייה|בכל דרגה שניה/.test(t) ? 'every-2' : /בכל דרגה/.test(t) ? 'every' : 'some') : null,
    dailyTasks: /(משימות? יומיות?|משימה יומית|אתגר יומי|אתגרים יומיים|כל יום משימה|משימה בכל יום|משימה לכל יום)/.test(t),
    dailySurprise: /(הפתעה בכל יום|הפתעה כל יום|הפתעה יומית|הפתעות יומיות)/.test(t),
    prize: /פרס|פרסים|זוכה|מנצח/.test(t) ? prizeTitle(t, gw?.word ?? null) : null,
    flyers: /(פלייר|פליירים|פלאייר|מודעה|מודעות|כרזה|כרזות|עיצוב)/.test(t),
    quiz: /(חידון|חידונים|חידות|שאלון)/.test(t),
    flash: /(משימת בזק|משימות בזק|בזק|ספרינט)/.test(t),
    doubleHour: /(שעת כפל|שעות כפל|כפל נקודות|ניקוד כפול|דאבל)/.test(t),
    messagesDaily: /(הודע(?:ה|ות) (?:לכל|בכל|כל) יום|הודעה יומית|הודעות יומיות|וואטסאפ|ווטסאפ|whatsapp)/i.test(t),
    certificate: /(תעודה|תעודות|תעודת)/.test(t),
    personalGoal: /(יעד אישי|מטרה אישית)/.test(t) ? true : null,
  }
  const approval = /(אישור ידני|באישור|המדריך מאשר|המורה מאשר|מאשרים כל|בדיקה של)/.test(t) ? 'manual' : /(אישור אוטומטי|בלי אישור|ללא אישור|אוטומטית)/.test(t) ? 'auto' : null
  const goalTarget = parseGoal(t)
  const nameM = /(?:שם|בשם|נקרא לו|קוראים לו)\s*[:"]\s*"?([^"\n.,]{3,40})"?/.exec(raw)
  const memorial = /(?:לזכר|לעילוי נשמת|לע"נ)\s+([^\n.,]{2,40})/.exec(raw)

  if (occasion !== 'none') understood.push(`חג/אירוע: ${OCC_LABEL[occasion]}`)
  if (audience) understood.push(`קהל: ${AUD_LABEL[audience]}`)
  if (groupWord) understood.push(`${groupCount ?? 'כמה'} ${gw!.plural[0]}`)
  if (days) understood.push(days === 1 ? 'יום אחד' : days === 7 ? 'שבוע' : `${days} ימים`)
  if (startDate) understood.push(`מתחילים ב-${startDate.split('-').reverse().join('.')}`)
  if (topics.length) understood.push(topics.map((x) => TOPIC_HE[x]).join(', '))
  if (competition) understood.push(COMP_HE[competition])
  for (const [on, label] of [[features.levels, 'דרגות'], [features.boxes, 'תיבות הפתעה'], [features.dailyTasks, 'משימות יומיות'], [features.dailySurprise, 'הפתעה יומית'], [features.prize, 'פרס'], [features.flyers, 'פליירים'], [features.quiz, 'חידון'], [features.flash, 'משימת בזק'], [features.doubleHour, 'שעת כפל'], [features.messagesDaily, 'הודעות יומיות'], [features.certificate, 'תעודות']] as const)
    if (on) understood.push(label)

  return {
    prompt: raw, occasion, audience, orgKind, topics, groupWord, groupCount, groupNames, competition, days, startDate, features, approval, goalTarget,
    name: nameM ? clip(nameM[1], 40) : null, memorialName: memorial ? clip(memorial[1], 40) : null, understood,
  }
}

export const OCC_LABEL: Record<Occasion, string> = { none: 'כללי', hanukkah: 'חנוכה', purim: 'פורים', pesach: 'פסח', omer: 'ספירת העומר', 'lag-baomer': 'ל"ג בעומר', shavuot: 'שבועות', elul: 'אלול', tishrei: 'חגי תשרי', 'tu-bishvat': 'ט"ו בשבט', summer: 'החופש הגדול', 'school-year': 'פתיחת שנה', memorial: 'הנצחה', sick: 'למען החולים', emergency: 'תקופת חירום', 'good-deeds-day': 'יום המעשים הטובים' }
export const AUD_LABEL: Record<Audience, string> = { kids: 'ילדים צעירים', youth: 'ילדים ונוער', teens: 'תיכון וישיבה', adults: 'מבוגרים וקהילה', family: 'משפחות', mixed: 'כל הגילאים' }
const TOPIC_HE: Record<Topic, string> = { torah: 'לימוד', prayer: 'תפילה', 'good-deeds': 'מעשים טובים', tehillim: 'תהילים', reading: 'קריאה', volunteering: 'התנדבות', chesed: 'חסד', 'shmirat-halashon': 'שמירת הלשון', 'kibud-horim': 'כיבוד הורים', holiday: 'החג', 'remote-learning': 'למידה מרחוק' }
const COMP_HE: Record<Competition, string> = { none: 'בלי תחרות, יעד משותף', group: 'תחרות בין קבוצות', personal: 'תחרות אישית', both: 'תחרות קבוצתית ואישית' }

/** At most three essential questions, only for what is materially missing. Each has a default, so nothing blocks. */
export function questionsFor(i: Intent, today: string): Question[] {
  const q: Question[] = []
  if (!i.audience && !i.orgKind) q.push({ id: 'audience', text: 'למי הקמפיין?', defaultValue: 'youth', options: [
    { label: 'ילדים צעירים (גן עד ג׳)', value: 'kids' }, { label: 'ילדים ונוער (ד׳ עד ח׳)', value: 'youth' }, { label: 'תיכון, ישיבה, אולפנה', value: 'teens' }, { label: 'מבוגרים וקהילה', value: 'adults' }] })
  if (!i.days && i.occasion === 'none') q.push({ id: 'days', text: 'כמה זמן?', defaultValue: '3', options: [
    { label: 'יום אחד', value: '1' }, { label: 'שלושה ימים', value: '3' }, { label: 'שבוע', value: '7' }, { label: 'חודש', value: '30' }] })
  if (!i.competition && !i.groupWord && i.occasion !== 'memorial' && i.occasion !== 'sick' && i.occasion !== 'emergency') q.push({ id: 'competition', text: 'איך זה יתנהל?', defaultValue: 'group', options: [
    { label: 'קבוצות מתחרות', value: 'group' }, { label: 'כל אחד לעצמו', value: 'personal' }, { label: 'יעד משותף, בלי תחרות', value: 'none' }] })
  if (!i.startDate && i.occasion !== 'none' && q.length < 3) {
    const w = holidayWindow(i.occasion, today)
    if (w && !w.ongoing && w.start > today) q.push({ id: 'start', text: `מתי מתחילים?`, defaultValue: w.start, options: [
      { label: `ב${w.label} (${w.start.split('-').reverse().join('.')})`, value: w.start }, { label: 'כבר היום', value: today }] })
  }
  return q.slice(0, 3)
}

/** Apply a chip answer to the intent. */
export function answer(i: Intent, id: Question['id'], value: string): Intent {
  if (id === 'audience') return { ...i, audience: value as Audience, orgKind: i.orgKind ?? (value === 'adults' ? 'community' : value === 'kids' ? 'school' : 'youth') }
  if (id === 'days') return { ...i, days: toNumber(value) ?? Number(value) }
  if (id === 'competition') return { ...i, competition: value as Competition, groupWord: value === 'group' && !i.groupWord ? 'קבוצה' : i.groupWord, groupCount: value === 'group' ? (i.groupCount ?? 3) : i.groupCount }
  if (id === 'start') return { ...i, startDate: value }
  return i
}
