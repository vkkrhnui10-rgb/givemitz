/** The story of a page in rows: what happens, in plain words, and next to it the real screen where it happens. Whole pictures only. */
import { PopCard } from '../../components/campaign/PopCard'
import { AvatarsOn } from '../../features/quiz/avatars'
import { useEffect, useState, type ReactNode } from 'react'
import { Check } from 'lucide-react'
import { still, useOnScreen } from './shared'
import './rows.css'

export type Tone = 'sun' | 'sky' | 'coral' | 'spark' | 'ink'
export interface Row { when?: string; t: string; d: ReactNode; list?: string[]; tone: Tone; pic: ReactNode; /** what happens there, popping over the picture in turn */ pops?: (string | [name: string, task: string, points: number])[] }
/** A report pops as the card of the real campaign page; anything else is a short note. */
function Pop({ x, at }: { x: NonNullable<Row['pops']>[number]; at: number }) {
  if (typeof x === 'string') return <span className={`rows__pop rows__pop--${at}`} aria-hidden="true">{x}</span>
  return (
    <div className={`rows__card rows__card--${at}`} inert>
      <AvatarsOn.Provider value><PopCard name={x[0]} task={x[1]} points={x[2]} tag="חדש" onHide={() => {}} /></AvatarsOn.Provider>
    </div>
  )
}
function RowItem({ x }: { x: Row }) {
  const [ref, on] = useOnScreen<HTMLElement>(0.2)
  const [seen, setSeen] = useState(false)
  const [n, setN] = useState(0)
  useEffect(() => { if (on) setSeen(true) }, [on])
  useEffect(() => {
    if (!on || !x.pops || still()) return
    const t = setInterval(() => setN((k) => k + 1), 2400)
    return () => clearInterval(t)
  }, [on, x.pops])
  // the picture waits below only where we can tell when it comes into sight
  const waits = typeof IntersectionObserver !== 'undefined' && !still()
  return (
    <article ref={ref} className={`rows__r${waits ? (seen ? ' is-in' : ' is-wait') : ''}`}>
      <div className="rows__x">{x.when && <span className="rows__w">{x.when}</span>}<h3>{x.t}</h3><p>{x.d}</p>{x.list && <ul>{x.list.map((l) => <li key={l}><Check aria-hidden="true" />{l}</li>)}</ul>}</div>
      <div className={`rows__p rows__p--${x.tone}`}>{x.pic}{x.pops && <Pop key={n} at={n % 2} x={x.pops[n % x.pops.length]} />}</div>
    </article>
  )
}
export const Rows = ({ items }: { items: Row[] }) => <div className="rows">{items.map((x) => <RowItem key={x.t} x={x} />)}</div>
type Img = { src: string; w: number; h: number; alt: string }
const Pic = ({ src, w, h, alt }: Img) => <img src={src} width={w} height={h} alt={alt} loading="lazy" decoding="async" />
/** A computer: the page as it opens in the browser at home. */
export const Pc = (p: Img) => <div className="dv-pc"><span aria-hidden="true"><i /><i /><i /></span><Pic {...p} /></div>
export const Phone = (p: Img) => <div className="dv-ph"><Pic {...p} /></div>
export const Card = ({ wide, ...p }: Img & { wide?: boolean }) => <div className={wide ? 'dv-card dv-card--wide' : 'dv-card'}><Pic {...p} /></div>
