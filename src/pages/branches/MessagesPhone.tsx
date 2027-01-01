/**
 * The branch's group as the commonarit will see it during a campaign (an illustration with sample people). Picking a kind of message
 * takes the chat there. It moves on by itself until someone picks, and never moves for people who ask for less motion.
 */
import { useEmergency } from '../../lib/emergency'
import { WAR_MESSAGE } from '../../content/emergency'
import { useEffect, useRef, useState } from 'react'
import { BarChart3, Camera, Puzzle, Rocket, Sparkles, Zap } from 'lucide-react'
import riddle from '../../assets/img/chat/riddle.webp'
import place from '../../assets/img/chat/place.webp'
import who from '../../assets/img/chat/who.webp'
import photo from '../../assets/img/ariel-photo.webp'
import { GroupChat, type Post } from '../places/Chat'

const TABS = [
  { id: 'start', i: Rocket, t: 'פתיחת הקמפיין', d: 'הקישור יוצא, וכולם בפנים' },
  { id: 'riddle', i: Puzzle, t: 'חידות בקבוצה', d: 'חידת הגיון, וזיהוי מקום' },
  { id: 'who', i: Camera, t: 'זהו את המדריך', d: 'תמונת ילדות, והשבטים מנחשים' },
  { id: 'surprise', i: Zap, t: 'כפתור הפתעה', d: 'בונוס לזמן קצר' },
  { id: 'board', i: BarChart3, t: 'עדכון דירוג', d: 'מי מוביל, ובכמה' },
  { id: 'sum', i: Sparkles, t: 'סיכום יום', d: 'המספרים, והזוכה בהגרלה' },
]

const POSTS: Post[] = [
  { id: 'tease', day: 'מוצאי שבת', me: true, time: '21:10', text: 'שבוע טוב סניף ❤️‍🔥\nהחשיפה של המבצע הענק מחר ב-10:00 😁😁\nבינתיים תשארו מסוקרנים 😉', react: '👀 14' },
  { id: 'start', day: 'יום ראשון', me: true, time: '10:00', text: '🚨 זה קורה עכשיו! 🚨\nכל הסניף יוצא למבצע תהילים ומעשים טובים, לחיזוק העם ולהצלחה במלחמה 🇮🇱\n\nמה עושים?\n📖 אומרים פרקי תהילים\n🤝 עושים מעשים טובים: עזרה בבית, ביקור אצל מי שלבד, חסד לשכנים\n📲 נכנסים לקישור, בוחרים שם ושבט, ואחרי כל פרק או מעשה לוחצים "עשיתי!"\n\nכל דיווח מצטרף למספר של כל הסניף ומקדם גם את השבט שלכם.\n\n🍕 כל יום מגש פיצה לזוכה בהגרלה היומית\n🔥 ערב צ׳יפס ונקניקיות לשבט המוביל\n\nכל פרק וכל מעשה נחשבים. יוצאים לדרך יחד 💪', link: 'כניסה לקמפיין של הסניף', react: '🔥 32' },
  { id: 'r1', from: 'מדריכת מעלות', time: '10:02', text: 'מעלות!!! מי נכנסת ראשונה? 😍' },
  { id: 'r1b', from: 'יואב · מעוז', time: '10:03', text: 'מעוז לוקחים את זה, תרשמו 💪🔥', react: '💪 9' },
  { id: 'r1c', from: 'אמא של הילה', time: '10:11', text: 'איזה רעיון טוב! היא לא מפסיקה להגיד תהילים מהבוקר 🙏', react: '❤️ 18' },
  { id: 'riddle', me: true, time: '16:00', text: '🔥 פינת החידות היומית 🔥\nמי שעונה באתר לפני ההגרלה מקבל על כל תשובה נכונה כרטיס להגרלה ו-10 נקודות לשבט!' },
  { id: 'q1', me: true, time: '16:00', img: { src: riddle, alt: 'חידת הגיון: לחוואי יש 15 פרות, כל הפרות מלבד 8 מתות, כמה נשארו?' } },
  { id: 'q2', me: true, time: '16:01', img: { src: place, alt: 'זהו את המקום בקריה: תמונה של רחבה עם ספסלי עץ וגגון' } },
  { id: 'r2', from: 'שירה · ניצנים', time: '16:03', text: 'עניתי באתר!! 🙌' },
  { id: 'r2b', from: 'מדריך מעוז', time: '16:05', text: 'רמז למקום: עברתם שם בדרך לסניף 👀' },
  { id: 'r2c', from: 'תמר · מעפילים', time: '16:07', text: 'זה הרחבה החדשה!!! 😍', react: '🤫 6' },
  { id: 'who', me: true, time: '17:30', img: { src: who, alt: 'זהו את המדריך: תמונת תינוק, הפנים מטושטשות' }, text: 'מי המדריך שבתמונה? 👶\nהשבט הראשון שמנחש נכון באתר לוקח 100 נקודות', react: '😂 27' },
  { id: 'w2', from: 'איתי · נבטים', time: '17:32', text: 'אני בטוח שזה המדריך שלנו 😂😂' },
  { id: 'w3', from: 'מדריכת ניצנים', time: '17:33', text: 'בלי לחשוף בקבוצה! עונים באתר 🤭' },
  { id: 'surprise', me: true, time: '19:00', text: '⚡ כפתור הפתעה!\nנפתח עכשיו לעשר דקות. מי שנכנס ולוחץ מקבל 30 נקודות בונוס לשבט.', link: 'ללחיצה' },
  { id: 'board', day: 'יום שני', me: true, time: '15:00', text: 'עדכון דירוג 📊\n1. מעוז 4,120\n2. מעלות 3,980\n3. ניצנים 3,410\n\nבין הראשון לשני רק 140 נקודות. הכל פתוח!' },
  { id: 'sum', me: true, time: '22:00', art: <span className="wa__card"><small>סיכום יום 2</small><b className="num">8,667</b><span>פרקי תהילים</span><b className="num">131</b><span>מעשים טובים</span></span>, text: 'שמעו, מספרים כאלה זה באמת וואו אחד ענק 👏\n8,667 פרקי תהילים ו-131 מעשים טובים ביומיים 🫢\n\nהזוכה הגדול: נועם משבט מעוז 🏆\nמגש פיצה מפנק 🍕\nכל הכרטיסים מתאפסים, לכולם יש סיכוי 🤩', react: '❤️ 41' },
  { id: 's2', from: 'אבא של נועם', time: '22:04', text: 'כל הכבוד לצוות, הילד לא מפסיק לדבר על זה 👏', react: '🙏 23' },
  { id: 's3', from: 'שירה · ניצנים', time: '22:05', text: 'מחר אנחנו עוקפות!! 🚀' },
]

export function MessagesPhone({ group = 'קבוצת הסניף' }: { group?: string }) {
  const war = useEmergency()
  const posts = war ? POSTS.map((x) => (x.id === 'start' ? { ...x, text: WAR_MESSAGE(war) } : x)) : POSTS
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
    const t = setTimeout(() => setCur((c) => (c + 1) % TABS.length), 5600)
    return () => clearTimeout(t)
  }, [cur, auto, paused, seen])

  const pick = (i: number) => { setAuto(false); setCur(i) }
  const onKey = (e: React.KeyboardEvent) => {
    const k = e.key
    if (!['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(k)) return
    e.preventDefault()
    const n = k === 'Home' ? 0 : k === 'End' ? TABS.length - 1 : (cur + (k === 'ArrowDown' || k === 'ArrowLeft' ? 1 : -1) + TABS.length) % TABS.length
    pick(n)
    root.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[n]?.focus()
  }
  const m = TABS[cur]

  return (
    <div ref={root} className="mph" onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)} onFocus={() => setPaused(true)} onBlur={() => setPaused(false)}>
      <div className="mph__list" role="tablist" aria-orientation="vertical" aria-label="סוגי הודעות" onKeyDown={onKey}>
        {TABS.map((x, i) => (
          <button key={x.id} id={`mph-t-${x.id}`} role="tab" aria-selected={i === cur} aria-controls="mph-panel" tabIndex={i === cur ? 0 : -1} onClick={() => pick(i)} className="mph__tab">
            <span className="mph__ic" aria-hidden="true"><x.i /></span>
            <span><b>{x.t}</b><small>{x.d}</small></span>
            {i === cur && auto && !paused && seen && <i className="mph__bar" aria-hidden="true" key={cur} />}
          </button>
        ))}
      </div>
      <div className="mph__phone">
        <span className="mph__tag">דוגמה להמחשה</span>
        <div className="mph__screen" id="mph-panel" role="tabpanel" aria-labelledby={`mph-t-${m.id}`}>
          <GroupChat title={group} members="98 משתתפים מחוברים" av={<img src={photo} alt="" />} posts={posts} at={m.id} />
        </div>
      </div>
    </div>
  )
}
