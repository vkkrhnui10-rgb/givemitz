import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { BookOpen, Check, Copy, Gift, HandHeart, HelpCircle, LifeBuoy, ListChecks, Medal, Palette, Plus, Settings, SlidersHorizontal, Trophy, User, Users, Zap } from 'lucide-react'
import { WordMark } from '../../components/ui/Logo'
import './dashboard.css'

type Camp = { name: string; slug: string; dur: string; design: string; tribes: string[] }
const KEY = 'givemitz:campaign'
const SEEN = 'givemitz:tour-done'

function load(): Camp {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) return JSON.parse(raw)
  } catch { /* ignore */ }
  return { name: 'הקמפיין שלי', slug: 'my-campaign', dur: 'חודש', design: 'branch', tribes: [] }
}

const side = [
  { i: Settings, t: 'כללי' },
  { i: Palette, t: 'עיצוב ומראה' },
  { i: ListChecks, t: 'משימות' },
  { i: Trophy, t: 'ניקוד ומנצחים' },
  { i: SlidersHorizontal, t: 'הגדרות מתקדמות' },
]

const kinds = [
  { i: BookOpen, t: 'לימוד', c: 'sky' },
  { i: HandHeart, t: 'מעשה טוב', c: 'spark' },
  { i: ListChecks, t: 'משימה', c: 'sun' },
  { i: HelpCircle, t: 'חידה', c: 'coral' },
  { i: Zap, t: 'משימת בזק', c: 'sun' },
  { i: Gift, t: 'הגרלה', c: 'coral' },
]

const steps = [
  { id: 'new', t: 'כאן מתחילים', d: '"קמפיין חדש" פותח קמפיין נוסף. אפשר לנהל כמה קמפיינים במקביל, כל אחד עם קישור וצוות משלו.' },
  { id: 'link', t: 'הקישור שלכם', d: 'זה הקישור להזמנה. שולחים אותו בקבוצה, ומי שנכנס מצטרף לקמפיין. אפשר לערוך את הכתובת בכל שלב.' },
  { id: 'kinds', t: 'הוספת משימה', d: 'לחיצה על סוג משימה מוסיפה אותה לרשימה ופותחת אותה לעריכה. קריאת תהילים, לימוד, מעשה טוב, חידה או הגרלה.' },
  { id: 'side', t: 'הגדרות הקמפיין', d: 'כאן שולטים בכל הקמפיין: עיצוב וצבעים, ניקוד ומנצחים, שבטים והגדרות מתקדמות. שינויים נשמרים בכפתור "שמור".' },
  { id: 'people', t: 'המשתתפים', d: 'המונה מראה כמה הצטרפו מתוך המכסה החינמית. כשתרצו להרחיב, אפשר לשדרג בלחיצה.' },
  { id: 'launch', t: 'הפעלת הקמפיין', d: 'מכאן רואים תצוגה מקדימה כמו שהמשתתפים יראו אותה, ומפעילים את הקמפיין. בינתיים הכול חינם.' },
]

function Tour({ onClose }: { onClose: () => void }) {
  const [n, setN] = useState(0)
  const [rect, setRect] = useState<DOMRect | null>(null)
  const pop = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ top: 0, left: 0, arrow: 'top' as 'top' | 'bottom' })
  const s = steps[n]

  useLayoutEffect(() => {
    const el = document.querySelector<HTMLElement>(`[data-tour="${s.id}"]`)
    if (!el) return
    el.scrollIntoView({ block: 'center', behavior: 'instant' as ScrollBehavior })
    const calc = () => {
      const r = el.getBoundingClientRect()
      setRect(r)
      const w = Math.min(360, window.innerWidth - 24)
      const h = pop.current?.offsetHeight ?? 220
      let left = r.left + r.width / 2 - w / 2
      left = Math.max(12, Math.min(left, window.innerWidth - w - 12))
      const below = r.bottom + 16 + h < window.innerHeight
      setPos({ top: below ? r.bottom + 16 : Math.max(12, r.top - 16 - h), left, arrow: below ? 'top' : 'bottom' })
    }
    calc()
    const t = setTimeout(calc, 60)
    window.addEventListener('resize', calc)
    window.addEventListener('scroll', calc, true)
    return () => { clearTimeout(t); window.removeEventListener('resize', calc); window.removeEventListener('scroll', calc, true) }
  }, [n, s.id])

  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onClose])

  const last = n === steps.length - 1
  const pad = 8
  return (
    <div className="tour" role="dialog" aria-modal="true" aria-label="סיור היכרות">
      {rect && <i className="tour__hole" style={{ top: rect.top - pad, left: rect.left - pad, width: rect.width + pad * 2, height: rect.height + pad * 2 }} />}
      <div ref={pop} className={`tour__pop is-${pos.arrow}`} style={{ top: pos.top, left: pos.left, width: Math.min(360, window.innerWidth - 24) }}>
        <div className="tour__top">
          <button className="tour__x" onClick={onClose} aria-label="סגירה">✕</button>
          <span>{n + 1} / {steps.length}</span>
        </div>
        <h3>{s.t}</h3>
        <p>{s.d}</p>
        <div className="tour__foot">
          <button className="tour__next" onClick={() => (last ? onClose() : setN(n + 1))}>{last ? 'סיימתי' : 'הבא'}</button>
          {!last && <button className="tour__skip" onClick={onClose}>דילוג על הסיור</button>}
        </div>
      </div>
    </div>
  )
}

export function DashboardPage() {
  const camp = load()
  const [tour, setTour] = useState(() => !localStorage.getItem(SEEN))
  const [copied, setCopied] = useState(false)
  const [tasks, setTasks] = useState<string[]>([])
  const link = `givemitz.app/c/${camp.slug}`
  const close = () => { try { localStorage.setItem(SEEN, '1') } catch { /* ignore */ } setTour(false) }
  const copy = async () => {
    try { await navigator.clipboard.writeText(`https://${link}`) } catch { /* ignore */ }
    setCopied(true)
    setTimeout(() => setCopied(false), 1800)
  }

  return (
    <div className="db">
      <header className="db__top">
        <a href="#" className="db__logo" aria-label="GiveMitz"><WordMark /></a>
        <div className="db__tools">
          <a href="#/start" className="db__new" data-tour="new"><Plus size={18} /> קמפיין חדש</a>
          <button className="db__round" aria-label="עזרה" onClick={() => { try { localStorage.removeItem(SEEN) } catch { /* ignore */ } setTour(true) }}><LifeBuoy size={19} /></button>
          <button className="db__round" aria-label="חשבון"><User size={19} /></button>
        </div>
      </header>

      <div className="db__body">
        <aside className="db__side" data-tour="side">
          <nav>
            {side.map(({ i: Icon, t }, k) => (
              <button key={t} className={k === 0 ? 'is-on' : ''}><Icon size={19} />{t}</button>
            ))}
          </nav>
          <button className="db__save">שמור הגדרות</button>
          <button className="db__people"><Users size={18} /> ניהול משתתפים</button>
        </aside>

        <main className="db__main">
          <p className="db__crumb">הקמפיינים שלי ›</p>
          <h1>{camp.name}</h1>

          <section className="db__card db__invite" data-tour="link">
            <div>
              <h2>קישור ההזמנה</h2>
              <p>שלחו אותו, וכל מי שנכנס מצטרף.</p>
            </div>
            <div className="db__linkbox">
              <code dir="ltr">{link}</code>
              <button onClick={copy}>{copied ? <><Check size={16} /> הועתק</> : <><Copy size={16} /> העתק</>}</button>
            </div>
          </section>

          <section className="db__stats">
            <div className="db__card" data-tour="people">
              <b>0<small> / 10</small></b>
              <span>משתתפים</span>
              <i className="db__bar"><u style={{ width: '0%' }} /></i>
            </div>
            <div className="db__card"><b>{tasks.length}</b><span>משימות</span></div>
            <div className="db__card"><b>{camp.dur}</b><span>משך הקמפיין</span></div>
            <div className="db__card"><b>{camp.tribes.length || '–'}</b><span>שבטים</span></div>
          </section>

          <section className="db__card">
            <h2>משימות הקמפיין</h2>
            <div className="db__kinds" data-tour="kinds">
              {kinds.map(({ i: Icon, t, c }) => (
                <button key={t} style={{ ['--c' as string]: `var(--${c})` }} onClick={() => setTasks((a) => [...a, t])}>
                  <span><Icon size={19} /></span>{t}
                  <em><Plus size={14} /></em>
                </button>
              ))}
            </div>
            {tasks.length === 0 ? (
              <p className="db__empty">עוד אין משימות. בחרו סוג משימה מלמעלה כדי להתחיל.</p>
            ) : (
              <ul className="db__tasks">
                {tasks.map((t, k) => <li key={k}><Medal size={17} /> {t} חדש/ה <small>טיוטה</small></li>)}
              </ul>
            )}
          </section>
        </main>
      </div>

      <footer className="db__bar" data-tour="launch">
        <button className="db__ghost">תצוגה מקדימה</button>
        <button className="db__go">הפעלת הקמפיין</button>
      </footer>

      {tour && <Tour onClose={close} />}
    </div>
  )
}
