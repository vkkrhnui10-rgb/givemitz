import { useState } from 'react'
import { ArrowRight, Check, Copy, Plus, X } from 'lucide-react'
import { WordMark } from '../../components/ui/Logo'
import './start.css'

/* Front-end only: nothing is sent anywhere. */
const FREE_LIMIT = 10

const glyphs = {
  g: <text x="12" y="19" textAnchor="middle" fontFamily="Bingo, sans-serif" fontSize="26" fill="currentColor">g</text>,
  book: <path fill="currentColor" d="M2.6 5.8c3-1.2 6.6-.9 9.4 1v12.9c-2.8-1.7-6.3-2-9.4-.8zM21.4 5.8c-3-1.2-6.6-.9-9.4 1v12.9c2.8-1.7 6.3-2 9.4-.8z" />,
  hands: <><path fill="currentColor" transform="translate(6.6 .6) scale(.45)" d="M12 21s-7.5-4.6-9.6-9.3C.9 8.3 3 4.5 6.8 4.5c2.2 0 3.6 1.2 5.2 3 1.6-1.8 3-3 5.2-3 3.8 0 5.9 3.8 4.4 7.2C19.5 16.4 12 21 12 21z" /><path fill="currentColor" d="M1.8 12.8h3.2v8.6H1.8zM6.6 14.4l2.7-.9c1-.3 2-.1 2.8.5l.9.7h3.5c.9 0 1.5.7 1.3 1.5-.1.5-.5.9-1 1l3.4-.7c.9-.2 1.7.5 1.7 1.3 0 .6-.4 1.1-1 1.3l-6.6 2c-.9.3-1.8.2-2.6-.2l-3.1-1.5z" /></>,
  heart: <path fill="currentColor" d="M12 21s-7.5-4.6-9.6-9.3C.9 8.3 3 4.5 6.8 4.5c2.2 0 3.6 1.2 5.2 3 1.6-1.8 3-3 5.2-3 3.8 0 5.9 3.8 4.4 7.2C19.5 16.4 12 21 12 21z" />,
  more: <><circle cx="5.5" cy="12" r="2.4" fill="currentColor" /><circle cx="12" cy="12" r="2.4" fill="currentColor" /><circle cx="18.5" cy="12" r="2.4" fill="currentColor" /></>,
  star: <path fill="currentColor" d="M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3l-5.9 3.3 1.3-6.6L2.5 9.4l6.6-.8z" />,
}
const Glyph = ({ k }: { k: keyof typeof glyphs }) => <svg viewBox="0 0 24 24" className="st-glyph" aria-hidden="true">{glyphs[k]}</svg>

const whoOptions = [
  { id: 'youth', label: 'תנועת נוער', tone: 'spark', glyph: 'g' },
  { id: 'school', label: 'בית ספר', tone: 'sky', glyph: 'book' },
  { id: 'ngo', label: 'עמותה', tone: 'coral', glyph: 'hands' },
  { id: 'community', label: 'קהילה', tone: 'sun', glyph: 'heart' },
  { id: 'family', label: 'משפחה וחברים', tone: 'sky', glyph: 'star' },
  { id: 'other', label: 'אחר', tone: 'ink', glyph: 'more' },
] as const

const whatOptions = [
  { id: 'learning', label: 'לימוד ותהילים', hint: 'פרקים, דפי גמרא, שיעורים' },
  { id: 'deeds', label: 'מעשים טובים', hint: 'כל אחד מדווח על מעשה' },
  { id: 'tasks', label: 'משימות', hint: 'חידות ואתגרים יומיים' },
  { id: 'compete', label: 'תחרות בין שבטים', hint: 'דירוג חי בין קבוצות' },
] as const

const designs = [
  { id: 'branch', label: 'סניף', hint: 'תנועתי, נקי ובולט', stat: '1,248' },
  { id: 'happy', label: 'שמח', hint: 'צבעוני, עגול ומשחקי', stat: '1,248' },
  { id: 'luxury', label: 'יוקרתי', hint: 'כהה, מינימלי וזהוב', stat: '1,248' },
] as const

const durations = ['שבוע', 'שבועיים', 'חודש', 'אבחר תאריכים'] as const
const STEPS = 5
const cheer = ['בואו נתחיל', 'נעים להכיר', 'מה בתפריט?', 'שם טוב הוא חצי קמפיין', 'שנייה לפני הסיום']
const confettiColors = ['var(--spark)', 'var(--sun)', 'var(--coral)', 'var(--sky)']
const confetti = Array.from({ length: 22 }, (_, i) => ({
  left: (i * 37) % 100, delay: (i % 7) * 0.07, rot: (i * 53) % 360, size: 7 + (i % 4) * 3,
  color: confettiColors[i % 4], round: i % 3 === 0, drift: ((i * 29) % 60) - 30,
}))

const HEB: Record<string, string> = {
  א: 'a', ב: 'b', ג: 'g', ד: 'd', ה: 'h', ו: 'v', ז: 'z', ח: 'ch', ט: 't', י: 'y', כ: 'k', ך: 'k', ל: 'l', מ: 'm', ם: 'm',
  נ: 'n', ן: 'n', ס: 's', ע: 'a', פ: 'p', ף: 'f', צ: 'tz', ץ: 'tz', ק: 'k', ר: 'r', ש: 'sh', ת: 't',
}
const TAKEN = ['demo', 'test', 'admin', 'kids', 'torah', 'givemitz', 'app']
function slugify(v: string) {
  return v
    .trim()
    .toLowerCase()
    .replace(/[\u0591-\u05C7]/g, '')
    .split('')
    .map((c) => HEB[c] ?? c)
    .join('')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 30)
}

export function StartPage() {
  const [step, setStep] = useState(0)
  const [who, setWho] = useState<string>('')
  const [what, setWhat] = useState<string[]>([])
  const [name, setName] = useState('')
  const [dur, setDur] = useState<string>('חודש')
  const [tribes, setTribes] = useState<string[]>(['', '', ''])
  const [copied, setCopied] = useState(false)
  const [design, setDesign] = useState<string>('branch')

  const compete = what.includes('compete')
  const go = (n: number) => setStep(n)
  const back = () => (step === 0 ? (window.location.hash = '') : go(step - 1))
  const toggleWhat = (id: string) => setWhat((w) => (w.includes(id) ? w.filter((x) => x !== id) : [...w, id]))
  const [code] = useState(() => Math.random().toString(36).slice(2, 7))
  const [custom, setCustom] = useState<string | null>(null)
  const slug = custom ?? (slugify(name) || code)
  const taken = TAKEN.includes(slug)
  const link = `givemitz.app/c/${slug}`
  const filledTribes = tribes.map((t) => t.trim()).filter(Boolean)

  const copy = async () => {
    try { await navigator.clipboard.writeText(link) } catch { /* offline preview */ }
    setCopied(true)
    setTimeout(() => setCopied(false), 1800)
  }

  return (
    <div className="st">
      <header className="st__bar">
        <a href="#" className="st__logo" aria-label="GiveMitz"><WordMark /></a>
        {step < STEPS && (
          <ol className="st__dots" aria-label={`שלב ${step + 1} מתוך ${STEPS + 1}`}>
            {Array.from({ length: STEPS + 1 }, (_, i) => <li key={i} className={i <= step ? 'on' : ''} />)}
          </ol>
        )}
        {step < STEPS ? (
          <button className="st__back" onClick={back}><ArrowRight size={18} aria-hidden="true" /> חזרה</button>
        ) : <a className="st__back" href="#">לדף הבית</a>}
      </header>

      <main className="st__main">
        {step < STEPS && <p className="st__step" key={`s${step}`}>שלב {step + 1} מתוך {STEPS} · {cheer[step]}</p>}
        <div className="st__card" key={step}>
          {step === 0 && (
            <>
              <span className="st__pill">חינם, בלי כרטיס אשראי</span>
              <h1>פותחים קמפיין ב־2 דקות</h1>
              <p className="st__sub">מתחילים עם עד {FREE_LIMIT} משתתפים, וממשיכים להרחיב כשמתחשק.</p>
              <button className="st__google" onClick={() => go(1)}>
                <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="#4285F4" d="M21.6 12.2c0-.7-.1-1.3-.2-1.9H12v3.6h5.4a4.6 4.6 0 0 1-2 3v2.5h3.2c1.9-1.7 3-4.3 3-7.2z"/><path fill="#34A853" d="M12 22c2.7 0 5-.9 6.6-2.4l-3.2-2.5c-.9.6-2 1-3.4 1-2.6 0-4.8-1.8-5.6-4.1H3.1v2.6A10 10 0 0 0 12 22z"/><path fill="#FBBC05" d="M6.4 13.9a6 6 0 0 1 0-3.8V7.5H3.1a10 10 0 0 0 0 9z"/><path fill="#EA4335" d="M12 6c1.5 0 2.8.5 3.8 1.5l2.9-2.9A10 10 0 0 0 3.1 7.5l3.3 2.6C7.2 7.8 9.4 6 12 6z"/></svg>
                המשך עם Google
              </button>
              <div className="st__or"><span>או עם מייל</span></div>
              <form onSubmit={(e) => { e.preventDefault(); go(1) }} className="st__form">
                <label>אימייל<input type="email" required autoComplete="email" dir="ltr" placeholder="name@example.com" /></label>
                <label>סיסמה<input type="password" required minLength={6} autoComplete="new-password" dir="ltr" placeholder="לפחות 6 תווים" /></label>
                <button className="st__go" type="submit">יצירת חשבון</button>
              </form>
              <p className="st__fine">בהמשך אתם מאשרים את <a href="#">תנאי השימוש</a> ו<a href="#">מדיניות הפרטיות</a>.</p>
            </>
          )}

          {step === 1 && (
            <>
              <h1>מי אתם?</h1>
              <p className="st__sub">נתאים את הקמפיין. אפשר לשנות אחר כך.</p>
              <div className="st__grid">
                {whoOptions.map((o) => (
                  <button key={o.id} className={`st__opt${who === o.id ? ' sel' : ''}`} style={{ ['--c' as string]: `var(--${o.tone})` }} aria-pressed={who === o.id} onClick={() => { setWho(o.id); setTimeout(() => go(2), 260) }}>
                    <span className="st__tile"><Glyph k={o.glyph} /></span>
                    <b>{o.label}</b>
                    <span className="st__tick">{who === o.id && <Check size={14} strokeWidth={3.6} aria-hidden="true" />}</span>
                  </button>
                ))}
              </div>
            </>
          )}

          {step === 2 && (
            <>
              <h1>מה תרצו להפעיל?</h1>
              <p className="st__sub">אפשר לבחור כמה שרוצים.</p>
              <div className="st__list">
                {whatOptions.map((o) => {
                  const on = what.includes(o.id)
                  return (
                    <button key={o.id} className={`st__row${on ? ' sel' : ''}`} aria-pressed={on} onClick={() => toggleWhat(o.id)}>
                      <span className="st__check">{on && <Check size={16} strokeWidth={3.5} aria-hidden="true" />}</span>
                      <span><b>{o.label}</b><small>{o.hint}</small></span>
                    </button>
                  )
                })}
              </div>
              <button className="st__go" disabled={!what.length} onClick={() => go(3)}>המשך</button>
            </>
          )}

          {step === 3 && (
            <>
              <h1>איך נקרא לקמפיין?</h1>
              <label className="st__field">שם הקמפיין
                <input value={name} onChange={(e) => setName(e.target.value)} placeholder="למשל: סיירת עם כלביא" maxLength={40} autoFocus />
              </label>
              <div className="st__field">
                <span>כמה זמן?</span>
                <div className="st__chips">
                  {durations.map((d) => <button key={d} className={dur === d ? 'sel' : ''} aria-pressed={dur === d} onClick={() => setDur(d)}>{d}</button>)}
                </div>
              </div>
              {compete && (
                <div className="st__field">
                  <span>מי השבטים?</span>
                  <div className="st__tribes">
                    {tribes.map((t, i) => (
                      <div key={i} className="st__tribe">
                        <input value={t} onChange={(e) => setTribes((a) => a.map((x, j) => (j === i ? e.target.value : x)))} placeholder={`שבט ${i + 1}`} maxLength={20} aria-label={`שבט ${i + 1}`} />
                        {tribes.length > 2 && <button aria-label="הסרת שבט" onClick={() => setTribes((a) => a.filter((_, j) => j !== i))}><X size={16} /></button>}
                      </div>
                    ))}
                    {tribes.length < 6 && <button className="st__add" onClick={() => setTribes((a) => [...a, ''])}><Plus size={16} /> עוד שבט</button>}
                  </div>
                </div>
              )}
              <button className="st__go" disabled={!name.trim()} onClick={() => go(4)}>המשך</button>
            </>
          )}

          {step === 4 && (
            <>
              <h1>איך הקמפיין ייראה?</h1>
              <p className="st__sub">בחרו סגנון. אפשר להחליף בכל רגע.</p>
              <div className="st__designs">
                {designs.map((d) => (
                  <button key={d.id} className={`st__design d-${d.id}${design === d.id ? ' sel' : ''}`} aria-pressed={design === d.id} onClick={() => setDesign(d.id)}>
                    <span className="st__mini" aria-hidden="true">
                      <small>{name.trim() || 'שם הקמפיין'}</small>
                      <strong>{d.stat}</strong>
                      <i><b /></i>
                    </span>
                    <span className="st__dtext"><b>{d.label}</b><small>{d.hint}</small></span>
                    <span className="st__tick">{design === d.id && <Check size={14} strokeWidth={3.6} aria-hidden="true" />}</span>
                  </button>
                ))}
              </div>
              <button className="st__go" onClick={() => go(5)}>פתחו את הקמפיין</button>
            </>
          )}

          {step === 5 && (
            <div className="st__done">
              <div className="st__confetti" aria-hidden="true">
                {confetti.map((c, i) => (
                  <span key={i} style={{ left: `${c.left}%`, animationDelay: `${c.delay}s`, width: c.size, height: c.round ? c.size : c.size * 0.5, background: c.color, borderRadius: c.round ? '50%' : 2, ['--r' as string]: `${c.rot}deg`, ['--x' as string]: `${c.drift}px` }} />
                ))}
              </div>
              <span className="st__burst" aria-hidden="true"><Check size={34} strokeWidth={3.4} /></span>
              <h1>הקמפיין שלכם נפתח!</h1>
              <p className="st__sub">שלחו את הקישור, וכל מי שנכנס מתחיל להתמכר&nbsp;לעשות&nbsp;טוב.</p>
              <div className="st__summary">
                <p className="st__sname">{name.trim()}</p>
                <p className="st__smeta">{designs.find((d) => d.id === design)?.label} · {dur}{compete && filledTribes.length ? ` · ${filledTribes.join(', ')}` : ''}</p>
                <div className={`st__link${taken ? ' is-bad' : ''}`}><label dir="ltr"><span>givemitz.app/c/</span><input value={slug} onChange={(e) => setCustom(slugify(e.target.value))} maxLength={30} spellCheck={false} aria-label="כתובת הקמפיין באנגלית" /></label><button onClick={copy} disabled={taken || !slug}>{copied ? <><Check size={16} /> הועתק</> : <><Copy size={16} /> העתק</>}</button></div>
                <p className={`st__slughint${taken ? ' is-bad' : ''}`}>{!slug ? 'כתבו כתובת באנגלית' : taken ? 'הכתובת הזאת תפוסה, נסו אחרת' : '✓ הכתובת פנויה · אפשר לערוך באותיות באנגלית'}</p>
                <div className="st__meter"><span>0 מתוך {FREE_LIMIT} משתתפים</span><i><b style={{ width: '0%' }} /></i></div>
              </div>
              <p className="st__fine">המסלול החינמי כולל עד {FREE_LIMIT} משתתפים. כשתרצו להרחיב, תמיד אפשר.</p>
              <a className="st__go" href="#/dashboard" onClick={() => { try { localStorage.setItem('givemitz:campaign', JSON.stringify({ name: name.trim(), slug, dur, design, tribes: compete ? filledTribes : [] })); localStorage.removeItem('givemitz:tour-done') } catch { /* ignore */ } }}>לדשבורד הקמפיין</a>
            </div>
          )}
        </div>
      </main>
    </div>
  )
}
