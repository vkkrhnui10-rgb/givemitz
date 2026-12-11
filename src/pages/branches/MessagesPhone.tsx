/**
 * "What goes out to the groups during a campaign": a drawn phone (an illustration, marked as an example, not a
 * screenshot) and the kinds of messages a branch sends. Picking a kind shows it in the phone. It moves on by itself
 * until someone picks, and never moves for people who ask for less motion.
 */
import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { BarChart3, Camera, Gift, Puzzle, Rocket, Sparkles, Zap } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'

export type Msg = { id: string; i: LucideIcon; t: string; d: string; body: ReactNode }
export const BRANCH_MSGS: Msg[] = [
  {
    id: 'start', i: Rocket, t: 'פתיחת המבצע', d: 'הקישור יוצא, וכולם בפנים',
    body: <><b>המבצע התחיל! 🎉</b><p>מהיום ועד חמישי בלילה, כל פרק תהילים, כל מעשה טוב וכל חידה שפותרים מוסיפים נקודות לשבט.</p><p>נכנסים מהקישור, בלי להוריד אפליקציה.</p><span className="mph__link">כניסה למבצע</span></>,
  },
  {
    id: 'board', i: BarChart3, t: 'עדכון דירוג', d: 'מי מוביל, ובכמה',
    body: <><b>עדכון דירוג 📊</b><ol className="mph__rank"><li><span>שבט התכלת</span><em className="num">4,120</em></li><li><span>שבט הזית</span><em className="num">3,980</em></li><li><span>שבט הרימון</span><em className="num">3,410</em></li></ol><p>בין המקום הראשון לשני יש רק 140 נקודות. הכל עוד פתוח!</p></>,
  },
  {
    id: 'surprise', i: Zap, t: 'כפתור הפתעה', d: 'בונוס לזמן קצר',
    body: <><b>⚡ כפתור הפתעה</b><p>נפתח עכשיו לעשר דקות. מי שנכנס ולוחץ מקבל 30 נקודות בונוס לשבט.</p><span className="mph__link">ללחיצה</span></>,
  },
  {
    id: 'riddle', i: Puzzle, t: 'חידה בקבוצות', d: 'חושבים יחד כשבט',
    body: <><b>🧩 חידת הערב</b><p>מה יש לו שיניים אבל הוא אף פעם לא נושך?</p><p>פותרים בקבוצה השבטית ושולחים תשובה אחת באתר. 50 נקודות לשבט שעונה נכון.</p></>,
  },
  {
    id: 'guess', i: Camera, t: 'זהה את המדריך', d: 'תמונת ילדות, והשבטים מנחשים',
    body: <><b>📸 זהה את המדריך</b><span className="mph__pic" aria-hidden="true"><svg viewBox="0 0 120 90"><rect width="120" height="90" rx="10" /><circle cx="60" cy="36" r="16" /><path d="M30 90c4-20 16-30 30-30s26 10 30 30" /><text x="60" y="43" textAnchor="middle">?</text></svg></span><p>מי המדריך שבתמונה מגיל 7? רמז: הוא תמיד מגיע אחרון לפעולה 😄</p><p>השבט הראשון שעונה נכון באתר מקבל 100 נקודות.</p></>,
  },
  {
    id: 'raffle', i: Gift, t: 'הגרלה יומית', d: 'עוד סיבה לדווח היום',
    body: <><b>🍕 ההגרלה של היום</b><p>הערב בשמונה מגרילים מגש פיצה בין כל מי שדיווח היום. כל דיווח מאושר הוא עוד כרטיס.</p></>,
  },
  {
    id: 'summary', i: Sparkles, t: 'סיכום יומי', d: 'מה עשינו ביחד היום',
    body: <><b>✨ סיכום היום</b><p>היום עשינו ביחד 1,240 מעשים טובים ואמרנו 3,800 פרקי תהילים.</p><p>נשארו עוד יומיים. ממשיכים!</p></>,
  },
]

export function MessagesPhone({ items: MSGS = BRANCH_MSGS, group = 'קבוצת הסניף', members = 'מדריכים וחניכים', av = 'ס' }: { items?: Msg[]; group?: string; members?: string; av?: string }) {
  const [cur, setCur] = useState(0)
  const [auto, setAuto] = useState(true)
  const [paused, setPaused] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const [seen, setSeen] = useState(false)

  // Moves on by itself only while in view, not paused, and only for people who did not ask for less motion.
  useEffect(() => {
    const el = root.current
    if (!el || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver(([e]) => setSeen(e.isIntersecting), { threshold: 0.35 })
    io.observe(el)
    return () => io.disconnect()
  }, [])
  useEffect(() => {
    if (!auto || paused || !seen || matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
    const t = setTimeout(() => setCur((c) => (c + 1) % MSGS.length), 4800)
    return () => clearTimeout(t)
  }, [cur, auto, paused, seen, MSGS.length])

  const pick = (i: number) => { setAuto(false); setCur(i) }
  const onKey = (e: React.KeyboardEvent) => {
    const k = e.key
    if (!['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(k)) return
    e.preventDefault()
    const n = k === 'Home' ? 0 : k === 'End' ? MSGS.length - 1 : (cur + (k === 'ArrowDown' || k === 'ArrowLeft' ? 1 : -1) + MSGS.length) % MSGS.length
    pick(n)
    root.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[n]?.focus()
  }
  const m = MSGS[cur]

  return (
    <div ref={root} className="mph" onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)} onFocus={() => setPaused(true)} onBlur={() => setPaused(false)}>
      <div className="mph__list" role="tablist" aria-orientation="vertical" aria-label="סוגי הודעות" onKeyDown={onKey}>
        {MSGS.map((x, i) => (
          <button key={x.id} id={`mph-t-${x.id}`} role="tab" aria-selected={i === cur} aria-controls="mph-panel" tabIndex={i === cur ? 0 : -1} onClick={() => pick(i)} className="mph__tab">
            <span className="mph__ic" aria-hidden="true"><x.i /></span>
            <span><b>{x.t}</b><small>{x.d}</small></span>
            {i === cur && auto && !paused && seen && <i className="mph__bar" aria-hidden="true" key={cur} />}
          </button>
        ))}
      </div>
      <div className="mph__phone">
        <span className="mph__tag">דוגמה להמחשה</span>
        <div className="mph__screen">
          <div className="mph__head"><span className="mph__av" aria-hidden="true">{av}</span><span><b>{group}</b><small>{members}</small></span></div>
          <div className="mph__chat" id="mph-panel" role="tabpanel" aria-labelledby={`mph-t-${m.id}`}>
            <div className="mph__bubble" key={m.id}>{m.body}</div>
          </div>
        </div>
      </div>
    </div>
  )
}
