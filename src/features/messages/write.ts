/**
 * WhatsApp messages for the organiser, written from the campaign that is already open in the dashboard: its tasks, groups, goal,
 * clock and approved numbers. No server call and no AI. Only true facts: what is missing is left out, never invented, and no
 * participant is ever named. Written the way an organiser writes in a group: one idea, short lines, one thing to do, the link.
 */
import type { Campaign, Report, Snapshot } from '../../domain/app'
import { CAMPAIGN_TZ, localDay } from '../../lib/localDay'

export type Moment = 'teaser' | 'launch' | 'today' | 'evening' | 'race' | 'group' | 'goal' | 'nudge' | 'double' | 'last' | 'quiz' | 'parents' | 'staff' | 'free' | 'results' | 'thanks'
export type Voice = 'warm' | 'lively' | 'formal'
export interface WriteOpts { voice: Voice; full: boolean; emoji: boolean; /** which wording: any number, it goes round */ take: number; /** the 'group' moment */ groupId?: string; /** the organiser's own words: the quiz's time, or the free message */ words?: string }
export interface Facts { c: Campaign; snap?: Snapshot | null; reports?: (Report[] & { total?: number; groupId?: string | null }) | null; url: (groupId?: string) => string; staffUrl: string; now: number }

export const MOMENT: Record<Moment, { t: string; d: string }> = {
  teaser: { t: 'מתחילים בקרוב', d: 'לפני הפתיחה' },
  launch: { t: 'יצאנו לדרך', d: 'הזמנה להצטרף' },
  today: { t: 'מה עושים היום', d: 'המשימות של היום' },
  evening: { t: 'סיכום היום', d: 'מה עשינו עד עכשיו' },
  race: { t: 'מצב התחרות', d: 'הקבוצות והפערים' },
  group: { t: 'לקבוצה אחת', d: 'איפה אתם עומדים' },
  goal: { t: 'הדרך ליעד', d: 'כמה עוד חסר' },
  nudge: { t: 'תזכורת קטנה', d: 'למי שעוד לא דיווח' },
  double: { t: 'שעת כפל', d: 'מתי זה שווה כפול' },
  last: { t: 'ממש לפני הסוף', d: 'כמה זמן נשאר' },
  quiz: { t: 'חידון', d: 'הזמנה לחידון חי' },
  parents: { t: 'להורים', d: 'הסבר קצר ורגוע' },
  staff: { t: 'לצוות', d: 'דיווחים שמחכים' },
  free: { t: 'במילים שלי', d: 'כתבו, ואנחנו נסדר' },
  results: { t: 'התוצאות', d: 'מה עשינו יחד' },
  thanks: { t: 'תודה', d: 'מילה טובה לסיום' },
}

const clean = (s: unknown, n = 90) => String(s ?? '').replace(/[*_~`<>\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n)
const num = (n: number) => Math.round(n).toLocaleString('he-IL')
const points = (n: number) => (n === 1 ? 'נקודה אחת' : `${num(n)} נקודות`)
const tasksDone = (n: number) => (n === 1 ? 'משימה אחת' : `${num(n)} משימות`)
/** A campaign in someone's memory or for a sick person: no jokes, no emoji, no race talk, whatever voice was picked. */
export const isQuiet = (c: Campaign) => /לעילוי נשמת|לע["״]נ|לזכר|לזכרו|לזכרה|ז["״]ל|הי["״]ד|לרפואת|רפואה שלמה|לרפואה|אזכרה/.test(`${c.name} ${c.description}`)
export const defaultVoice = (c: Campaign): Voice => (isQuiet(c) ? 'warm' : c.orgKind === 'youth' ? 'lively' : 'warm')

const HELLO: Record<Campaign['orgKind'], Record<Voice, string>> = {
  youth: { warm: 'חברים יקרים,', lively: 'חבר׳ה,', formal: 'שלום לכולם,' },
  school: { warm: 'תלמידים יקרים,', lively: 'תלמידים,', formal: 'שלום לכולם,' },
  community: { warm: 'חברים יקרים,', lively: 'חברים,', formal: 'שלום לכולם,' },
  nonprofit: { warm: 'חברים יקרים,', lively: 'חברים,', formal: 'שלום רב,' },
  family: { warm: 'משפחה יקרה,', lively: 'משפחה,', formal: 'שלום לכולם,' },
  other: { warm: 'חברים יקרים,', lively: 'חברים,', formal: 'שלום לכולם,' },
}

export const endsAt = (c: Campaign) => Date.parse(c.entitlement.expiresAt ?? '') || Date.parse(c.startsAt) + c.durationHours * 36e5
type Phase = 'before' | 'on' | 'over'
export function phaseOf(c: Campaign, now: number): Phase {
  if (c.state === 'results' || c.state === 'cancelled') return 'over'
  if (c.state !== 'active') return 'before'
  return now >= endsAt(c) ? 'over' : now < Date.parse(c.startsAt) ? 'before' : 'on'
}

const at = (t: number, now: number) => {
  const d = new Date(t), hm = d.toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit', timeZone: CAMPAIGN_TZ })
  const days = Math.round((Date.parse(localDay(t)) - Date.parse(localDay(now))) / 864e5)
  return days === 0 ? `היום ב-${hm}` : days === 1 ? `מחר ב-${hm}` : `ב${d.toLocaleDateString('he-IL', { weekday: 'long', timeZone: CAMPAIGN_TZ })}, ${d.toLocaleDateString('he-IL', { day: 'numeric', month: 'numeric', timeZone: CAMPAIGN_TZ })}, ב-${hm}`
}
/** "עוד יומיים", "עוד 5 שעות": rounded down, so it never promises time that is not there. */
export function leftHe(ms: number): string {
  const m = Math.floor(ms / 6e4), h = Math.floor(m / 60), d = Math.floor(h / 24)
  if (d >= 2) return d === 2 ? 'יומיים' : `${d} ימים`
  if (h >= 1) return h === 1 ? 'שעה' : h === 2 ? 'שעתיים' : `${h} שעות`
  return m >= 2 ? `${m} דקות` : 'רגע'
}

/** Everything a message may say, computed once. A number that is not surely right is null and the message goes on without it. */
export function read(f: Facts) {
  const { c, snap: s, reports, now } = f
  const day = localDay(now)
  const today = reports?.filter((r) => localDay(r.createdAt) === day) ?? []
  // the list holds only the latest reports: when all of it is from today there may be more, so no number
  const cut = !!reports && (reports.total ?? reports.length) > reports.length && today.length === reports.length
  const ranked = c.groups.map((g) => ({ id: g.id, name: clean(g.name, 40), points: s?.groups.find((x) => x.id === g.id)?.points ?? 0 })).sort((a, b) => b.points - a.points)
  const open = c.tasks.filter((t) => t.active && (!t.scheduledFrom || Date.parse(t.scheduledFrom) <= now) && (!t.availableUntil || Date.parse(t.availableUntil) > now))
  const value = s ? s.goalValue ?? s.approvedReports : null
  const dh = c.doubleHour && Date.parse(c.doubleHour.endsAt) > now ? { from: Date.parse(c.doubleHour.startsAt), to: Date.parse(c.doubleHour.endsAt) } : null
  return {
    name: clean(c.name), about: clean(c.description, 220), phase: phaseOf(c, now), left: endsAt(c) - now, quiet: isQuiet(c),
    racing: (c.competition === 'group' || c.competition === 'both') && c.groups.length > 1, ranked, scored: ranked.some((g) => g.points > 0), open,
    goal: c.goal && c.goal.target > 0 && value !== null ? { label: clean(c.goal.label, 40), target: c.goal.target, value, missing: Math.max(0, c.goal.target - value), pct: Math.floor((value / c.goal.target) * 100) } : null,
    todayApproved: reports && !cut ? today.filter((r) => r.status === 'approved').length : null,
    waiting: reports ? reports.filter((r) => r.status === 'pending').length : null, dh,
    people: s?.participants ?? null, total: s?.approvedReports ?? null, points: s?.approvedPoints ?? null,
  }
}

/** The moments that make sense now, the best one first, and why it is the best one. */
export function moments(f: Facts): { list: Moment[]; why: string } {
  const r = read(f), hour = Number(new Date(f.now).toLocaleTimeString('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone: CAMPAIGN_TZ }))
  if (r.phase === 'before') return { list: ['teaser', ...(minors(f.c) ? ['parents' as const] : []), 'free'], why: 'הקמפיין עוד לא התחיל' }
  if (r.phase === 'over') return { list: ['results', 'thanks', 'free'], why: 'הקמפיין הסתיים' }
  const all: Moment[] = ['launch', 'today', 'evening', ...(r.racing ? ['race' as const] : []), ...(f.c.groups.length > 1 ? ['group' as const] : []), ...(r.goal ? ['goal' as const] : []), 'nudge', ...(r.dh ? ['double' as const] : []), 'last', 'quiz', ...(minors(f.c) ? ['parents' as const] : []), 'staff', 'free']
  const pick = (): [Moment, string] => {
    if (r.dh && r.dh.from - f.now < 3 * 36e5) return ['double', r.dh.from <= f.now ? 'שעת הכפל פועלת עכשיו' : 'שעת הכפל מתקרבת']
    if (r.left < 864e5) return ['last', `נשארו פחות מ-24 שעות`]
    if (r.people !== null && r.people < 3) return ['launch', 'עוד כמעט אף אחד לא הצטרף']
    if (hour < 12) return ['today', 'בוקר: זה הזמן לספר מה עושים היום']
    if (hour >= 18 && (r.todayApproved ?? 0) > 0) return ['evening', 'ערב, ויש מה לספר על היום']
    if (r.goal && r.goal.pct >= 70 && r.goal.pct < 100) return ['goal', `כבר ${r.goal.pct}% מהיעד`]
    if (r.racing && r.scored) return ['race', 'הטבלה כבר זזה']
    return ['nudge', 'תזכורת קטנה מחזירה את כולם']
  }
  const [first, why] = pick()
  return { list: [first, ...all.filter((x) => x !== first)], why }
}
const minors = (c: Campaign) => c.orgKind === 'youth' || c.orgKind === 'school'

/** Writes one message. `take` moves to another wording of the same message. */
export function write(f: Facts, m: Moment, o: WriteOpts): string {
  const { c, now } = f, r = read(f)
  const voice: Voice = r.quiet && o.voice === 'lively' ? 'warm' : o.voice
  const em = o.emoji && !r.quiet
  const e = (s: string) => (em ? `${s} ` : '')
  const say = (x: Record<Voice, string[]>) => { const l = x[voice]; return l[((o.take % l.length) + l.length) % l.length] }
  const hello = HELLO[c.orgKind][voice]
  const ex = (s: string) => (r.quiet || voice === 'formal' ? s.replace(/!/g, '.') : s)
  const task = (t: Campaign['tasks'][number]) => `${em ? '✅' : '•'} ${clean(t.title, 60)}: ${points(t.points)}`
  const pickTasks = (n: number) => [...r.open].sort((a, b) => Number(!!b.special) - Number(!!a.special) || Number(b.repeat === 'daily') - Number(a.repeat === 'daily')).slice(0, n).map(task).join('\n')
  const goalLine = r.goal ? (r.goal.missing > 0 ? `היעד שלנו: ${num(r.goal.target)} ${r.goal.label}. עשינו כבר ${num(r.goal.value)}, נשארו ${num(r.goal.missing)}.` : `הגענו ליעד: ${num(r.goal.value)} ${r.goal.label} מתוך ${num(r.goal.target)}.`) : ''
  // the same points, the same place
  const medal = (i: number) => (em ? ['🥇', '🥈', '🥉'][i] ?? `${i + 1}.` : `${i + 1}.`)
  const table = (n: number) => r.ranked.slice(0, n).map((g) => `${medal(r.ranked.findIndex((x) => x.points === g.points))} ${g.name}: ${points(g.points)}`).join('\n')
  const gap = r.ranked.length > 1 ? r.ranked[0].points - r.ranked[1].points : 0
  const gapLine = !r.scored ? '' : gap === 0 ? `שוויון בראש בין ${r.ranked[0].name} לבין ${r.ranked[1].name}. ` + ex('דיווח אחד מכריע!') : `בין המקום הראשון לשני: ${points(gap)}.`
  const go = (words: string, group?: string) => `${e('👇')}${words}\n${f.url(group)}`
  const out: (string | false)[] = []
  const title = (s: string, icon = '') => out.push(`*${s}*${em && icon ? ` ${icon}` : ''}`)

  switch (m) {
    case 'teaser': {
      const t0 = Date.parse(c.startsAt), known = t0 > now
      title(r.name, '✨')
      out.push(say({ warm: [`${hello}\nעוד מעט מתחילים משהו טוב יחד.`, `${hello}\nיש לנו משהו יפה בדרך, ואנחנו רוצים אתכם שם.`, `${hello}\nשומרים לכם מקום.`], lively: [`${hello} משהו גדול מתחיל. תתכוננו!`, `${hello} עוד רגע יוצאים לדרך. מי בפנים?`, `${hello} שריינו מקום, זה מתחיל ממש בקרוב!`], formal: [`${hello}\nאנו שמחים לעדכן על קמפיין חדש שייפתח בקרוב.`, `${hello}\nבקרוב ייפתח קמפיין משותף, וכולם מוזמנים להשתתף.`] }))
      if (o.full && r.about) out.push(r.about)
      if (known) out.push(`${e('🗓️')}מתחילים ${at(t0, now)}.`)
      out.push(go('שמרו את הקישור, משם מצטרפים:'))
      break
    }
    case 'launch':
      title(ex(say({ warm: [`${r.name}: מתחילים`, `${r.name} יצא לדרך`, `אתם מוזמנים: ${r.name}`], lively: [`${r.name} יוצא לדרך!`, `התחלנו! ${r.name}`, `${r.name}: זה קורה עכשיו!`], formal: [`${r.name}: הקמפיין נפתח`, `הזמנה להשתתף: ${r.name}`] })), '🚀')
      out.push(r.about && o.full ? `${hello}\n${r.about}` : `${hello}\n${say({ warm: ['כל אחד מוסיף את החלק שלו, ויחד זה נהיה גדול.', 'בחרו משימה אחת, תעשו אותה, וספרו לנו.'], lively: ['בוחרים משימה, עושים, מדווחים. פשוט ככה!', 'כל משימה נחשבת. מי ראשון?'], formal: ['כל אחד מוזמן לבחור משימה, לבצע אותה ולדווח.', 'ההשתתפות פתוחה לכולם.'] })}`)
      if (r.open.length) out.push(`${o.full ? 'אפשר להתחיל מאחת מאלה:' : 'למשל:'}\n${pickTasks(o.full ? 4 : 2)}`)
      if (o.full && r.racing) out.push(`כל נקודה נזקפת לקבוצה שלכם: ${r.ranked.slice(0, 6).map((g) => g.name).join(', ')}${r.ranked.length > 6 ? ' ועוד' : ''}.`)
      if (o.full && r.goal) out.push(`${e('🎯')}היעד המשותף: ${num(r.goal.target)} ${r.goal.label}.`)
      out.push(go('נכנסים, כותבים שם ומתחילים. בלי להוריד אפליקציה:'))
      break
    case 'today':
      title(say({ warm: ['מה עושים היום?', 'היום ב' + r.name, 'משימה אחת להיום'], lively: ['מה עושים היום?', 'יום חדש, נקודות חדשות', 'אז מה היום?'], formal: ['המשימות להיום', `${r.name}: המשימות של היום`] }), '☀️')
      out.push(say({ warm: [`${hello}\nמספיקה משימה אחת כדי להיות חלק.`, `${hello}\nמצאו רגע אחד היום למשהו טוב.`, `${hello}\nבחרו את מה שמתאים לכם היום.`], lively: [`${hello} בוחרים אחת ויוצאים לדרך!`, `${hello} מי פותח את היום?`, `${hello} חמש דקות, משימה אחת, קדימה!`], formal: [`${hello}\nאלה המשימות שפתוחות היום.`, `${hello}\nמוזמנים לבחור משימה ולדווח עליה.`] }))
      if (r.open.length) out.push(pickTasks(o.full ? 5 : 3))
      if (o.full && goalLine) out.push(goalLine)
      out.push(go('עשיתם? מדווחים כאן:'))
      break
    case 'evening': {
      const n = r.todayApproved
      title(ex(say({ warm: ['איזה יום היה לנו', 'סיכום היום שלנו', 'לפני שהולכים לישון'], lively: ['איזה יום!', 'תראו מה עשיתם היום!', 'סוגרים יום חזק!'], formal: [`${r.name}: סיכום היום`, 'סיכום יומי'] })), '🌙')
      if (n) out.push(ex(say({ warm: [`${hello}\nהיום עשינו יחד ${tasksDone(n)}. תודה לכל אחד.`, `${hello}\n${tasksDone(n)} ביום אחד. זה שלכם.`], lively: [`${hello} ${tasksDone(n)} ביום אחד. אתם אלופים!`, `${hello} היום לבד: ${tasksDone(n)}. איזה כוח!`], formal: [`${hello}\nהיום אושרו ${tasksDone(n)}.`, `${hello}\nבמהלך היום אושרו ${tasksDone(n)}. תודה לכל המשתתפים.`] })))
      else if (r.total) out.push(`${hello}\nעד עכשיו עשינו יחד ${tasksDone(r.total)}.`)
      else out.push(`${hello}\nהיום עוד לא נסגר. אפשר להספיק משימה אחת ולדווח.`)
      if (r.racing && r.scored && !r.quiet) out.push(o.full ? `${table(3)}\n${gapLine}` : gap ? `בראש הטבלה: ${r.ranked[0].name}, ${points(r.ranked[0].points)}.` : gapLine)
      if (goalLine && (o.full || !r.racing)) out.push(goalLine)
      out.push(go(say({ warm: ['שכחתם לדווח? עוד אפשר:', 'עשיתם משהו היום? ספרו לנו:'], lively: ['שכחתם לדווח? יש עוד זמן:', 'מי עוד לא דיווח?'], formal: ['לדיווח על משימות מהיום:'] })))
      break
    }
    case 'race':
      title(ex(say({ warm: ['ככה נראית הטבלה', 'מצב הקבוצות'], lively: ['הטבלה חמה!', 'מי מוביל עכשיו?', 'זה צמוד!'].filter((_, i) => i < 2 || (r.scored && gap > 0 && gap <= r.ranked[0].points * .1)), formal: ['מצב הקבוצות', `${r.name}: עדכון ניקוד`] })), '🏆')
      if (r.scored) { out.push(table(o.full ? 6 : 3)); out.push(gapLine) } else out.push(`${hello}\nהטבלה עוד ריקה. הדיווח הראשון שיאושר פותח את התחרות.`)
      out.push(say({ warm: ['כל משימה מקדמת את הקבוצה כולה.', 'עוד משימה אחת מכל אחד, והכול יכול להשתנות.'], lively: ['משימה אחת מכל אחד, והטבלה מתהפכת.', 'עוד לא נגמר כלום. קדימה!'], formal: ['הניקוד כולל דיווחים שאושרו בלבד.', 'הטבלה מתעדכנת אחרי כל אישור.'] }))
      if (o.full && r.left > 0) out.push(`${e('⏳')}נשארו ${leftHe(r.left)}.`.replace('נשארו שעה.', 'נשארה שעה.').replace('נשארו רגע.', 'זה הרגע האחרון.'))
      out.push(go('מדווחים כאן:'))
      break
    case 'group': {
      const i = Math.max(0, r.ranked.findIndex((g) => g.id === o.groupId)), g = r.ranked[i]
      if (!g) return ''
      const above = r.ranked[i - 1], below = r.ranked[i + 1]
      title(`${g.name}, זה בשבילכם`, '💪')
      if (!r.scored || !r.racing || r.quiet) out.push(g.points > 0 ? `יש לכם כבר ${points(g.points)}.` : 'עוד לא דיווחתם, וזה הרגע להתחיל.')
      else if (i === 0 && below && g.points === below.points) out.push(`אתם בראש, בשוויון עם ${below.name}: ${points(g.points)}. ${ex('דיווח אחד מכריע!')}`)
      else if (i === 0) out.push(ex(say({ warm: [`אתם במקום הראשון עם ${points(g.points)}. כל הכבוד.`], lively: [`מקום ראשון עם ${points(g.points)}. לא עוצרים עכשיו!`], formal: [`הקבוצה במקום הראשון עם ${points(g.points)}.`] })) + (below ? ` אחריכם: ${below.name}, במרחק ${points(g.points - below.points)}.` : ''))
      else out.push(above.points === g.points ? `יש לכם ${points(g.points)}, בשוויון עם ${above.name}. ${ex('דיווח אחד ואתם מעליהם!')}` : `יש לכם ${points(g.points)}, ורק ${points(above.points - g.points)} מפרידות ביניכם לבין ${above.name}.`.replace('נקודה אחת מפרידות', 'נקודה אחת מפרידה'))
      if (r.open.length) out.push(`${o.full ? 'מה אפשר לעשות עוד היום:' : 'למשל:'}\n${pickTasks(o.full ? 4 : 2)}`)
      out.push(go('הקישור של הקבוצה שלכם:', g.id))
      break
    }
    case 'goal': {
      const g = r.goal
      if (!g) return ''
      title(ex(g.missing === 0 ? say({ warm: ['הגענו ליעד', 'עשינו את זה'], lively: ['הגענו ליעד!', 'עשינו את זה!'], formal: ['היעד הושג'] }) : g.pct >= 70 ? say({ warm: ['כמעט שם', 'היעד כבר קרוב'], lively: ['כמעט שם!', 'זה ממש קרוב!'], formal: ['התקדמות ליעד'] }) : say({ warm: ['הדרך ליעד', 'צעד אחר צעד'], lively: ['קדימה ליעד!', 'יש לנו יעד!'], formal: ['התקדמות ליעד'] })), '🎯')
      if (g.missing === 0) { out.push(`${hello}\n${num(g.value)} ${g.label}, מתוך יעד של ${num(g.target)}. זה קרה בזכות כל אחד מכם.`); if (c.goal?.bonus && c.goal.bonus > g.value) out.push(`יש עוד יעד אחד בדרך: ${num(c.goal.bonus)}.`) }
      else {
        const filled = Math.max(0, Math.min(10, Math.floor(g.pct / 10)))
        out.push(`${em ? `${'🟩'.repeat(filled)}${'⬜'.repeat(10 - filled)} ${g.pct}%\n` : ''}עשינו ${num(g.value)} ${g.label} מתוך ${num(g.target)}. נשארו ${num(g.missing)}.`)
        const each = r.people ? Math.ceil(g.missing / r.people) : 0
        if (each > 0 && each <= 20) out.push(each === 1 ? 'אם כל אחד יוסיף עוד אחד, אנחנו שם.' : `אם כל אחד יוסיף עוד ${num(each)}, אנחנו שם.`)
      }
      if (o.full && r.left > 0 && g.missing > 0) out.push(`הקמפיין נסגר ${at(now + r.left, now)}.`)
      out.push(go(g.missing === 0 ? 'אפשר להמשיך ולהוסיף:' : 'מוסיפים כאן:'))
      break
    }
    case 'nudge':
      title(say({ warm: ['רגע אחד, ואתם בפנים', 'שמרנו לכם מקום', 'תזכורת קטנה'], lively: ['מי עוד לא דיווח?', 'חסרים לנו כמה אנשים!', 'רק משימה אחת'], formal: [`תזכורת: ${r.name}`, 'תזכורת לדיווח'] }), '👋')
      out.push(say({ warm: [`${hello}\nמי שעוד לא הספיק, הכול בסדר. משימה אחת קטנה היום, וזהו.`, `${hello}\nעשיתם משהו טוב ושכחתם לכתוב? לוקח חצי דקה.`, `${hello}\nלא צריך הרבה. בחרו דבר אחד שנוח לכם.`], lively: [`${hello} עשיתם ולא דיווחתם? זה לא נספר לבד!`, `${hello} חצי דקה, משימה אחת, ואתם על הלוח.`, `${hello} בלי הספקתי-לא-הספקתי. משימה אחת וזהו.`], formal: [`${hello}\nמי שביצע משימה וטרם דיווח, מוזמן לעשות זאת עכשיו.`, `${hello}\nאפשר עדיין להצטרף ולדווח.`] }))
      if (r.open.length) out.push(`${o.full ? 'כמה רעיונות קלים:' : 'רעיון להתחלה:'}\n${[...r.open].sort((a, b) => a.points - b.points).slice(0, o.full ? 3 : 1).map(task).join('\n')}`)
      out.push(go('לכניסה ולדיווח:'))
      break
    case 'double': {
      if (!r.dh) return ''
      const live = r.dh.from <= now, till = new Date(r.dh.to).toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit', timeZone: CAMPAIGN_TZ })
      title(ex(live ? 'שעת כפל, עכשיו!' : 'שעת כפל בדרך!'), '⚡')
      out.push(live ? `עד ${till} כל דיווח שווה כפול.` : `${at(r.dh.from, now)} מתחילה שעת כפל, עד ${till}. כל דיווח שנשלח בזמן הזה שווה כפול.`)
      out.push(say({ warm: ['זה זמן טוב למשימה שדחיתם.', 'נצלו את הזמן, ותזכירו לחברים.'], lively: ['ספרו לכל הקבוצה, אל תפספסו!', 'זה הזמן לקפוץ בטבלה!'].slice(0, r.racing ? 2 : 1), formal: ['הנקודות נספרות אחרי אישור הדיווח.'] }))
      if (o.full && r.open.length) out.push(pickTasks(3))
      out.push(go('מדווחים כאן:'))
      break
    }
    case 'last': {
      const l = leftHe(r.left), close = r.left < 864e5
      title(ex(close ? say({ warm: ['אלה השעות האחרונות', 'רגע לפני שמסיימים'], lively: ['ישורת אחרונה!', 'זה הזמן!'], formal: ['הקמפיין עומד להסתיים'] }) : `עוד ${l} לסיום`), '⏳')
      out.push(`${hello}\n${r.name} נסגר ${at(now + r.left, now)}${close ? `, בעוד ${l}` : ''}.`)
      if (r.racing && r.scored && !r.quiet) out.push(gapLine)
      else if (goalLine) out.push(goalLine)
      if (o.full && r.open.length) out.push(`עוד אפשר להספיק:\n${pickTasks(3)}`)
      out.push(say({ warm: ['עשיתם ועוד לא דיווחתם? זה הזמן.', 'מה שלא מדווח, לא נספר. חבל לאבד.'], lively: ['כל דיווח נספר עד הרגע האחרון!', 'מי נותן את הדחיפה האחרונה?'], formal: ['אחרי הסגירה לא ניתן לדווח.'] }))
      out.push(go(close ? 'הדיווח האחרון שלכם:' : 'מדווחים כאן:'))
      break
    }
    case 'quiz': {
      const when = clean(o.words, 60)
      title(ex(say({ warm: ['חידון משותף', 'נפגשים לחידון'], lively: ['מי יודע הכי טוב?', 'חידון חי, כולם יחד!'], formal: ['הזמנה לחידון'] })), '🧠')
      out.push(`${hello}\n${when ? `${when} עושים חידון חי.` : 'בקרוב עושים חידון חי.'} משתתפים מהטלפון, כל אחד מהמקום שלו, ורואים את התוצאות מיד.`)
      if (o.full) out.push(`לא צריך להתכונן ולא צריך להוריד כלום. ${r.quiet ? '' : 'עונים נכון ומהר, וצוברים נקודות.'}`.trim())
      out.push(go('נכנסים מכאן כמה דקות לפני:'))
      break
    }
    case 'parents':
      title(r.name, '')
      out.push(`הורים יקרים,\n${r.phase === 'before' ? 'בימים הקרובים נצא' : 'יצאנו'} לקמפיין של מעשים טובים, והילדים מוזמנים להשתתף.`)
      if (o.full && r.about) out.push(r.about)
      if (r.open.length) out.push(`דוגמאות למשימות: ${r.open.slice(0, 3).map((t) => clean(t.title, 60)).join(', ')}.`)
      out.push(`${o.full ? 'איך זה עובד: הילד נכנס לקישור, כותב שם, ומדווח על מה שעשה. ' : ''}אין צורך בטלפון של הילד, במייל או בסיסמה, ואפשר לדווח יחד מהמכשיר שלכם.`)
      out.push(say({ warm: ['מילה טובה מכם עושה הכול. תודה!', 'תודה שאתם שותפים.'], lively: ['מילה טובה מכם עושה הכול. תודה!'], formal: ['תודה על שיתוף הפעולה.'] }))
      out.push(go('הקישור לקמפיין:'))
      break
    case 'staff': {
      const n = r.waiting ?? 0
      title(ex(n ? (n === 1 ? 'דיווח אחד מחכה לאישור' : `${num(n)} דיווחים מחכים לאישור`) : 'צוות, עדכון קצר'), '📋')
      out.push(n ? say({ warm: ['צוות יקר,\nהילדים כבר עשו את שלהם ומחכים לראות את הנקודות. כמה דקות של אישורים עושות להם את היום.', 'צוות יקר,\nמי יכול לעבור עכשיו על הדיווחים של הקבוצה שלו?'].map((x) => (minors(c) ? x : x.replace('הילדים', 'המשתתפים').replace('להם את היום', 'את ההבדל'))), lively: ['צוות, מי לוקח את זה? חמש דקות וזה מאחורינו.', 'צוות, בואו נרוקן את התור!'], formal: ['לצוות שלום,\nנבקש לעבור על הדיווחים הממתינים ולאשר.'] }) : 'אין דיווחים שמחכים לאישור. תודה על העבודה!')
      if (o.full) out.push('כדאי לעודד היום את מי שעוד לא דיווח, בהודעה אישית קצרה.')
      out.push(`${e('👇')}למסך הצוות:\n${f.staffUrl}`)
      break
    }
    case 'free': {
      const w = String(o.words ?? '').replace(/[\u0000-\u0009\u000b-\u001f\u202a-\u202e\u2066-\u2069]/g, '').trim().slice(0, 1200)
      title(r.name, '📣')
      out.push(w ? `${hello}\n${w}` : `${hello}\n…`)
      out.push(go(r.phase === 'over' ? 'לדף הקמפיין:' : 'לכניסה לקמפיין:'))
      break
    }
    case 'results':
      title(ex(say({ warm: [`${r.name}: ככה סיימנו`, 'תראו מה עשינו יחד'], lively: ['תראו מה עשיתם!', `סיימנו! ${r.name}`], formal: [`${r.name}: סיכום`] })), '🏁')
      if (r.total) out.push(`${hello}\n${r.people && r.people > 1 ? `${num(r.people)} משתתפים, ` : ''}${tasksDone(r.total)}${r.points ? `, ${points(r.points)}` : ''}.`)
      else out.push(`${hello}\nהקמפיין הסתיים.`)
      if (r.goal) out.push(r.goal.missing === 0 ? `${e('🎯')}היעד הושג: ${num(r.goal.value)} ${r.goal.label} מתוך ${num(r.goal.target)}.` : `${e('🎯')}${num(r.goal.value)} ${r.goal.label} מתוך יעד של ${num(r.goal.target)}.`)
      if (r.racing && r.scored && !r.quiet) out.push(`${table(o.full ? 6 : 3)}${gap === 0 ? '\nשוויון במקום הראשון.' : ''}`)
      if (r.waiting) out.push('יש עוד דיווחים בבדיקה, ולכן המספרים עוד יכולים להשתנות.')
      out.push(say({ warm: ['תודה לכל אחד ואחת. זה שלכם.', 'כל מעשה כאן נעשה בידי מישהו מכם. תודה.'], lively: ['כל הכבוד לכולם!', 'איזה כיף היה. תודה!'], formal: ['תודה לכל המשתתפים ולצוות.'] }))
      out.push(go('דף התוצאות והתעודות:'))
      break
    case 'thanks':
      title(ex(say({ warm: ['תודה', 'תודה מכל הלב'], lively: ['תודה לכולם!', 'אלופים!'], formal: ['תודה על ההשתתפות'] })), '❤️')
      out.push(hello + '\n' + say({
        warm: [`${r.name} הסתיים, והמעשים שלכם נשארים.`, `תודה על הזמן ועל הלב שהבאתם ל${r.name}.`],
        lively: [`${r.name} הסתיים, ובזכותכם היה מיוחד!`, 'כל מי שלקח חלק עשה כאן משהו אמיתי!'],
        formal: [`${r.name} הסתיים. תודה לכל מי שהשתתף ולכל מי שעזר.`],
      }))
      if (r.total) out.push(`${tasksDone(r.total)} שלא היו קורות בלעדיכם.`.replace('משימה אחת שלא היו קורות', 'משימה אחת שלא הייתה קורית'))
      if (o.full) out.push('תודה מיוחדת לצוות שליווה, עודד ואישר.')
      out.push(go('כל אחד יכול להוריד את התעודה שלו:'))
      break
  }
  return out.filter((x): x is string => !!x).join('\n\n')
}
