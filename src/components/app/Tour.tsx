import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { useFocusTrap } from '../ui/useFocusTrap'

export type TourStep = { id: string; t: string; d: string }
export function Tour({ steps, onClose }: { steps: TourStep[]; onClose: () => void }) {
  const [n, setN] = useState(0)
  const [rect, setRect] = useState<DOMRect | null>(null)
  const pop = useRef<HTMLDivElement>(null)
  const next = useRef<HTMLButtonElement>(null)
  const tid = useId()
  const [pos, setPos] = useState({ top: 0, left: 0, arrow: 'top' as 'top' | 'bottom' | 'side' })
  const s = steps[n]

  useLayoutEffect(() => {
    const el = [...document.querySelectorAll<HTMLElement>(`[data-tour="${s.id}"]`)].find((x) => x.getClientRects().length > 0)
    if (!el) { if (n < steps.length - 1) setN(n + 1); else onClose(); return }
    el.scrollIntoView({ block: 'center', behavior: 'instant' as ScrollBehavior })
    const calc = () => {
      const r = el.getBoundingClientRect()
      setRect(r)
      const w = Math.min(360, window.innerWidth - 24)
      const h = pop.current?.offsetHeight ?? 220
      let left = r.left + r.width / 2 - w / 2
      left = Math.max(12, Math.min(left, window.innerWidth - w - 12))
      // a tall menu at the side of a computer screen: the card stands next to it, not on it
      if (r.height > 160 && r.left - w - 24 > 0) { setPos({ top: Math.max(12, Math.min(r.top, window.innerHeight - h - 12)), left: r.left - w - 24, arrow: 'side' }); return }
      const below = r.bottom + 16 + h < window.innerHeight
      setPos({ top: below ? r.bottom + 16 : Math.max(12, r.top - 16 - h), left, arrow: below ? 'top' : 'bottom' })
    }
    calc()
    const t = setTimeout(calc, 60)
    window.addEventListener('resize', calc)
    window.addEventListener('scroll', calc, true)
    return () => { clearTimeout(t); window.removeEventListener('resize', calc); window.removeEventListener('scroll', calc, true) }
  }, [n, s.id, steps.length, onClose])

  // keyboard: focus starts on "next", Tab stays inside the card, Escape closes, focus returns where it was
  useFocusTrap(pop, true, { onEscape: onClose, initial: () => next.current })
  useEffect(() => { next.current?.focus() }, [n])

  const last = n === steps.length - 1
  const pad = 8
  return (
    <div className="tour" role="dialog" aria-modal="true" aria-label="סיור היכרות" aria-describedby={tid}>
      {rect && <i className="tour__hole" style={{ top: rect.top - pad, left: rect.left - pad, width: rect.width + pad * 2, height: rect.height + pad * 2 }} />}
      <div ref={pop} className={`tour__pop is-${pos.arrow}`} style={{ top: pos.top, left: pos.left, width: Math.min(360, window.innerWidth - 24) }}>
        <div className="tour__top">
          <button className="tour__x" onClick={onClose} aria-label="סגירה">✕</button>
          <span aria-live="polite">שלב {n + 1} מתוך {steps.length}</span>
        </div>
        <h3>{s.t}</h3>
        <p id={tid}>{s.d}</p>
        <div className="tour__foot">
          <button ref={next} className="tour__next" onClick={() => (last ? onClose() : setN(n + 1))}>{last ? 'סיימתי' : 'הבא'}</button>
          {!last && <button className="tour__skip" onClick={onClose}>דילוג על הסיור</button>}
        </div>
      </div>
    </div>
  )
}

