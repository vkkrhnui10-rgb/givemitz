import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { useFocusTrap, focusTarget } from '../ui/useFocusTrap'
import './shirt-entrance.css'

const KEY = 'givemitz:shirt-seen'
const MAX = 120 // how far (viewBox units) the strings can be pulled
const TAP = 8 // movement (viewBox units) below which a press counts as a tap
const SWIPE_X = 60 // CSS px of sideways swipe that opens the shirt like a jacket

const reducedMotion = () => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
const seen = () => { try { return sessionStorage.getItem(KEY) === '1' } catch { return false } }

/**
 * One-time intro for the branches page: a movement shirt with a laced collar that opens like a jacket.
 * Works by touch (drag the strings down anywhere on the shirt, swipe sideways, or tap), mouse, and keyboard
 * (focus starts on the strings: Enter/Space opens, Tab reaches "skip", Escape opens too).
 * Skipped entirely under prefers-reduced-motion, with #...noshirt, or once seen in this browser session.
 * After it opens, focus moves to the page's <main id={focusAfter}>.
 */
export function ShirtEntrance({ focusAfter = 'main', label = 'GiveMitz · לסניפים' }: { focusAfter?: string; label?: string }) {
  const skip = typeof window !== 'undefined' && (reducedMotion() || window.location.hash.includes('noshirt') || seen())
  const [phase, setPhase] = useState<'idle' | 'open' | 'gone'>(skip ? 'gone' : 'idle')
  const [pull, setPull] = useState(0)
  const drag = useRef<{ x: number; y: number; scale: number; id: number } | null>(null)
  const box = useRef<HTMLDivElement>(null)
  const svg = useRef<SVGSVGElement>(null)
  const handle = useRef<SVGGElement>(null)

  const open = () => {
    drag.current = null
    setPhase((p) => {
      if (p !== 'idle') return p
      try { sessionStorage.setItem(KEY, '1') } catch { /* private mode */ }
      return 'open'
    })
    setPull(MAX)
  }

  useFocusTrap(box, phase === 'idle', { onEscape: open, initial: () => handle.current as unknown as HTMLElement, restore: false })

  useEffect(() => {
    if (phase === 'gone') return
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = prev }
  }, [phase])
  useEffect(() => {
    if (phase === 'open') {
      const t = setTimeout(() => { setPhase('gone'); focusTarget(focusAfter) }, 1300)
      return () => clearTimeout(t)
    }
    if (phase === 'idle') { const t = setTimeout(open, 9000); return () => clearTimeout(t) }
  }, [phase, focusAfter])

  if (phase === 'gone') return null

  // Pointer (touch, pen, mouse) anywhere on the overlay: drag down pulls the strings, a sideways swipe or a tap opens.
  const scaleNow = () => {
    const r = svg.current?.getBoundingClientRect()
    const s = r && r.width && r.height ? Math.min(r.width / 640, r.height / 600) : 1
    return s > 0 ? s : 1
  }
  const down = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (phase !== 'idle' || (e.target as Element).closest('.shirt__skip')) return
    drag.current = { x: e.clientX, y: e.clientY, scale: scaleNow(), id: e.pointerId }
    try { e.currentTarget.setPointerCapture(e.pointerId) } catch { /* not supported (old browsers, jsdom) */ }
  }
  const move = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current
    if (!d || d.id !== e.pointerId) return
    if (Math.abs(e.clientX - d.x) > SWIPE_X && Math.abs(e.clientX - d.x) > Math.abs(e.clientY - d.y)) return open()
    const v = Math.max(0, Math.min(MAX, (e.clientY - d.y) / d.scale))
    setPull(v)
    if (v > MAX * 0.72) open()
  }
  const up = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current
    if (!d || d.id !== e.pointerId) return
    drag.current = null
    const moved = Math.hypot(e.clientX - d.x, e.clientY - d.y) / d.scale
    if (moved < TAP) open() // a plain tap anywhere opens
    else setPull(0) // let go too early: the strings spring back
  }
  const cancel = () => { drag.current = null; setPull(0) }
  const key = (e: ReactKeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open() } }

  const endY = 352 + pull
  const k = 1 - (pull / MAX) * 0.55 // knot loosens as the strings are pulled
  const shirt = (
    <svg viewBox="0 0 640 600" preserveAspectRatio="xMidYMid meet" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="shirt-fill" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#3b78ff" /><stop offset="1" stopColor="#2457d6" /></linearGradient>
      </defs>
      <path d="M205 62 L112 100 L46 190 L112 240 L182 206 L182 566 L458 566 L458 206 L528 240 L594 190 L528 100 L435 62 Z" fill="url(#shirt-fill)" />
      <path d="M182 206 L182 566 M458 206 L458 566" stroke="rgb(255 255 255 / .18)" strokeWidth="2" strokeDasharray="6 7" />
      <path d="M112 100 L46 190 M528 100 L594 190" stroke="rgb(255 255 255 / .18)" strokeWidth="2" strokeDasharray="6 7" fill="none" />
      <path d="M205 62 C240 20 400 20 435 62 C405 126 235 126 205 62 Z" fill="var(--ink-deep)" />
      <path d="M205 62 C235 126 405 126 435 62" fill="none" stroke="#eef2f9" strokeWidth="15" strokeLinecap="round" />
      <path d="M320 110 V268" stroke="var(--ink-deep)" strokeWidth="2" opacity=".55" />
      <rect x="302" y="112" width="36" height="156" rx="6" fill="#eef2f9" />
      <path d="M320 112 V268" stroke="var(--ink-deep)" strokeWidth="1.5" opacity=".4" />
      {[138, 170, 202, 234].map((y) => (<g key={y}><circle cx="311" cy={y} r="4.2" fill="var(--ink-deep)" /><circle cx="329" cy={y} r="4.2" fill="var(--ink-deep)" /></g>))}
    </svg>
  )

  return (
    <div
      ref={box}
      className={`shirt ${phase === 'open' ? 'is-open' : ''}`}
      role="dialog" aria-modal="true" aria-labelledby="shirt-hint"
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={cancel}
    >
      <div className="shirt__half shirt__half--l" aria-hidden="true"><div className="shirt__in">{shirt}</div></div>
      <div className="shirt__half shirt__half--r" aria-hidden="true"><div className="shirt__in">{shirt}</div></div>
      <div className="shirt__mid">
        <p className="shirt__top">{label}</p>
        <svg ref={svg} viewBox="0 0 640 600" preserveAspectRatio="xMidYMid meet">
          <g className="shirt__lace">
            {[138, 170, 202].map((y) => (
              <g key={y} stroke="#fff" strokeWidth="3" strokeLinecap="round" fill="none" aria-hidden="true">
                <path d={`M311 ${y} L329 ${y + 32}`} /><path d={`M329 ${y} L311 ${y + 32}`} />
              </g>
            ))}
            <g transform={`translate(320 262) scale(${k})`} fill="none" stroke="#fff" strokeWidth="6" strokeLinecap="round" aria-hidden="true">
              <path d="M0 0 C-30 -34 -64 -22 -58 -2 C-52 18 -20 8 0 0" />
              <path d="M0 0 C30 -34 64 -22 58 -2 C52 18 20 8 0 0" />
              <circle r="7" fill="#fff" stroke="none" />
            </g>
            {[-1, 1].map((d) => (
              <g key={d}>
                <path d={`M320 266 C${320 + d * 8} ${300 + pull * 0.3}, ${320 + d * 34} ${endY - 40}, ${320 + d * 36} ${endY}`} fill="none" stroke="#fff" strokeWidth="4" strokeLinecap="round" aria-hidden="true" />
                {/* Both strings are drawn; only the first is a keyboard stop, so Tab meets one control, not two. */}
                <g
                  ref={d === -1 ? handle : undefined}
                  className="shirt__handle"
                  {...(d === -1 ? { role: 'button', tabIndex: 0, 'aria-label': 'פתיחה: משיכת החוטים', onKeyDown: key } : { 'aria-hidden': true })}
                >
                  <rect x={320 + d * 36 - 28} y={endY - 12} width="56" height="76" rx="22" fill="transparent" />
                  <rect className="shirt__tip" x={320 + d * 36 - 7} y={endY} width="14" height="36" rx="7" fill="#fff" stroke="var(--ink-deep)" strokeWidth="2" />
                </g>
              </g>
            ))}
          </g>
        </svg>
        <p className="shirt__hint" id="shirt-hint"><b>משכו את החוטים</b> או החליקו כדי לפתוח</p>
        <button type="button" className="shirt__skip" onClick={open}>דילוג</button>
      </div>
    </div>
  )
}
