/**
 * A group chat drawn as people know it from their phones: names in colour, their own messages on their side with two ticks, pictures,
 * the time in the corner. It is an illustration with sample people, not a screenshot and not any messaging company's brand.
 */
import { useEffect, useRef, type ReactNode } from 'react'
import { CheckCheck, Forward, Mic, Plus, Smile } from 'lucide-react'
import { still } from './shared'
import './chat.css'

export interface Post { id: string; time: string; me?: boolean; from?: string; fwd?: boolean; text?: string; img?: { src: string; alt: string }; art?: ReactNode; link?: string; react?: string; day?: string }

const hue = (s: string) => [...s].reduce((n, c) => n + c.charCodeAt(0), 0) % 4

export function Bubble({ p }: { p: Post }) {
  return (
    <div className={`wa__msg${p.me ? ' is-me' : ''}`} data-post={p.id}>
      {p.fwd && <span className="wa__fwd"><Forward aria-hidden="true" />הועברה</span>}
      {p.from && <b className="wa__from" data-hue={hue(p.from)}>{p.from}</b>}
      {p.img && <img src={p.img.src} alt={p.img.alt} width={720} height={509} loading="lazy" decoding="async" />}
      {p.art}
      {p.text && <p>{p.text}</p>}
      {p.link && <span className="wa__link">{p.link}</span>}
      <span className="wa__time"><span className="num">{p.time}</span>{p.me && <CheckCheck aria-label="נקרא" />}</span>
      {p.react && <span className="wa__react">{p.react}</span>}
    </div>
  )
}

export function GroupChat({ title, members, av, posts, at }: { title: string; members: string; av: ReactNode; posts: Post[]; /** the message the chat stands at */ at?: string }) {
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = box.current, m = at ? el?.querySelector<HTMLElement>(`[data-post="${at}"]`) : null
    if (!el || !m || !el.scrollTo) return
    el.scrollTo({ top: el.scrollTop + m.getBoundingClientRect().top - el.getBoundingClientRect().top - 8, behavior: still() ? 'instant' : 'smooth' })
  }, [at, posts])
  return (
    <div className="wa">
      <div className="wa__head"><span className="wa__av" aria-hidden="true">{av}</span><span><b>{title}</b><small>{members}</small></span></div>
      <div className="wa__chat" ref={box} tabIndex={0} role="region" aria-label={`ההודעות ב${title}`}>
        {posts.map((p) => [p.day && <span key={`${p.id}-d`} className="wa__day">{p.day}</span>, <Bubble key={p.id} p={p} />])}
      </div>
      <div className="wa__bar" aria-hidden="true"><Plus /><span>הודעה<Smile /></span><Mic /></div>
    </div>
  )
}
