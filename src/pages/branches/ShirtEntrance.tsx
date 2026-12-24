import { useEffect, useRef, useState } from 'react'
import { useFocusTrap } from '../../components/ui/useFocusTrap'
import './shirt.css'

const KEY = 'givemitz:shirt-seen'
const MAX = 120 // how far (viewBox units) the strings can be pulled

/** One-time intro: a movement shirt with a laced collar. Pull the strings and it opens like a jacket onto the page. */
export function ShirtEntrance() {
  const skip = typeof window !== 'undefined' && (
    window.matchMedia('(prefers-reduced-motion: reduce)').matches ||
    window.location.hash.includes('noshirt') ||
    sessionStorage.getItem(KEY) === '1'
  )
  const [phase, setPhase] = useState<'idle' | 'open' | 'gone'>(skip ? 'gone' : 'idle')
  const [pull, setPull] = useState(0)
  const drag = useRef<{ y: number; scale: number } | null>(null)
  const svg = useRef<SVGSVGElement>(null)
  const box = useRef<HTMLDivElement>(null)

  const open = () => {
    setPhase((p) => {
      if (p !== 'idle') return p
      try { sessionStorage.setItem(KEY, '1') } catch { /* private mode */ }
      return 'open'
    })
    setPull(MAX)
  }

  useEffect(() => {
    if (phase === 'gone') return
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = '' }
  }, [phase])
  useEffect(() => {
    if (phase === 'open') { const t = setTimeout(() => setPhase('gone'), 1500); return () => clearTimeout(t) }
    if (phase === 'idle') { const t = setTimeout(open, 9000); return () => clearTimeout(t) }
  }, [phase])
  // a modal intro: keyboard focus starts on "דילוג" and stays inside until it opens (the page behind is covered),
  // Escape opens it too. The pull strings are for fingers and a mouse; "דילוג" is the same action for everyone else.
  useFocusTrap(box, phase !== 'gone', { onEscape: open, initial: () => box.current?.querySelector<HTMLElement>('.sh__skip') })

  if (phase === 'gone') return null

  const down = (e: React.PointerEvent) => {
    const r = svg.current!.getBoundingClientRect()
    drag.current = { y: e.clientY, scale: Math.min(r.width / 640, r.height / 600) }
    ;(e.target as Element).setPointerCapture(e.pointerId)
  }
  const move = (e: React.PointerEvent) => {
    if (!drag.current) return
    const v = Math.max(0, Math.min(MAX, (e.clientY - drag.current.y) / drag.current.scale))
    setPull(v)
    if (v > MAX * 0.72) { drag.current = null; open() }
  }
  const up = () => {
    if (!drag.current) return
    drag.current = null
    if (pull < 8) open() // a plain tap also opens
    else setPull(0)
  }

  const endY = 352 + pull
  const k = 1 - (pull / MAX) * 0.55 // knot loosens as the strings are pulled
  const shirt = (
    <svg viewBox="0 0 640 600" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
      <defs>
        <linearGradient id="shf" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#3b78ff" /><stop offset="1" stopColor="#2457d6" /></linearGradient>
      </defs>
      <path d="M205 62 L112 100 L46 190 L112 240 L182 206 L182 566 L458 566 L458 206 L528 240 L594 190 L528 100 L435 62 Z" fill="url(#shf)" />
      <path d="M182 206 L182 566 M458 206 L458 566" stroke="rgba(255,255,255,.18)" strokeWidth="2" strokeDasharray="6 7" />
      <path d="M112 100 L46 190 M528 100 L594 190" stroke="rgba(255,255,255,.18)" strokeWidth="2" strokeDasharray="6 7" fill="none" />
      <path d="M205 62 C240 20 400 20 435 62 C405 126 235 126 205 62 Z" fill="#1d2433" />
      <path d="M205 62 C235 126 405 126 435 62" fill="none" stroke="#eef2f9" strokeWidth="15" strokeLinecap="round" />
      <path d="M320 110 V268" stroke="#1d2433" strokeWidth="2" opacity=".55" />
      <rect x="302" y="112" width="36" height="156" rx="6" fill="#eef2f9" />
      <path d="M320 112 V268" stroke="#1d2433" strokeWidth="1.5" opacity=".4" />
      {[138, 170, 202, 234].map((y) => (<g key={y}><circle cx="311" cy={y} r="4.2" fill="#1d2433" /><circle cx="329" cy={y} r="4.2" fill="#1d2433" /></g>))}
    </svg>
  )

  return (
    <div ref={box} className={`sh ${phase === 'open' ? 'is-open' : ''}`} role="dialog" aria-modal="true" aria-label="פתיחה: משכו את שרוכי החולצה">
      <div className="sh__half sh__half--l"><div className="sh__in">{shirt}</div></div>
      <div className="sh__half sh__half--r"><div className="sh__in">{shirt}</div></div>
      <div className="sh__mid">
        <p className="sh__top">GiveMitz · לסניפים</p>
        <svg ref={svg} viewBox="0 0 640 600" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
          <g className="sh__lace">
            {[138, 170, 202].map((y) => (
              <g key={y} stroke="#fff" strokeWidth="3" strokeLinecap="round" fill="none">
                <path d={`M311 ${y} L329 ${y + 32}`} /><path d={`M329 ${y} L311 ${y + 32}`} />
              </g>
            ))}
            <g transform={`translate(320 262) scale(${k})`} fill="none" stroke="#fff" strokeWidth="6" strokeLinecap="round">
              <path d="M0 0 C-30 -34 -64 -22 -58 -2 C-52 18 -20 8 0 0" />
              <path d="M0 0 C30 -34 64 -22 58 -2 C52 18 20 8 0 0" />
              <circle r="7" fill="#fff" stroke="none" />
            </g>
            {[-1, 1].map((d) => (
              <g key={d}>
                <path d={`M320 266 C${320 + d * 8} ${300 + pull * 0.3}, ${320 + d * 34} ${endY - 40}, ${320 + d * 36} ${endY}`} fill="none" stroke="#fff" strokeWidth="4" strokeLinecap="round" />
                <g className="sh__handle" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
                  <rect x={320 + d * 36 - 20} y={endY - 8} width="40" height="64" rx="18" fill="transparent" />
                  <rect x={320 + d * 36 - 7} y={endY} width="14" height="36" rx="7" fill="#fff" stroke="#1d2433" strokeWidth="2" />
                </g>
              </g>
            ))}
          </g>
        </svg>
        <p className="sh__hint"><b>משכו את החוטים</b> כדי לפתוח</p>
        <button type="button" className="sh__skip" onClick={open}>דילוג</button>
      </div>
    </div>
  )
}
