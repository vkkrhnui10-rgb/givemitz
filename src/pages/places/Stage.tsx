/**
 * The product itself, not a drawing of it: the real campaign page (the example campaign), on a computer and on a phone, dressed with the
 * name and the groups the visitor types (src/lib/framedDraft.ts). It runs live: clock, goal, deeds that pop up. A press opens it.
 */
import { useEffect, useRef, useState } from 'react'
import { useOnScreen, still } from './shared'
import first from '../../assets/img/stage/first.json'

/** A still of each opening screen, in sight from the first moment; the live page takes its place once it is ready (e2e/scripts/stage-stills.py). */
const STILLS = import.meta.glob<string>('../../assets/img/stage/*.webp', { eager: true, query: '?url', import: 'default' })
/** The same pictures 14 pixels wide, as text (written by the same script). */
const FIRST = first as Record<string, string>
export type Still = 'branches' | 'schools' | 'remote' | 'city' | 'day' | 'home' | 'fx1' | 'fx2' | 'gd'

interface Screen { src: string; look: object }

/** One framed page at its true width, scaled to the place it has here. */
export function Live({ src, look, width, tour, at, title, pic, open = false }: Screen & { /** the still that stands here until the page is ready */ pic?: Still; width: number; tour?: boolean; /** already in use (inside a window the visitor opened) */ open?: boolean; /** opens standing at this part of the page */ at?: string; title: string }) {
  const box = useRef<HTMLDivElement>(null), frame = useRef<HTMLIFrameElement>(null)
  const [size, setSize] = useState<{ k: number; h: number } | null>(null)
  const [ready, setReady] = useState(false)
  // a demo works like the real page once pressed. Until then the finger scrolls our page and not the one inside the phone.
  const [used, setUsed] = useState(open)
  useEffect(() => {
    const el = box.current
    if (!used || open || !el || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver(([e]) => { if (!e.isIntersecting) setUsed(false) })
    io.observe(el)
    return () => io.disconnect()
  }, [used, open])
  const last = useRef(look); last.current = look
  // A screen that has its picture stays a picture: the page behind it is loaded only when somebody presses it or types into it.
  // The first screen of the home page is the exception, its live cards are what it shows.
  const [on, setOn] = useState(() => open || '__gmStills' in window || !pic || pic === 'home' || !STILLS[`../../assets/img/stage/${pic}-${width > 800 ? 'pc' : 'ph'}.webp`])
  const firstLook = useRef(JSON.stringify(look))
  useEffect(() => { if (JSON.stringify(look) !== firstLook.current) setOn(true) }, [look])
  const dress = () => frame.current?.contentWindow?.postMessage({ t: 'gm-draft', draft: last.current }, window.location.origin)
  useEffect(() => {
    const el = box.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => el.clientWidth && setSize({ k: el.clientWidth / width, h: (el.clientHeight * width) / el.clientWidth }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [width])
  useEffect(() => {
    let wait = 0
    const on = (e: MessageEvent) => { if (e.origin === window.location.origin && e.source === frame.current?.contentWindow && e.data?.t === 'gm-ready') {
      dress()
      // "Ready" means it can take a look, not that the page is drawn: the picture stays until the campaign's name stands there.
      const t0 = Date.now()
      clearInterval(wait)
      wait = window.setInterval(() => {
        const d = frame.current?.contentDocument
        if ((d?.querySelector('h1') && !d.querySelector('.cp-wait')) || Date.now() - t0 > 6000) { clearInterval(wait); dress(); wait = window.setTimeout(() => setReady(true), 300) }
      }, 120)
    } }
    window.addEventListener('message', on)
    return () => { window.removeEventListener('message', on); clearInterval(wait) }
  }, [])
  const key = JSON.stringify(look)
  useEffect(() => { const t = setTimeout(dress, 120); return () => clearTimeout(t) }, [key])
  useEffect(() => {
    if (!at || !ready) return
    const stand = () => { const w = frame.current?.contentWindow, el = frame.current?.contentDocument?.querySelector(at); if (w && el) w.scrollTo({ top: el.getBoundingClientRect().top + w.scrollY - 84, behavior: 'instant' }) }
    stand()
    const t = [300, 1200].map((ms) => setTimeout(stand, ms))
    return () => t.forEach(clearTimeout)
  }, [at, ready, key])
  // the phone walks through the page by itself: the opening, the results, the missions, and back
  useEffect(() => {
    if (!tour || used || !ready || still()) return
    let i = 0
    const t = setInterval(() => {
      const w = frame.current?.contentWindow, d = frame.current?.contentDocument
      if (!w || !d) return
      i = (i + 1) % 3
      const at = i === 0 ? null : d.querySelector(i === 1 ? '.cp__board' : '#tasks, .cp__tasks, .cp__sec')
      w.scrollTo({ top: at ? at.getBoundingClientRect().top + w.scrollY - 70 : 0, behavior: 'smooth' })
    }, 5200)
    return () => clearInterval(t)
  }, [tour, used, ready])
  // The blurred first look is part of the page's own code, so there is never an empty white screen while the picture is on its way.
  const name = pic && `${pic}-${width > 800 ? 'pc' : 'ph'}`
  return (
    <div className={`stg-live${ready ? ' is-on' : ''}`} ref={box} style={name && FIRST[name] ? { background: `url(${FIRST[name]}) 0 0 / cover no-repeat` } : undefined}>
      {name && STILLS[`../../assets/img/stage/${name}.webp`] && <img src={STILLS[`../../assets/img/stage/${name}.webp`]} alt="" decoding="async" fetchPriority="high" onLoad={(e) => { if (e.currentTarget.naturalWidth <= 2) setOn(true) }} onError={() => setOn(true)} />}
      {on && size && <iframe ref={frame} title={title} src={src} inert={!used} style={{ width, height: size.h, transform: `scale(${size.k})` }} />}
      {ready && !used && (!pic || pic === 'home') && <button type="button" className="stg-try" aria-label={`לחצו ונסו: ${title}`} onClick={() => { setOn(true); setUsed(true); requestAnimationFrame(() => frame.current?.focus()) }} />}
    </div>
  )
}

const url = (hash: string, id: string) => `${window.location.pathname}?stage=${id}${hash}`

export function Stage({ page, wide, phone, open = '#/c/demo' }: { /** the look of both screens */ page?: object; wide?: { hash: string; look: object }; phone?: object; open?: string }) {
  const [ref, on] = useOnScreen<HTMLDivElement>(0.01, '700px 0px')
  const [seen, setSeen] = useState(false)
  const [big] = useState(() => typeof matchMedia === 'function' && matchMedia('(min-width: 641px)').matches)
  useEffect(() => { if (on && !seen) { const t = setTimeout(() => setSeen(true), 250); return () => clearTimeout(t) } }, [on, seen])
  const w = wide ?? { hash: '#/c/demo', look: page ?? {} }
  return (
    <div className="stg" ref={ref}>
      <svg className="stg__arc" viewBox="0 0 1440 260" preserveAspectRatio="none" aria-hidden="true"><path d="M0 260V110C420 0 1020 0 1440 110V260Z" fill="var(--ink)" /></svg>
      <div className="stg__in">
        <div className="stg-pc"><p aria-hidden="true"><i /><i /><i /><span dir="ltr">givemitz</span></p><div className="stg-pc__s">{seen && big && <Live src={url(w.hash, 'pc')} look={{ ...w.look, plain: true }} width={1440} title="דף הקמפיין במחשב, לדוגמה" />}</div></div>
        <div className="stg-ph"><div className="stg-ph__s">{seen && <Live src={url('#/c/demo', 'ph')} look={{ ...(phone ?? page), plain: true }} width={390} tour title="דף הקמפיין בטלפון, לדוגמה" />}</div></div>
      </div>
      <p className="stg__ex"><span>זה הדף האמיתי. המספרים והמשתתפים לדוגמה.</span><a href={open}>להיכנס ולנסות</a></p>
    </div>
  )
}
