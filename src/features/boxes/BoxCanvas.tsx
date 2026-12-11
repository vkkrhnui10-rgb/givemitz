/**
 * React host for one box stage. Draws only while visible (IntersectionObserver + page visibility) and never when motion is reduced.
 * Shelf thumbnails (compact) run their ambient idle at ~30 fps to save battery; the opener runs at the display rate.
 */
import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react'
import type { BoxDesign } from '../../api/boxes'
import { Stage, type Look } from './stage'

export const reducedMotion = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

export interface BoxCanvasHandle { stage: () => Stage | null; kick: () => void }
interface Props { design: BoxDesign; look: Look; compact?: boolean; className?: string; label?: string; opened?: boolean; still?: boolean; enter?: boolean }

export const BoxCanvas = forwardRef<BoxCanvasHandle, Props>(function BoxCanvas({ design, look, compact, className, label, opened, still, enter }, ref) {
  const cv = useRef<HTMLCanvasElement>(null)
  const st = useRef<Stage | null>(null)
  const kickRef = useRef<() => void>(() => {})
  useImperativeHandle(ref, () => ({ stage: () => st.current, kick: () => kickRef.current() }), [])
  useEffect(() => {
    const el = cv.current
    if (!el || typeof el.getContext !== 'function' || !el.getContext('2d')) return
    const s = new Stage(el, design, look, { compact })
    st.current = s
    if (opened) s.settle()
    const calm = still || reducedMotion()
    if (enter && !opened && !calm) s.enter()
    const minGap = compact ? 31 : 0
    let raf = 0, last = 0, seen = true, alive = true
    const loop = (t: number) => {
      if (!alive) return
      if (minGap && last && t - last < minGap) { raf = requestAnimationFrame(loop); return }
      const dt = last ? Math.min(3, (t - last) / 16.67) : 1
      last = t
      s.frame(t, dt)
      raf = seen && !document.hidden && !calm ? requestAnimationFrame(loop) : 0
    }
    const kick = () => { if (!raf && alive && !calm) { last = 0; raf = requestAnimationFrame(loop) } }
    kickRef.current = kick
    const io = typeof IntersectionObserver !== 'undefined' ? new IntersectionObserver(([e]) => { seen = e.isIntersecting; if (seen) kick() }) : null
    io?.observe(el)
    const onVis = () => { if (!document.hidden) kick() }
    document.addEventListener('visibilitychange', onVis)
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => { s.resize(); s.frame(performance.now(), 0); kick() }) : null
    ro?.observe(el)
    // still / reduced motion: one frame now (and one when the logo image arrives)
    s.frame(performance.now(), 0)
    if (calm) { look.logo?.addEventListener?.('load', () => s.frame(performance.now(), 0), { once: true }) } else kick()
    return () => { alive = false; cancelAnimationFrame(raf); io?.disconnect(); ro?.disconnect(); document.removeEventListener('visibilitychange', onVis); st.current = null; kickRef.current = () => {} }
  }, [design, look, compact, opened, still, enter])
  return <canvas ref={cv} className={className} role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true} />
})
