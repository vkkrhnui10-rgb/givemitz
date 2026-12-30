/** The story of a page in rows: what happens, in plain words, and next to it the real screen where it happens. Whole pictures only. */
import type { ReactNode } from 'react'
import { Check } from 'lucide-react'
import './rows.css'

export type Tone = 'sun' | 'sky' | 'coral' | 'spark' | 'ink'
export interface Row { when?: string; t: string; d: ReactNode; list?: string[]; tone: Tone; pic: ReactNode }
export const Rows = ({ items }: { items: Row[] }) => (
  <div className="rows">
    {items.map((x) => (
      <article key={x.t} className="rows__r">
        <div className="rows__x">{x.when && <span className="rows__w">{x.when}</span>}<h3>{x.t}</h3><p>{x.d}</p>{x.list && <ul>{x.list.map((l) => <li key={l}><Check aria-hidden="true" />{l}</li>)}</ul>}</div>
        <div className={`rows__p rows__p--${x.tone}`}>{x.pic}</div>
      </article>
    ))}
  </div>
)
type Img = { src: string; w: number; h: number; alt: string }
const Pic = ({ src, w, h, alt }: Img) => <img src={src} width={w} height={h} alt={alt} loading="lazy" decoding="async" />
/** A computer: the page as it opens in the browser at home. */
export const Pc = (p: Img) => <div className="dv-pc"><span aria-hidden="true"><i /><i /><i /></span><Pic {...p} /></div>
export const Phone = (p: Img) => <div className="dv-ph"><Pic {...p} /></div>
export const Card = ({ wide, ...p }: Img & { wide?: boolean }) => <div className={wide ? 'dv-card dv-card--wide' : 'dv-card'}><Pic {...p} /></div>
