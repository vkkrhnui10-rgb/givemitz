/** Small parts the four audience pages share: the row that links them, the questions and the closing row. */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Plus } from 'lucide-react'
import { brand } from '../../config/brand'
import step1 from '../../assets/img/real/step-1.webp'
import step2 from '../../assets/img/real/step-2.webp'
import step3 from '../../assets/img/real/step-3.webp'
import './places.css'

export type Place = 'branches' | 'schools' | 'city' | 'day'
const PLACES: { id: Place; href: string; t: string }[] = [
  { id: 'branches', href: '#/branches', t: 'לסניפים' },
  { id: 'schools', href: '#/schools', t: 'לבתי ספר' },
  { id: 'city', href: '#/for/municipalities', t: 'לעיריות ולמועצות' },
  { id: 'day', href: '#/for/good-deeds-day', t: 'ליום המעשים הטובים' },
]
export function PlacesNav({ here }: { here: Place }) {
  const row = useRef<HTMLUListElement>(null)
  // on a phone the row is wider than the screen: start with the current page in view
  useEffect(() => { const u = row.current, a = u?.querySelector<HTMLElement>('[aria-current]'); if (u && a) u.scrollLeft += a.getBoundingClientRect().left - (u.getBoundingClientRect().left + (u.clientWidth - a.offsetWidth) / 2) }, [here])
  return (
    <nav className="plnav" aria-label="GiveMitz לפי מקום">
      <div className="container">
        <ul ref={row}>{PLACES.map((p) => <li key={p.id}><a href={p.href} aria-current={p.id === here ? 'page' : undefined}>{p.t}</a></li>)}</ul>
      </div>
    </nav>
  )
}

/** Opens WhatsApp to GiveMitz with the first message already written. */
export const waTo = (text: string) => `${brand.waHref}?text=${encodeURIComponent(text)}`

/** The questions and the closing card, as on the home page. */
export const Faq = ({ items }: { items: [string, string][] }) => (
  <section className="faq" aria-labelledby="pl-faq">
    <div className="container faq__grid">
      <div className="faq__side"><h2 id="pl-faq" className="h2 rv">שאלות<b>נפוצות.</b></h2></div>
      <div className="faq__list rv">
        {items.map(([q, a], i) => (
          <details key={q} className="faq__item" open={i === 0}>
            <summary><span>{q}</span><span className="faq__pm" aria-hidden="true"><Plus /></span></summary>
            <p>{a}</p>
          </details>
        ))}
      </div>
    </div>
  </section>
)
export const Final = ({ t, b, p, children }: { t: ReactNode; b: ReactNode; p: ReactNode; children: ReactNode }) => (
  <section className="final pl-final" aria-labelledby="pl-final">
    <div className="container">
      <div className="final__card">
        <span className="final__mark" aria-hidden="true">g</span>
        <div className="final__text"><h2 id="pl-final" className="final__h">{t}<b>{b}</b></h2></div>
        <div className="final__act"><p className="final__who">{p}</p>{children}</div>
      </div>
    </div>
  </section>
)

/** Ink section under the stage; it ends in the same arc the home page has. */
export const Ink = ({ id, children }: { id: string; children: ReactNode }) => (
  <section className="pl-ink" aria-labelledby={id}>
    <div className="container">{children}</div>
    <svg className="pl-ink__arc" viewBox="0 0 1440 120" preserveAspectRatio="none" aria-hidden="true"><path d="M0 0H1440V20C1080 125 360 125 0 20Z" fill="var(--ink)" /></svg>
  </section>
)

/** What it is and how it works, in three real screens: the wizard, the missions, the reports that wait for a yes. */
export function How({ id, what, who, head }: { id: string; what: ReactNode; /** who joins: "החניכים", "התלמידים" */ who: string; /** who approves */ head: string }) {
  const steps: [string, string, string, string][] = [
    [step1, 'עונים על חמש שאלות, והאתר מוכן', 'בוחרים מה מעודדים, מי משתתף ולכמה זמן. מקבלים אתר עם השם, המשימות והקבוצות שלכם. את הכל אפשר לשנות.', 'שאלון ההקמה בטלפון'],
    [step2, `שולחים קישור, ו${who} מדווחים`, 'נכנסים מהוואטסאפ, בוחרים שם וקבוצה, ולוחצים "עשיתי!" על מה שעשו. בלי אפליקציה, בלי מייל ובלי סיסמה.', 'המשימות בדף הקמפיין, עם כפתור עשיתי'],
    [step3, `${head} מאשרים, וכולם רואים`, 'כל אישור מוסיף נקודות לקבוצה ומקרב את כולם ליעד. הטבלה, האחוזים והמסך הגדול מתעדכנים לבד.', 'רשימת הדיווחים שמחכים לאישור'],
  ]
  return (
    <>
      <div className="pl-how__h"><h2 id={id} className="h2 rv">מה זה בעצם?<b>אתר מבצע משלכם.</b></h2><p>{what}</p></div>
      <ol className="pl-how">
        {steps.map(([img, t, d, alt], i) => <li key={t}><div className="pl-how__p"><img src={img} alt={alt} width={560} height={933} loading="lazy" decoding="async" /></div><span className="num">{i + 1}</span><h3>{t}</h3><p>{d}</p></li>)}
      </ol>
    </>
  )
}

export const still = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

/** True while the element is on screen, so nothing moves (or costs battery) where nobody looks. */
export function useOnScreen<T extends Element>(threshold = 0.25, /** how far before it comes into sight */ early = '0px') {
  const ref = useRef<T>(null)
  const [on, setOn] = useState(false)
  useEffect(() => {
    if (!ref.current || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver(([e]) => setOn(e.isIntersecting), { threshold, rootMargin: early })
    io.observe(ref.current)
    return () => io.disconnect()
  }, [threshold, early])
  return [ref, on] as const
}

export const fmt = (n: number, d = 0) => new Intl.NumberFormat('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }).format(n)
