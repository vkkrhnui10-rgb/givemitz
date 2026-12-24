/**
 * Smart campaign generator: Hebrew prompts → structured drafts (rules provider, zero AI), follow-up edits.
 * Every draft must pass the real wizard/server schema (validate). `today` is fixed so dates are deterministic.
 */
import { describe, expect, it } from 'vitest'
import { analyze, questionsFor } from '../src/features/generator/analyze'
import { buildBlueprint } from '../src/features/generator/build'
import { refine, FOLLOW_UPS } from '../src/features/generator/refine'
import { validate } from '../src/features/generator/validate'
import { holidayWindow } from '../src/features/generator/calendar'
import { countBefore, parseDays, parseStart, toNumber } from '../src/features/generator/hebrew'
import type { Blueprint } from '../src/features/generator/types'

const TODAY = '2026-11-20'
const OWNER = 'מבצע חנוכה לסניף לשבוע, שישה שבטים, תחרות ביניהם על לימוד תורה, תפילה ומעשים טובים, משימות יומיות, דרגות, תיבות הפתעה, פרס לשבט המנצח, הפתעה בכל יום ופליירים'
const gen = (p: string, today = TODAY) => { const i = analyze(p, today); return { i, b: buildBlueprint(i, today), q: questionsFor(i, today) } }
const ok = (b: Blueprint) => { const v = validate(b); expect(v.errors).toEqual([]); return v }
const titles = (b: Blueprint) => b.tasks.map((t) => t.title)

describe('Hebrew helpers', () => {
  it('numbers, counts, durations and dates', () => {
    expect(toNumber('שישה')).toBe(6); expect(toNumber('ושלוש')).toBe(3); expect(toNumber('12')).toBe(12); expect(toNumber('אחת עשרה')).toBe(11)
    expect(countBefore('תחרות בין שישה שבטים', ['שבטים'])).toBe(6)
    expect(countBefore('ל-4 כיתות', ['כיתות'])).toBe(4)
    expect(countBefore('עשרים קבוצות', ['קבוצות'])).toBe(20)
    expect(parseDays('לשבוע')).toBe(7); expect(parseDays('שבועיים של לימוד')).toBe(14); expect(parseDays('יומיים')).toBe(2)
    expect(parseDays('קמפיין של שמונה ימים')).toBe(8); expect(parseDays('לחודש')).toBe(30); expect(parseDays('ראש חודש')).toBeNull()
    expect(parseStart('מתחילים מחר', TODAY)).toBe('2026-11-21')
    expect(parseStart('מ-20.12', TODAY)).toBe('2026-12-20')
    expect(parseStart('מ-3/1', TODAY)).toBe('2027-01-03')
    expect(parseStart('ביום ראשון', TODAY)).toBe('2026-11-22')
  })
  it('the Hebrew calendar comes from Intl (no tables): Hanukkah, Purim in a leap year, Pesach', () => {
    expect(holidayWindow('hanukkah', TODAY)).toMatchObject({ start: '2026-12-05', days: 8, ongoing: false })
    expect(holidayWindow('hanukkah', '2026-12-08')).toMatchObject({ start: '2026-12-08', days: 5, ongoing: true })
    expect(holidayWindow('purim', TODAY)?.start).toBe('2027-03-23')
    expect(holidayWindow('pesach', TODAY)?.start).toBe('2027-04-22')
  })
})

describe('the owner example', () => {
  const { i, b, q } = gen(OWNER)
  it('understands every part of the request', () => {
    expect(i).toMatchObject({ occasion: 'hanukkah', groupWord: 'שבט', groupCount: 6, days: 7, competition: 'group', orgKind: 'youth', audience: 'youth' })
    expect(i.topics).toEqual(expect.arrayContaining(['torah', 'prayer', 'good-deeds']))
    expect(i.features).toMatchObject({ dailyTasks: true, dailySurprise: true, flyers: true, boxes: 'some', levels: 5 })
    expect(i.features.prize).toBe('פרס לשבט המנצח')
    expect(q.map((x) => x.id)).toEqual(['start'])
  })
  it('proposes an almost-ready campaign that passes the wizard schema', () => {
    ok(b)
    expect(b.groups.map((g) => g.name)).toEqual(['שבט מתתיהו', 'שבט יהודה', 'שבט שמעון', 'שבט יוחנן', 'שבט אלעזר', 'שבט יונתן'])
    expect(b.startDate).toBe('2026-12-05')
    expect(b.days).toBe(7)
    expect(titles(b)).toEqual(expect.arrayContaining(['הדלקת נרות עם המשפחה', 'האתגר של היום', 'משימה של כל השבט יחד']))
    expect(b.tasks.length).toBeLessThanOrEqual(12)
    expect(b.levels).toHaveLength(5)
    expect(b.boxes?.items.length).toBeGreaterThan(0)
    expect(b.boxes?.items.every((x) => x.level >= 1 && x.level < b.levels.length)).toBe(true)
    expect(b.prizes[0].title).toBe('פרס לשבט המנצח')
    expect(b.daily).toHaveLength(7)
    expect(b.daily.every((d) => d.surprise)).toBe(true)
    expect(b.messages.daily).toHaveLength(7)
    expect(b.flyers.map((f) => f.kind)).toEqual(['opening', 'mid', 'closing'])
    expect(b.modules.dailyChallenge).toBe(true)
    expect(b.rules).toContain('אין בהן הגרלה')
    expect(b.notes.join(' ')).toContain('בלי בינה מלאכותית')
    expect(b.notes.join(' ')).toContain('3 הימים הראשונים')
  })
  it('texts are plain (no links, no markup) and never gendered toward participants', () => {
    const all = JSON.stringify(b)
    expect(all).not.toMatch(/https?:|<|>/)
    expect(b.messages.opening).toContain('[קישור לקמפיין]')
  })
})

const CASES: [string, (b: Blueprint, i: ReturnType<typeof analyze>) => void][] = [
  ['מבצע תהילים לכל הקהילה לשבוע בלי תחרות', (b, i) => { expect(i.topics).toContain('tehillim'); expect(b.competition).toBe('none'); expect(b.days).toBe(7); expect(b.orgKind).toBe('community'); expect(b.groups).toEqual([]) }],
  ['תחרות בין 4 כיתות בבית הספר על קריאה', (b) => { expect(b.groupWord).toBe('כיתה'); expect(b.groups).toHaveLength(4); expect(b.orgKind).toBe('school'); expect(titles(b).join()).toContain('קריאה') }],
  ['יום המעשים הטובים בבית ספר יסודי', (b) => { expect(b.occasion).toBe('good-deeds-day'); expect(b.days).toBe(1); expect(b.theme).toBe('goodday') }],
  ['מבצע פורים לשלושה ימים, חידון ופרס לכיתה המנצחת', (b) => { expect(b.occasion).toBe('purim'); expect(b.days).toBe(3); const q = b.tasks.find((t) => t.quiz)!; expect(q.quiz!.correct).toBe('שושן'); expect(q.quiz!.options).toContain('שושן'); expect(b.prizes[0].title).toContain('המנצחת') }],
  ['לימוד משניות לזכר סבא שלנו, יעד משותף', (b) => { expect(b.occasion).toBe('memorial'); expect(b.competition).toBe('none'); expect(b.name).toBe('לזכר סבא שלנו'); expect(b.messages.opening).not.toContain('🎁') }],
  ['תפילה לרפואה שלמה של חברה מהכיתה', (b) => { expect(b.occasion).toBe('sick'); expect(b.competition).toBe('none'); expect(b.notes.join()).toContain('בהסכמת המשפחה') }],
  ['בתקופת המלחמה: תהילים וחסד למשפחות מילואימניקים', (b) => { expect(b.occasion).toBe('emergency'); expect(b.competition).toBe('none'); expect(b.boxes).toBeNull() }],
  ['קמפיין קריאה בחופש הגדול לחודש', (b) => { expect(b.occasion).toBe('summer'); expect(b.days).toBe(30); expect(b.daily).toHaveLength(30) }],
  ['מרתון לימוד לישיבה, חברותות, 5 קבוצות', (b, i) => { expect(i.audience).toBe('teens'); expect(b.groups).toHaveLength(5) }],
  ['משהו כיפי לילדי הגן לשבוע', (b) => { expect(b.audience).toBe('kids'); expect(titles(b)).not.toContain('ספר תהילים שלם'); expect(b.levels[0].name).toBe('זרע') }],
  ['מבצע התנדבות של העמותה, 3 צוותים, יעד של 500 שעות', (b) => { expect(b.orgKind).toBe('nonprofit'); expect(b.groups).toHaveLength(3); expect(b.groupWord).toBe('צוות'); expect(b.goal?.target).toBe(500) }],
  ['מבצע ל"ג בעומר לסניף', (b) => { expect(b.occasion).toBe('lag-baomer') }],
  ['מבצע שבועות: לימוד בליל שבועות', (b) => { expect(b.occasion).toBe('shavuot'); expect(titles(b)).toContain('לימוד בליל שבועות') }],
  ['ט"ו בשבט: נטיעות ומעשים טובים', (b) => { expect(b.occasion).toBe('tu-bishvat') }],
  ['אלול: שמירת הלשון ותפילה, 30 יום', (b, i) => { expect(b.occasion).toBe('elul'); expect(b.days).toBe(30); expect(i.topics).toContain('shmirat-halashon') }],
  ['מבצע פסח למשפחות', (b) => { expect(b.occasion).toBe('pesach'); expect(b.orgKind).toBe('family') }],
  ['משימות יומיות, משימת בזק ושעת כפל בתחרות בין שבטים', (b) => { const f = b.tasks.find((t) => t.flash)!; expect(f.flash).toEqual({ startHour: 17, hours: 2 }); expect(b.doubleHours.length).toBeGreaterThan(0); expect(b.competition).toBe('group') }],
  ['קמפיין למבוגרים בבית הכנסת על לימוד דף יומי', (b) => { expect(b.audience).toBe('adults'); expect(b.orgKind).toBe('community'); expect(b.tasks[0].kind).toBe('torah') }],
  ['תחרות אישית בין החניכים, טבלת מובילים', (b) => { expect(b.competition).toBe('personal'); expect(b.groups).toEqual([]) }],
  ['שבטים: אש, מים, רוח', (b) => { expect(b.groups.map((g) => g.name)).toEqual(['אש', 'מים', 'רוח']) }],
  ['מבצע מעשים טובים מ-20.12 ל-5 ימים', (b) => { expect(b.startDate).toBe('2026-12-20'); expect(b.days).toBe(5) }],
  ['מתחילים מחר, יומיים של כיבוד הורים', (b, i) => { expect(b.startDate).toBe('2026-11-21'); expect(b.days).toBe(2); expect(i.topics).toContain('kibud-horim') }],
  ['אישור ידני לכל הדיווחים, מבצע חסד', (b) => { expect(b.tasks.filter((t) => !t.quiz).every((t) => t.approval === 'manual')).toBe(true); expect(b.reporting.approval).toBe('manual') }],
  ['קמפיין עם 6 דרגות ותיבת הפתעה בכל דרגה', (b) => { expect(b.levels).toHaveLength(6); expect(b.boxes?.items).toHaveLength(5) }],
  ['חידון על חנוכה', (b) => { expect(b.tasks.find((t) => t.quiz)?.quiz?.correct).toBe('שמונה ימים') }],
  ['קמפיין', (b) => { expect(b.tasks.length).toBeGreaterThan(0) }],
  ['<script>alert(1)</script> מבצע https://evil.example.com כתבו ל-a@b.co', (b) => { expect(JSON.stringify(b)).not.toMatch(/<script|evil\.example|a@b\.co|https?:/) }],
  ['עשרים קבוצות במבצע מעשים טובים', (b) => { expect(b.groups).toHaveLength(20); expect(new Set(b.groups.map((g) => g.name)).size).toBe(20) }],
  ['אחת עשרה כיתות', (b) => { expect(b.groups).toHaveLength(11) }],
  ['קמפיין של שמונה ימים', (b) => { expect(b.days).toBe(8) }],
  ['שבועיים של לימוד', (b) => { expect(b.days).toBe(14) }],
  ['50 שבטים', (b) => { expect(b.groups.length).toBeLessThanOrEqual(40) }],
  ['א'.repeat(900), (b) => { expect(b.tasks.length).toBeGreaterThan(0) }],
  ['מבצע חנוכה עם הודעה לכל יום ותעודות', (b, i) => { expect(i.features.messagesDaily).toBe(true); expect(i.features.certificate).toBe(true); expect(b.certificate.body).toContain('{name}') }],
]

describe(`${CASES.length} Hebrew prompts`, () => {
  for (const [p, check] of CASES) it(p.slice(0, 60), () => { const { i, b } = gen(p); ok(b); check(b, i) })
  it('asks at most three essential questions, each with a default', () => {
    const { q } = gen('קמפיין')
    expect(q.length).toBeLessThanOrEqual(3)
    expect(q.map((x) => x.id)).toEqual(['audience', 'days', 'competition'])
    expect(q.every((x) => x.options.some((o) => o.value === x.defaultValue))).toBe(true)
    expect(gen(OWNER).q.length).toBeLessThanOrEqual(1)
  })
  it('the same text on the same day gives the same draft', () => { expect(gen(OWNER).b).toEqual(gen(OWNER).b) })
})

describe('follow-up edits (every owner command)', () => {
  const base = gen(OWNER).b
  const r = (t: string, b = base) => { const x = refine(b, t, TODAY); expect(x.unknown).toBe(false); ok(x.blueprint); return x }
  it('יותר תחרותי', () => { const x = r('יותר תחרותי'); expect(x.blueprint.competition).toBe('both'); expect(x.blueprint.doubleHours.length).toBeGreaterThan(0); expect(x.blueprint.tasks.find((t) => t.kind === 'group')!.points).toBe(150) })
  it('תוסיף משימה יומית', () => { const x = r('תוסיף משימה יומית'); expect(x.blueprint.tasks.length).toBe(base.tasks.length + 1); expect(x.blueprint.tasks.at(-1)!.repeat).toBe('daily') })
  it('תוריד נקודות', () => { const x = r('תוריד נקודות'); x.blueprint.tasks.forEach((t, k) => expect(t.points).toBeLessThan(base.tasks[k].points)); expect(x.blueprint.levels.at(-1)!.at).toBeLessThan(base.levels.at(-1)!.at) })
  it('תוסיף שלוש דרגות', () => { const x = r('תוסיף שלוש דרגות'); expect(x.blueprint.levels).toHaveLength(8); expect(x.changes[0]).toContain('8') })
  it('פלייר יותר חגיגי', () => { const x = r('פלייר יותר חגיגי'); expect(x.blueprint.flyers.every((f) => f.headline.startsWith('✨') && f.mood === 'festive')).toBe(true) })
  it('תיבת הפתעה בכל דרגה שנייה', () => { const x = r('תיבת הפתעה בכל דרגה שנייה'); expect(x.blueprint.boxes!.items.map((b) => b.level)).toEqual([2, 4]) })
  it('לילדים צעירים יותר', () => { const x = r('לילדים צעירים יותר'); expect(x.blueprint.audience).toBe('kids'); expect(titles(x.blueprint)).toContain('לימוד פרשת השבוע עם ההורים'); expect(x.blueprint.levels[0].name).toBe('ניצוץ') })
  it('תאריך בשבוע', () => { const x = r('תאריך בשבוע'); expect(x.blueprint.startDate).toBe('2026-12-12'); expect(x.blueprint.days).toBe(base.days) })
  it('הודעות לכל יום', () => { const x = r('הודעות לכל יום'); expect(x.blueprint.messages.daily).toHaveLength(7); expect(x.changes[0]).toContain('7') })
  it('several commands in one line, and more', () => {
    const x = r('תוריד נקודות ותוסיף חידון')
    expect(x.changes).toHaveLength(2)
    expect(x.blueprint.tasks.some((t) => t.quiz)).toBe(true)
    expect(r('בלי תחרות').blueprint.competition).toBe('none')
    expect(r('ארבעה שבטים').blueprint.groups).toHaveLength(4)
    expect(r('יעד של 3000').blueprint.goal?.target).toBe(3000)
    expect(r('אישור ידני לכל המשימות').blueprint.tasks.every((t) => t.approval === 'manual')).toBe(true)
    expect(r('עשרה ימים').blueprint.days).toBe(10)
    expect(r('תוסיף שעת כפל').blueprint.doubleHours.length).toBe(1)
    expect(r('תוסיף משימת בזק').blueprint.tasks.some((t) => t.flash)).toBe(true)
    expect(r('בלי תיבות').blueprint.boxes).toBeNull()
  })
  it('unknown text changes nothing and says so', () => { const x = refine(base, 'מה השעה?', TODAY); expect(x.unknown).toBe(true); expect(x.blueprint).toBe(base) })
  it('never more than 12 tasks or 8 levels', () => {
    let b = base
    for (let k = 0; k < 10; k++) b = refine(b, 'תוסיף משימה יומית', TODAY).blueprint
    expect(b.tasks.length).toBeLessThanOrEqual(12)
    expect(refine(b, 'תוסיף חמש דרגות', TODAY).blueprint.levels.length).toBe(8)
    ok(b)
  })
  it('every suggested chip is understood', () => { for (const f of FOLLOW_UPS) expect(refine(base, f, TODAY).unknown, f).toBe(false) })
})
