/**
 * Recommendations for the organizer from the analytics aggregate. Plain rules, no AI, no guessing:
 * each one says what the numbers show and one thing to do. At most 5, most useful first.
 */
import { count } from '../../lib/count'
import type { Analytics } from '../../api/ops'

export interface Recommendation { id: string; tone: 'warn' | 'info' | 'good'; title: string; text: string; action?: 'automations' | 'tasks' | 'people' | 'share' }
const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 100) : 0)
const hh = (h: number) => `${String((h + 24) % 24).padStart(2, '0')}:00`

export function recommend(a: Analytics, now = Date.now(), notYet: ReadonlySet<string> = new Set()): Recommendation[] {
  if (!a.available) return []
  const out: Recommendation[] = []
  const t = a.totals
  const running = !a.endsAt || Date.parse(a.endsAt) > now
  // 1. Participation
  if (t.participants >= 5 && !a.partial) {
    const rate = pct(t.activeParticipants, t.participants)
    if (rate < 50) out.push({ id: 'low-participation', tone: 'warn', title: `רק ${rate}% מהמשתתפים דיווחו`, text: `${t.participants - t.activeParticipants} נרשמו ועוד לא דיווחו אף פעם. הודעה קצרה עם משימה קלה אחת עוזרת להתחיל.`, action: 'people' })
  }
  // 2. A group that lags
  const gs = a.groups.filter((g) => g.participants >= 3)
  if (gs.length >= 2 && !a.partial) {
    const rates = gs.map((g) => ({ g, r: pct(g.active, g.participants) }))
    const avg = rates.reduce((s, x) => s + x.r, 0) / rates.length
    const low = rates.sort((x, y) => x.r - y.r)[0]
    if (low.r < avg - 20) out.push({ id: `low-group-${low.g.id}`, tone: 'warn', title: `השתתפות נמוכה ב${low.g.name}`, text: `${low.r}% מהקבוצה דיווחו, לעומת ${Math.round(avg)}% בממוצע. אפשר לדבר עם המדריך או לתת לקבוצה אתגר משלה.`, action: 'people' })
  }
  // 3. Tasks nobody reported (`notYet`: tasks that open later; nobody could)
  const never = a.tasks.filter((x) => x.active && x.reports === 0 && !notYet.has(x.id))
  if (never.length && t.reports >= 10) out.push({ id: 'never-reported', tone: 'info', title: never.length === 1 ? `אף אחד לא דיווח על "${never[0].title}"` : `${never.length} משימות בלי אף דיווח`, text: 'אולי היא לא ברורה או קשה מדי. נסו לנסח מחדש, להוריד את הרף, או להבליט אותה כמשימה מיוחדת.', action: 'tasks' })
  // 4. Best hour to send a message (from the last weeks' reports by hour, campaign time)
  if (a.byHour && running) {
    const total = a.byHour.reduce((s, x) => s + x.reports, 0)
    if (total >= 20) {
      // Nobody should be told to send a message in the middle of the night: only the hours people are up (8:00 to 21:00) count.
      const best = a.byHour.filter((x) => x.hour >= 9 && x.hour <= 21).sort((x, y) => y.reports - x.reports || x.hour - y.hour)[0]
      if (best?.reports) out.push({ id: 'best-hour', tone: 'info', title: `השעה הכי פעילה ביום: ${hh(best.hour)}`, text: `${pct(best.reports, total)}% מהדיווחים מגיעים בשעה הזו. כדאי לשלוח תזכורת או לפתוח שעת כפל קצת לפני, בסביבות ${hh(best.hour - 1)}.`, action: 'automations' })
    }
  }
  // 5. Activity dropped in the last day
  if (running && a.byDay.length >= 4 && !a.partial) {
    const last = a.byDay[a.byDay.length - 1], prev = a.byDay.slice(-4, -1)
    const avg = prev.reduce((s, x) => s + x.reports, 0) / prev.length
    if (avg >= 5 && last.reports < avg * 0.5) out.push({ id: 'drop', tone: 'warn', title: 'הפעילות היום ירדה', text: `היום ${count(last.reports, 'דיווח אחד', 'דיווחים')}, לעומת כ-${Math.round(avg)} ביום בימים הקודמים. משימת בזק או הודעה בדף הקמפיין יכולות להחזיר את הקצב.`, action: 'automations' })
  }
  // 6. Pending queue
  if (t.pending >= 20) out.push({ id: 'pending', tone: 'warn', title: `${t.pending} דיווחים מחכים לאישור`, text: 'משתתפים שלא רואים נקודות מאבדים עניין. אפשר לאשר כמה יחד, או להוסיף צוות שיעזור לאשר.', action: 'tasks' })
  // 7. Dormant participants
  if (running && t.dormantParticipants >= 5 && !a.partial) out.push({ id: 'dormant', tone: 'info', title: `${t.dormantParticipants} משתתפים לא דיווחו כבר 3 ימים`, text: 'הם כבר דיווחו בעבר. תזכורת קבוצתית או בונוס חזרה יכולים להחזיר אותם.', action: 'automations' })
  // 8. Goal close
  if (a.goal.amount && a.goal.progress !== null && running) {
    const p = pct(a.goal.progress, a.goal.amount)
    if (p >= 80 && p < 100) out.push({ id: 'goal-close', tone: 'good', title: `${p}% מהיעד`, text: 'נשאר מעט. זה הזמן לפרסם את זה בדף הקמפיין ולבקש מאמץ אחרון.', action: 'automations' })
  }
  return out.slice(0, 5)
}
