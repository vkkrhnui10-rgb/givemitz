/**
 * "איך זה נראה בדף": a window on the same page with a phone that shows the add-on the way participants see it:
 * the campaign's own look (its template), the real page parts where they exist, and a few taps that work, so the owner
 * feels it. Example names only; nothing here is saved to the campaign or counted.
 */
import { useEffect, useState, type ReactNode } from 'react'
import { Award, Check, Gift, Lightbulb, Megaphone, Zap } from 'lucide-react'
import type { Campaign, Task } from '../../domain/app'
import { Modal } from '../../components/ui/kit'
import { KindIcon, tplClass } from '../../components/app/common'
import { DailyChallengeCard } from '../../components/campaign/modules'
import { Prizes } from '../../components/campaign/Prizes' // P6: not the campaign page itself
import { AvatarsOn, NameAvatar } from '../quiz/avatars'
import { WheelPublicCard } from '../wheel/Wheel'
import { TehillimPublicCard } from '../tehillim/TehillimPublic'
import { RafflePublicCard } from '../raffle/RafflePublic'
import './peek.css'

export type PeekId =
  | 'avatars' | 'daily-challenge' | 'surprise-button' | 'flash' | 'quiz' | 'achievements' | 'milestones' | 'streak' | 'goals'
  | 'hall-of-fame' | 'announcements' | 'group-alerts' | 'prizes' | 'tehillim' | 'wheel' | 'raffle'

const TITLE: Record<PeekId, string> = {
  avatars: 'דמויות ליד השמות', 'daily-challenge': 'אתגר יומי', 'surprise-button': 'כפתור הפתעה יומי', flash: 'משימות בזק', quiz: 'חידונים במשימות',
  achievements: 'הישגים ותגים', milestones: 'אבני דרך', streak: 'רצף יומי', goals: 'יעדים אישיים', 'hall-of-fame': 'היכל תהילה', announcements: 'הודעות מנהל',
  'group-alerts': 'התראות על קבוצות', prizes: 'פרסים', tehillim: 'מבצע תהילים', wheel: 'גלגל מזל יומי', raffle: 'הגרלה יומית',
}
const TRY: Record<PeekId, string> = {
  avatars: 'לחצו על המתג כדי לראות את ההבדל.', 'daily-challenge': 'לחצו "עשיתי!".', 'surprise-button': 'לחצו על הכפתור.', flash: 'השעון רץ באמת. לחצו "עשיתי!".',
  quiz: 'בחרו תשובה.', achievements: 'לחצו על הדיווח ותראו תג חדש נפתח.', milestones: 'לחצו כדי להוסיף מעשים.', streak: 'לחצו "עשיתי היום".', goals: 'בחרו יעד ולחצו על דיווח.',
  'hall-of-fame': 'כך נראה המוביל בראש הדף.', announcements: 'כתבו הודעה ותראו אותה בדף.', 'group-alerts': 'לחצו על הדיווח לקבוצה שמאחור.', prizes: 'הפרסים שתכתבו יופיעו כך.',
  tehillim: 'קבלו פרק, וסמנו שקראתם.', wheel: 'סובבו את הגלגל.', raffle: 'כך כל משתתף רואה את הסיכוי שלו.',
}

/** the small link in an add-on card */
export function PeekButton({ id, c }: { id: PeekId; c: Campaign }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" className="ft__peek" onClick={() => setOpen(true)}>👁 איך זה נראה בדף</button>
      {open && (
        <Modal open onClose={() => setOpen(false)} title={TITLE[id]} sub={<>כך המשתתפים יראו את זה בדף הקמפיין. <b>נסו:</b> {TRY[id]}</>} width={440}>
          <div className="pk__phone" aria-label="דוגמה לתצוגה בטלפון של משתתף">
            <span className="pk__tag">דוגמה · לא נשמר</span>
            <div className={`cp ${tplClass(c.template)} pk__cp`}>
              <AvatarsOn.Provider value><Example id={id} c={c} /></AvatarsOn.Provider>
            </div>
          </div>
        </Modal>
      )}
    </>
  )
}

/** the real demo cards keep a little state on this device: give the example its own empty copy every time it opens */
function sample(c: Campaign): Campaign {
  const id = 'peek-example'
  for (const k of ['wheel', 'tehillim', 'raffle']) try { localStorage.removeItem(`givemitz:demo:${k}:${id}`) } catch { /* private mode */ }
  return { ...c, id, demo: true }
}

function Example({ id, c }: { id: PeekId; c: Campaign }) {
  switch (id) {
    case 'daily-challenge': return <Daily />
    case 'surprise-button': return <Surprise />
    case 'flash': return <Flash />
    case 'quiz': return <QuizEx />
    case 'achievements': return <Achievements />
    case 'milestones': return <Milestones />
    case 'streak': return <Streak />
    case 'goals': return <Goals />
    case 'avatars': return <Avatars />
    case 'hall-of-fame': return <section className="cp__fame"><Award /><div><small>היכל התהילה</small><b>נועה</b><span>מובילה עם <span className="num">340</span> נקודות</span></div></section>
    case 'announcements': return <Announce initial={c.announcement} />
    case 'group-alerts': return <Groups c={c} />
    case 'prizes': return <Prizes prizes={c.prizes?.length ? c.prizes : [{ title: 'מקום ראשון', desc: 'טיול לכל הקבוצה' }, { title: 'מקום שני', desc: 'ארוחת פיצה' }, { title: 'מקום שלישי', desc: 'שובר לחנות ספרים' }]} />
    case 'tehillim': return <Real make={() => <TehillimPublicCard c={sample(c)} me="את/ה" peek />} />
    case 'wheel': return <Real make={() => <WheelPublicCard c={sample(c)} me="את/ה" peek />} />
    case 'raffle': return <Real make={() => <RafflePublicCard c={sample(c)} me="את/ה" peek feed={[{ id: 'a', name: 'את/ה' }, { id: 'b', name: 'את/ה' }, { id: 'c', name: 'נועה' }, { id: 'd', name: 'איתי' }, { id: 'e', name: 'שירה' }, { id: 'f', name: 'נועה' }]} />} />
  }
}
/** a real card that reads its store on mount: empty the store first, once */
function Real({ make }: { make: () => ReactNode }) { const [n] = useState(make); return <>{n}</> }

const Burst = ({ k, t }: { k: number; t: string }) => (k ? <span key={k} className="cp__burst num" aria-hidden="true">{t}</span> : null)
const task = (over: Partial<Task>): Task => ({ id: 'x', kind: 'good-deed', title: '', points: 10, repeat: 'daily', approval: 'auto', active: true, ...over })

function Daily() {
  const [done, setDone] = useState(0)
  const [end] = useState(() => new Date(Date.now() + 6 * 3600_000 + 12 * 60_000).toISOString())
  const [now, setNow] = useState(Date.now())
  useEffect(() => { const i = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(i) }, [])
  return (
    <div className="pk__rel">
      <DailyChallengeCard task={task({ title: 'להתקשר לסבא וסבתא ולשאול מה שלומם', points: 10, special: true })} demo={false} endsAt={end} now={now} live={!done} kind="report" onDo={() => setDone(Date.now())} />
      <Burst k={done} t="+20" />
      {done > 0 && <p className="pk__ok" role="status">✓ נשלח! קיבלת נקודות כפולות על האתגר של היום.</p>}
    </div>
  )
}

function Surprise() {
  const [open, setOpen] = useState(false)
  return (
    <section className="cp__sec">
      <div className="cp__sech"><h2>מה עושים היום?</h2><button className="cp__surp" disabled={open} onClick={() => setOpen(true)}><Gift size={17} /> הפתעה יומית</button></div>
      {open ? <div className="pk__gift" role="status"><span>🎁</span><b>הפתעה! קיבלת 5 נקודות בונוס</b><small>מחר מחכה הפתעה חדשה.</small></div> : <p className="pk__hint">👆 לחיצה אחת ביום מגלה מה מחכה לכם.</p>}
    </section>
  )
}

function TaskCard({ t, tags, quiz, onDo, done, burst }: { t: Task; tags?: ReactNode; quiz?: boolean; onDo: () => void; done: boolean; burst: number }) {
  return (
    <article className={`cp__task${tags ? ' is-flash' : ''}`} style={{ ['--c' as string]: 'var(--coral)', ['--i' as string]: 0 }}>
      <div className="cp__taskhead"><KindIcon kind={t.kind} size={52} /><span className="cp__pts num">+{t.points}</span></div>
      <h3>{t.title}</h3>
      {tags && <div className="md-tags">{tags}</div>}
      <p>{t.description}</p>
      {quiz ? <button className="cp__do cp__do--quiz" disabled={done} onClick={onDo}><Lightbulb size={18} strokeWidth={2.6} /> {done ? 'ענית' : 'לענות'}</button>
        : <button className="cp__do" disabled={done} onClick={onDo}><Check size={18} strokeWidth={3} /> {done ? 'דווח ✓' : 'עשיתי!'}</button>}
      <Burst k={burst} t={`+${t.points}`} />
    </article>
  )
}

function Flash() {
  const [end] = useState(() => Date.now() + 42 * 60_000 + 15_000)
  const [now, setNow] = useState(Date.now())
  const [b, setB] = useState(0)
  useEffect(() => { const i = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(i) }, [])
  const left = Math.max(0, end - now), mm = Math.floor(left / 60_000), ss = Math.floor((left % 60_000) / 1000)
  return (
    <div className="cp__tasks pk__one">
      <TaskCard t={task({ title: 'לעזור בהכנת ארוחת ערב', points: 30, description: 'רק בשעה הקרובה: נקודות כפולות!' })} done={!!b} burst={b} onDo={() => setB(Date.now())}
        tags={<span className="md-flash" role="timer"><Zap aria-hidden="true" /> משימת בזק · <span className="num">{mm}:{String(ss).padStart(2, '0')}</span></span>} />
    </div>
  )
}

function QuizEx() {
  const [pick, setPick] = useState<number | null>(null)
  const opts = ['8', '36', '44', '28'], right = 1
  return (
    <section className="cp__card">
      <div className="cp__cardh"><h2><Lightbulb /> שאלת חידון</h2><span className="md-quizt">חידון · תשובה אחת</span></div>
      <p className="pk__big">כמה נרות מדליקים בסך הכול בשמונת ימי חנוכה (בלי השמש)?</p>
      <div className="pk__opts">{opts.map((o, i) => <button key={o} type="button" disabled={pick !== null} onClick={() => setPick(i)} className={pick === null ? '' : i === right ? 'is-right' : i === pick ? 'is-wrong' : ''}>{o}</button>)}</div>
      {pick !== null && <p className="pk__ok" role="status">{pick === right ? '✓ נכון! +15 נקודות' : 'לא נכון הפעם. התשובה הנכונה: 36'}</p>}
    </section>
  )
}

const BADGES = [['🌱', 'מעשה ראשון', 1], ['🔥', '3 דיווחים', 3], ['⭐', '5 דיווחים', 5], ['🏆', '10 דיווחים', 10]] as const
function Achievements() {
  const [n, setN] = useState(2)
  const [fresh, setFresh] = useState('')
  const add = () => { const next = n + 1; const b = BADGES.find((x) => x[2] === next); setN(next); setFresh(b ? b[1] : '') }
  return (
    <section className="cp__card">
      <div className="cp__cardh"><h2>🏅 ההישגים שלי</h2><span className="pk__muted num">{n} דיווחים</span></div>
      <div className="pk__badges">{BADGES.map(([e, l, need]) => <span key={l} className={n >= need ? (fresh === l ? 'is-new' : '') : 'is-off'}>{e}<small>{l}</small></span>)}</div>
      {fresh && <p className="pk__ok" role="status">🎉 תג חדש: {fresh}!</p>}
      <button type="button" className="cp__do" onClick={add} disabled={n >= 10}><Check size={18} /> דיווח על מעשה טוב</button>
    </section>
  )
}

function Milestones() {
  const [v, setV] = useState(212)
  const [hit, setHit] = useState(0)
  const steps = [100, 250, 500]
  const add = () => { const next = Math.min(500, v + 50); const h = steps.find((s) => v < s && next >= s); setV(next); if (h) setHit(h) }
  return (
    <section className="cp__card">
      <div className="cp__cardh"><h2>🎯 אבני דרך של כל הקמפיין</h2></div>
      <p className="pk__big num">{v} מעשים טובים</p>
      <div className="pk__bar"><i style={{ width: `${Math.min(100, (v / 500) * 100)}%` }} /></div>
      <div className="pk__steps">{steps.map((s) => <span key={s} className={v >= s ? 'is-on' : ''}>{v >= s ? '✓ ' : ''}{s}</span>)}</div>
      {hit > 0 && <p key={hit} className="pk__ok" role="status">🎉 הגענו ל-{hit}! כל הכבוד לכולם.</p>}
      <button type="button" className="cp__do" onClick={add} disabled={v >= 500}>+50 מעשים</button>
    </section>
  )
}

function Streak() {
  const [d, setD] = useState(3)
  const days = ['א', 'ב', 'ג', 'ד', 'ה', 'ו', 'ש']
  return (
    <section className="cp__card">
      <div className="cp__cardh"><h2>🔥 <span className="num">{d}</span> ימים ברצף</h2></div>
      <div className="pk__days">{days.map((x, i) => <span key={x} className={i < d ? 'is-on' : ''}>{i < d ? '🔥' : x}</span>)}</div>
      <p className="pk__hint">{d >= 7 ? 'שבוע שלם ברצף! 👑' : 'עוד מעשה אחד היום, והרצף ממשיך.'}</p>
      <button type="button" className="cp__do" onClick={() => setD((x) => Math.min(7, x + 1))} disabled={d >= 7}><Check size={18} /> עשיתי היום</button>
    </section>
  )
}

function Goals() {
  const [goal, setGoal] = useState(100)
  const [v, setV] = useState(60)
  return (
    <section className="cp__card">
      <div className="cp__cardh"><h2>🎯 היעד שלי</h2></div>
      <div className="pk__seg" role="group" aria-label="בחירת יעד">{[50, 100, 200].map((g) => <button key={g} type="button" aria-pressed={goal === g} onClick={() => setGoal(g)}>{g}</button>)}</div>
      <p className="pk__big num">{Math.min(v, goal)} מתוך {goal} נקודות</p>
      <div className="pk__bar"><i style={{ width: `${Math.min(100, (v / goal) * 100)}%` }} /></div>
      <p className="pk__hint">{v >= goal ? '🎉 הגעת ליעד! רוצה יעד חדש?' : `עוד ${goal - v} נקודות ליעד`}</p>
      <button type="button" className="cp__do" onClick={() => setV((x) => x + 10)}><Check size={18} /> דיווח (+10)</button>
    </section>
  )
}

const PEOPLE = [['נועה', 340], ['איתי', 295], ['שירה', 260], ['דוד', 210], ['מיכל', 180]] as const
function Avatars() {
  const [on, setOn] = useState(true)
  return (
    <section className="cp__card">
      <div className="cp__cardh"><h2>🏆 המובילים</h2><label className="pk__sw"><input type="checkbox" checked={on} onChange={(e) => setOn(e.target.checked)} /> דמויות</label></div>
      <ol className="pk__list">{PEOPLE.map(([n, p], i) => <li key={n} className="pk__row"><span className="pk__rank num">{i + 1}</span>{on ? <NameAvatar name={n} size={32} /> : <span className="pk__letter">{n[0]}</span>}<b>{n}</b><em className="num">{p}</em></li>)}</ol>
    </section>
  )
}

function Announce({ initial }: { initial?: string }) {
  const [t, setT] = useState(initial || 'מחר ב-18:00 חלוקת פרסים באולם. מביאים חבר!')
  return (
    <>
      <div className="cp__ann"><span className="cp__annico"><Megaphone /></span><div><small>הודעה מהמארגנים</small><p>{t || '...'}</p></div></div>
      <label className="pk__try"><span>נסו לכתוב הודעה:</span><input value={t} maxLength={140} onChange={(e) => setT(e.target.value)} /></label>
    </>
  )
}

function Groups({ c }: { c: Campaign }) {
  const names = c.groups.length >= 2 ? c.groups.slice(0, 3).map((g) => g.name) : ['ארזים', 'אלונים', 'תמרים']
  const [pts, setPts] = useState(() => names.map((_, i) => 1240 - i * 30))
  const [toast, setToast] = useState<{ k: number; t: string } | null>(null)
  const order = names.map((n, i) => ({ n, p: pts[i] })).sort((a, b) => b.p - a.p)
  const last = order[order.length - 1]
  const push = () => {
    const i = names.indexOf(last.n), next = pts.map((p, j) => (j === i ? p + 80 : p))
    const passed = order.filter((x) => x.n !== last.n && x.p < next[i]).map((x) => x.n)
    setPts(next)
    if (passed.length) { setToast({ k: Date.now(), t: `🚀 קבוצת ${last.n} עקפה את ${passed[0]}!` }); setTimeout(() => setToast(null), 2600) }
  }
  return (
    <section className="cp__card pk__rel">
      {toast && <div key={toast.k} className="pk__toast" role="status">{toast.t}</div>}
      <div className="cp__cardh"><h2>מצב הקבוצות</h2></div>
      <ol className="pk__list">{order.map((x, i) => <li key={x.n} className="pk__row"><span className="pk__rank num">{i + 1}</span><b>{x.n}</b><em className="num">{x.p.toLocaleString('he-IL')}</em></li>)}</ol>
      <button type="button" className="cp__do" onClick={push}>דיווח לקבוצת {last.n} (+80)</button>
    </section>
  )
}
