/** Who it is for: a press on a line shows the real campaign page in a look that suits them, with a button to the page made for that audience. */
import { useEffect, useRef, useState } from 'react'
import { ArrowLeft } from 'lucide-react'
import { Live } from '../places/Stage'
import { still, useOnScreen } from '../places/shared'
import './aud.css'

const base = { coverUrl: '', logoUrl: '', plain: true }
const who: { t: string; d: string; href: string; look: object }[] = [
  { t: 'תנועות נוער', d: 'תחרות בין השבטים, גם כשכל חניך בבית.', href: '#/branches', look: { plain: true, name: 'המבצע של הסניף', description: 'כל מעשה טוב מקדם את השבט.', groupNames: ['נבטים', 'ניצנים', 'מעלות', 'מעפילים'] } },
  { t: 'בתי ספר', d: 'כל כיתה מוסיפה, ויעד אחד לכל בית הספר.', href: '#/schools', look: { ...base, template: 'happy', name: 'המבצע של בית הספר', description: 'כל כיתה מוסיפה, וכולנו מתקדמים.', groupNames: ['ו׳1', 'ו׳2', 'ה׳3', 'ד׳1'] } },
  { t: 'עיריות ומועצות', d: 'כל המוסדות בעיר על לוח אחד.', href: '#/for/municipalities', look: { ...base, template: 'night', name: 'עיר שעושה טוב', description: 'כל העיר למטרה אחת.', groupNames: ['בתי ספר', 'תנועות נוער', 'קהילות', 'עמותות'] } },
  { t: 'יום המעשים הטובים', d: 'יום אחד, כמה שיותר מעשים.', href: '#/for/good-deeds-day', look: { ...base, template: 'goodday', name: 'יום המעשים הטובים', description: 'כל אחד מוסיף מעשה, והמספר עולה.', groupNames: ['צפון', 'מרכז', 'דרום', 'ירושלים'] } },
  { t: 'ישיבות ומוסדות תורה', d: 'הספקים, חזרות ויעד התמדה משותף.', href: '#/for/yeshivot', look: { ...base, template: 'luxury', name: 'תחרות החזרות של הישיבה', description: 'כל סדר וכל חזרה נספרים.', groupNames: ['שיעור א׳', 'שיעור ב׳', 'שיעור ג׳', 'שיעור ד׳'] } },
  { t: 'עמותות וקהילות', d: 'מתנדבים, משפחות ושכונות ביוזמה אחת.', href: '#/for/nonprofits', look: { ...base, template: 'garden', name: 'שבוע של נתינה', description: 'כל שעה של התנדבות נספרת.', groupNames: ['איסוף מזון', 'ביקורים', 'שיפוצים', 'הסעות'] } },
]

export function Audiences() {
  const [ref, on] = useOnScreen<HTMLElement>(0.15)
  const [seen, setSeen] = useState(false)
  const [k, setK] = useState(0)
  const [held, setHeld] = useState(false)
  const phone = useRef<HTMLDivElement>(null)
  useEffect(() => { if (on) setSeen(true) }, [on])
  useEffect(() => { if (!on || held || still()) return; const t = setInterval(() => setK((x) => (x + 1) % who.length), 4600); return () => clearInterval(t) }, [on, held])
  const pick = (i: number) => { setHeld(true); setK(i) }
  return (
    <section className="aud on-ink" id="audiences" aria-labelledby="aud-title" ref={ref}>
      <svg className="aud__arc aud__arc--top" viewBox="0 0 1440 120" preserveAspectRatio="none" aria-hidden="true">
        <path d="M0 0H1440V120C1080 20 360 20 0 120Z" fill="var(--white)" />
      </svg>

      <div className="container aud__grid">
        <div className="aud__copy">
          <span className="aud__mark" aria-hidden="true">g</span>
          <h2 id="aud-title" className="h2 rv">
            למי GiveMitz
            <b>מתאימה?</b>
          </h2>
          <p className="aud__lead">בוחרים עיצוב, והקמפיין מרגיש כאילו נבנה רק בשבילכם. לכל קהל יש גם דף משלו עם כל מה שצריך לדעת.</p>
          <ul className="aud__list">
            {who.map((w, i) => (
              <li key={w.t}>
                <button type="button" aria-pressed={i === k} className={i === k ? 'is-on' : undefined} onClick={(e) => { pick(i); if (e.currentTarget.closest('section') && window.innerWidth <= 860) requestAnimationFrame(() => phone.current?.scrollIntoView?.({ block: 'nearest', behavior: still() ? 'auto' : 'smooth' })) }}>
                  <span><b>{w.t}</b><small>{w.d}</small></span><ArrowLeft aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        </div>
        <div className="aud__side" ref={phone}>
          <div className="aud__phone"><div className="aud__screen">{seen && <Live src={`${window.location.pathname}?aud=1#/c/demo`} look={{ ...who[k].look, calm: true }} width={390} title="דף קמפיין לדוגמה" />}</div></div>
          <a className="aud__more" href={who[k].href}>לעוד פרטים על {who[k].t}<ArrowLeft aria-hidden="true" /></a>
        </div>
      </div>

      <div className="container aud__foot">
        <p className="aud__fl" />
        <p className="aud__ft">ויש לכם רעיון אחר?<b>GiveMitz נבנית כדי להתאים את הקמפיין לרעיון שלכם, ולא להפך.</b></p>
        <p className="aud__fl" />
      </div>
      <svg className="aud__arc aud__arc--bot" viewBox="0 0 1440 120" preserveAspectRatio="none" aria-hidden="true">
        <path d="M0 120H1440V0C1080 100 360 100 0 0Z" fill="var(--paper)" />
      </svg>
    </section>
  )
}
