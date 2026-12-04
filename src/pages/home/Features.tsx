import { useState } from 'react'
import { Bell, Check, ChevronDown, Crown, Gift, ListChecks, Smartphone, Trophy, UserPlus, X } from 'lucide-react'
import { Avatar } from '../../components/campaign/widgets'
import './features.css'

const features = [
  { id: 'rank', icon: Trophy, title: 'דירוג קבוצות ויחידים', text: 'טבלה חיה שמתעדכנת עם כל דיווח, קבוצות מול קבוצות. ואפשר להקרין אותה על מסך גדול באירוע, עם QR להצטרפות.' },
  { id: 'tasks', icon: ListChecks, title: 'משימות ודיווחים', text: 'משימות קבועות, יומיות או אישיות. המשתתף מדווח בשתי לחיצות, והמנהל מאשר אחד־אחד או הכול יחד.' },
  { id: 'surprise', icon: Gift, title: 'הפתעות ואתגרים', text: 'משימת בזק, כפתור הפתעה יומי או בונוס לקבוצה שמתאמצת. מדליקים כשהקצב יורד, ומכבים בלחיצה.' },
  { id: 'fame', icon: Crown, title: 'היכל תהילה ותעודות', text: 'מי שהתמיד, מי שהוביל ומי שהפתיע. וכל משתתף יכול להוריד תעודת השתתפות עם הנקודות שלו.' },
  { id: 'profiles', icon: Smartphone, title: 'כמה פרופילים, מכשיר אחד', text: 'אחים באותו טלפון או כיתה על טאבלט אחד. בוחרים פרופיל קיים או יוצרים חדש ממש בזמן הדיווח.' },
  { id: 'alerts', icon: Bell, title: 'התראות פעילות', text: 'עדכונים שמחזירים את כולם פנימה: קבוצה שעקפה, יעד שנחצה, הפתעה שנפתחה.' },
]

function Visual({ id }: { id: string }) {
  switch (id) {
    case 'rank':
      return (
        <div className="fv fv--rank" key={id}>
          <p className="fv__h">המובילים בקבוצת ארזים</p>
          {[
            ['יוסף מ.', 340, 100],
            ['דוד ר.', 295, 86],
            ['הראל ט.', 260, 76],
            ['אביתר ש.', 180, 53],
          ].map(([name, pts, w], i) => (
            <div className="fv__person" key={name as string} style={{ ['--i' as string]: i }}>
              <span className="fv__place num">{i + 1}</span>
              <Avatar name={name as string} color="spark" size={36} />
              <span className="fv__pname">{name as string}</span>
              <span className="fv__pbar"><span style={{ width: `${w}%` }} /></span>
              <span className="fv__ppts num">{pts as number}</span>
            </div>
          ))}
        </div>
      )
    case 'tasks':
      return (
        <div className="fv fv--tasks" key={id}>
          <div className="fv__bulk">
            <span><b className="num">12</b> דיווחים ממתינים לאישור</span>
            <span className="fv__bulk-btn">
              <Check aria-hidden="true" /> אישור הכול
            </span>
          </div>
          {[
            ['נועם ק.', 'ביקור אצל קשיש בשכונה', 'coral'],
            ['אורי ב.', 'איסוף מזון לנזקקים', 'sky'],
            ['איתי ל.', 'הכנת כריכים לחיילים', 'sun'],
          ].map(([who, what, c], i) => (
            <div className="fv__report" key={who} style={{ ['--i' as string]: i }}>
              <Avatar name={who} color={c} size={38} />
              <span className="fv__rtxt">
                <b>{who}</b>
                <small>{what}</small>
              </span>
              <span className="fv__ract">
                <span className="fv__no" aria-label="דחייה"><X /></span>
                <span className="fv__yes" aria-label="אישור"><Check /></span>
              </span>
            </div>
          ))}
          <p className="fv__demo-note">בשלב זה, פעולות אישור מוצגות כהדגמה בלבד.</p>
        </div>
      )
    case 'surprise':
      return (
        <div className="fv fv--surprise" key={id}>
          <div className="fv__gift">
            <span className="fv__gift-ic"><Gift /></span>
            <p className="fv__gift-t">הפתעה נפתחה!</p>
            <p className="fv__gift-s">בונוס כפול על כל משימה, עד 20:00</p>
            <span className="fv__gift-timer num">00:47:12</span>
          </div>
          <div className="fv__raffle">
            <span>הגרלה בין המדווחים השבוע</span>
            <b className="num">128 כרטיסים</b>
          </div>
        </div>
      )
    case 'fame':
      return (
        <div className="fv fv--fame" key={id}>
          {[
            ['המתמיד', 'שמואל ג.', '30 ימים ברצף', 'mint'],
            ['המוביל', 'יוסף מ.', '1,120 נקודות', 'spark'],
            ['המפתיע', 'משפחת כהן', '14 מעשים בשבוע', 'sky'],
          ].map(([title, who, stat, c], i) => (
            <div className="fv__badge" key={title} style={{ ['--c' as string]: `var(--${c})`, ['--i' as string]: i }}>
              <span className="fv__medal"><Crown /></span>
              <span className="fv__btitle">{title}</span>
              <b>{who}</b>
              <small>{stat}</small>
            </div>
          ))}
        </div>
      )
    case 'profiles':
      return (
        <div className="fv fv--profiles" key={id}>
          <p className="fv__h">מי מדווח עכשיו?</p>
          <div className="fv__pgrid">
            {[
              ['אריאל', 'sky'],
              ['יונתן', 'sun'],
              ['אליה', 'mint'],
            ].map(([nme, c], i) => (
              <span key={nme} className={`fv__prof ${i === 0 ? 'is-on' : ''}`} style={{ ['--i' as string]: i }}>
                <Avatar name={nme} color={c} size={54} />
                {nme}
              </span>
            ))}
            <span className="fv__prof fv__prof--new">
              <span className="fv__plus"><UserPlus /></span>
              פרופיל חדש
            </span>
          </div>
          <span className="fv__pcta">המשך לדיווח בתור אריאל</span>
        </div>
      )
    default:
      return (
        <div className="fv fv--alerts" key={id}>
          {[
            ['קבוצת אלונים עקפה אתכם!', 'עוד 40 נקודות ואתם חוזרים לראש', 'sky'],
            ['חצינו את 1,000 המעשים', 'חצי מהיעד, 12 ימים לפני הסוף', 'mint'],
            ['הפתעה חדשה נפתחה', 'בונוס כפול לשעה הקרובה', 'sun'],
          ].map(([t, s, c], i) => (
            <div className="fv__alert" key={t} style={{ ['--c' as string]: `var(--${c})`, ['--i' as string]: i }}>
              <span className="fv__aic"><Bell /></span>
              <span>
                <b>{t}</b>
                <small>{s}</small>
              </span>
              <span className="fv__atime">עכשיו</span>
            </div>
          ))}
        </div>
      )
  }
}

export function Features() {
  const [open, setOpen] = useState(0)
  return (
    <section className="feat" id="features" aria-labelledby="feat-title">
      <div className="container">
        <div className="feat__head">
          <h2 id="feat-title" className="h2 rv" style={{ ['--i' as string]: 1 }}>
            כל מה שמבצע חי
            <b>צריך כדי לרוץ.</b>
          </h2>
        </div>
        <div className="feat__grid">
          <ul className="feat__list rv">
            {features.map((f, i) => {
              const Icon = f.icon
              const on = open === i
              return (
                <li key={f.id} className={`feat__item ${on ? 'is-on' : ''}`}>
                  <button className="feat__btn" aria-expanded={on} aria-controls={`feat-${f.id}`} onClick={() => setOpen(i)}>
                    <span className="feat__ic"><Icon /></span>
                    <span className="feat__t">{f.title}</span>
                    <ChevronDown className="feat__chev" aria-hidden="true" />
                  </button>
                  <div className="feat__body" id={`feat-${f.id}`} role="region">
                    <p>{f.text}</p>
                    <div className="feat__inline-visual">{on && <Visual id={f.id} />}</div>
                  </div>
                </li>
              )
            })}
          </ul>
          <div className="feat__visual rv" style={{ ['--i' as string]: 1 }} aria-hidden="true">
            <Visual id={features[open].id} />
          </div>
        </div>
      </div>
    </section>
  )
}
