/**
 * The flying fruit of the daily catch: it really flies (an arc across the sky), and you cut it by swiping a finger or the
 * mouse through it. It splits into two halves that fall apart, with juice. A plain tap or Enter also cuts it (keyboard and
 * assistive users never need a swipe). `onCut` fires once.
 */
import { useEffect, useMemo, useRef, useState } from 'react'

type Pt = { x: number; y: number; t: number }
const R = 46 // hit radius of the fruit, in px

export function FruitCut({ emoji, onCut, disabled }: { emoji: string; onCut: () => void; disabled?: boolean }) {
  const sky = useRef<HTMLDivElement>(null)
  const fruit = useRef<HTMLButtonElement>(null)
  const pos = useRef({ x: 0, y: 0 })
  const trail = useRef<Pt[]>([])
  const [trailPts, setTrailPts] = useState('')
  const [cut, setCut] = useState<null | { x: number; y: number; ang: number }>(null)
  const done = useRef(false)
  const reduce = useMemo(() => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches, [])

  // flight: a high arc from one side to the other, repeating until cut
  useEffect(() => {
    if (cut) return
    const el = sky.current; if (!el) return
    let raf = 0, t0 = performance.now()
    const dur = 3400
    const loop = (now: number) => {
      const w = el.clientWidth, h = el.clientHeight
      const p = reduce ? 0.5 : ((now - t0) % dur) / dur
      const dir = Math.floor((now - t0) / dur) % 2 === 0 ? 1 : -1
      const px = dir === 1 ? p : 1 - p
      const x = 40 + px * (w - 80), y = h - 36 - Math.sin(Math.PI * p) * (h - 100)
      pos.current = { x, y }
      const f = fruit.current
      if (f) f.style.transform = `translate(${x - 36}px, ${y - 36}px) rotate(${(now - t0) * 0.35 % 360}deg)`
      raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [cut, reduce])

  const doCut = (ang: number) => {
    if (done.current || disabled) return
    done.current = true
    setCut({ ...pos.current, ang })
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) try { navigator.vibrate(30) } catch { /* ignore */ }
    onCut()
  }
  const local = (e: React.PointerEvent) => { const r = sky.current!.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top, t: performance.now() } }
  const hit = (a: Pt, b: Pt) => {
    // distance from the fruit centre to the swipe segment a-b
    const { x, y } = pos.current, dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy || 1
    const u = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / l2))
    return Math.hypot(a.x + u * dx - x, a.y + u * dy - y) < R
  }
  const down = (e: React.PointerEvent) => { if (cut) return; sky.current?.setPointerCapture?.(e.pointerId); trail.current = [local(e)] }
  const move = (e: React.PointerEvent) => {
    if (cut || !trail.current.length) return
    const p = local(e), last = trail.current[trail.current.length - 1]
    if (Math.hypot(p.x - last.x, p.y - last.y) < 4) return
    trail.current = [...trail.current.filter((q) => p.t - q.t < 220), p]
    setTrailPts(trail.current.map((q) => `${q.x},${q.y}`).join(' '))
    if (hit(last, p) && Math.hypot(p.x - last.x, p.y - last.y) > 8) doCut(Math.atan2(p.y - last.y, p.x - last.x))
  }
  const up = () => { trail.current = []; setTrailPts('') }
  const juice = useMemo(() => Array.from({ length: 12 }, (_, i) => ({ a: (i / 12) * 360 + Math.random() * 20, d: 50 + Math.random() * 70, s: 6 + Math.random() * 8 })), [])

  return (
    <div className="fc" ref={sky} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} aria-live="polite">
      {!cut && (
        <button type="button" ref={fruit} className="fc__fruit" onClick={() => doCut(0.6)} disabled={disabled} aria-label="חתכו את הפרי! אפשר להחליק עליו עם האצבע, או ללחוץ עליו">
          <span aria-hidden="true">{emoji}</span>
        </button>
      )}
      {cut && (
        <div className="fc__burst" style={{ left: cut.x, top: cut.y, ['--ang' as string]: `${(cut.ang * 180) / Math.PI}deg` }} aria-hidden="true">
          <span className="fc__half fc__half--a">{emoji}</span>
          <span className="fc__half fc__half--b">{emoji}</span>
          <i className="fc__slash" />
          {juice.map((j, i) => <b key={i} className="fc__juice" style={{ ['--a' as string]: `${j.a}deg`, ['--d' as string]: `${j.d}px`, width: j.s, height: j.s }} />)}
        </div>
      )}
      <svg className="fc__trail" aria-hidden="true"><polyline points={trailPts} /></svg>
      <p className="cg__hint">{cut ? 'פרי חתוך! 🎉' : 'פרי עף! החליקו עליו עם האצבע כדי לחתוך'}</p>
    </div>
  )
}
