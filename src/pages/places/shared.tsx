/** Small parts the four audience pages share: the row that links them, the questions and the closing row. */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Plus } from 'lucide-react'
import { brand } from '../../config/brand'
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

export const Faq = ({ items, title }: { items: [string, string][]; title: ReactNode }) => (
  <section className="plfaq" aria-labelledby="pl-faq">
    <div className="container plfaq__in">
      <h2 id="pl-faq" className="h2 rv">{title}</h2>
      <div>
        {items.map(([q, a], i) => (
          <details key={q} className="plfaq__i" open={i === 0}>
            <summary><span>{q}</span><Plus aria-hidden="true" /></summary>
            <p>{a}</p>
          </details>
        ))}
      </div>
    </div>
  </section>
)

export const still = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

/** True while the element is on screen, so nothing moves (or costs battery) where nobody looks. */
export function useOnScreen<T extends Element>(threshold = 0.25) {
  const ref = useRef<T>(null)
  const [on, setOn] = useState(false)
  useEffect(() => {
    if (!ref.current || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver(([e]) => setOn(e.isIntersecting), { threshold })
    io.observe(ref.current)
    return () => io.disconnect()
  }, [threshold])
  return [ref, on] as const
}
