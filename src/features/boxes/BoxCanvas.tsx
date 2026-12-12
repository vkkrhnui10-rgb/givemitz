/**
 * React host for one box stage (the hero chest by default, ws-herobox; the classic designs when renderer.ts says so). Draws only while visible (IntersectionObserver + page visibility) and never when motion is reduced.
 * Shelf thumbnails (compact) run their ambient idle at ~30 fps to save battery; the opener runs at the display rate.
 * `full` (the opener): the canvas covers the screen behind the page (light and particles are never clipped) and the box sits in
 * the `slot` element's rectangle, which the stage follows as the layout changes.
 */
import { forwardRef, useEffect, useImperativeHandle, useRef, type CSSProperties, type RefObject } from 'react'
import type { BoxDesign, RevealItem } from '../../api/boxes'
import { Stage, type Look } from './stage'
import { HeroStage } from './hero'
import { preloadHero } from './heroAssets'
import { GiftStage } from './gift'
import { preloadGift } from './giftAssets'
import { giftLook } from './variants'
import { rendererFor, type BoxStage } from './renderer'

export const reducedMotion = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

export interface BoxCanvasHandle { stage: () => BoxStage | null; kick: () => void }
interface Props { design: BoxDesign; look: Look; compact?: boolean; className?: string; style?: CSSProperties; label?: string; opened?: boolean; still?: boolean; enter?: boolean; full?: boolean; slot?: RefObject<HTMLElement | null>; items?: RevealItem[] }

export const BoxCanvas = forwardRef<BoxCanvasHandle, Props>(function BoxCanvas({ design, look, compact, className, style, label, opened, still, enter, full, slot, items }, ref) {
  const cv = useRef<HTMLCanvasElement>(null)
  const st = useRef<BoxStage | null>(null)
  const kickRef = useRef<() => void>(() => {})
  useImperativeHandle(ref, () => ({ stage: () => st.current, kick: () => kickRef.current() }), [])
  useEffect(() => {
    const el = cv.current
    if (!el || typeof el.getContext !== 'function' || !el.getContext('2d')) return
    const kind = rendererFor(design)
    if (kind === 'hero') void preloadHero(640)
    if (kind === 'gift') void preloadGift(giftLook(design, look).base, 640)
    const s: BoxStage = kind === 'gift' ? new GiftStage(el, { compact, full, design, look }) : kind === 'hero' ? new HeroStage(el, { compact, full, design, look }) : new Stage(el, design, look, { compact, full })
    st.current = s
    if (opened) { s.settle(); if (items?.length) s.summary(items, true) }
    const place = () => {
      const a = slot?.current, b = el.getBoundingClientRect()
      if (!full || !a) return
      const r = a.getBoundingClientRect()
      s.setSlot({ x: r.left - b.left, y: r.top - b.top, w: r.width, h: r.height })
    }
    place()
    const calm = still || reducedMotion()
    if (enter && !opened && !calm) s.enter()
    const minGap = compact ? 31 : 0
    let raf = 0, last = 0, seen = true, alive = true
    const loop = (t: number) => {
      if (!alive) return
      if (minGap && last && t - last < minGap) { raf = requestAnimationFrame(loop); return }
      const dt = last ? Math.min(3, (t - last) / 16.67) : 1
      last = t
      if (full) place()
      s.frame(t, dt)
      raf = seen && !document.hidden && !calm ? requestAnimationFrame(loop) : 0
    }
    const kick = () => { if (!raf && alive && !calm) { last = 0; raf = requestAnimationFrame(loop) } }
    kickRef.current = kick
    const io = typeof IntersectionObserver !== 'undefined' ? new IntersectionObserver(([e]) => { seen = e.isIntersecting; if (seen) kick() }) : null
    io?.observe(el)
    const onVis = () => { if (!document.hidden) kick() }
    document.addEventListener('visibilitychange', onVis)
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => { s.resize(); place(); s.frame(performance.now(), calm ? 0 : 0.001); kick() }) : null
    ro?.observe(el)
    if (slot?.current) ro?.observe(slot.current)
    // still / reduced motion: one frame now (and one when the logo image arrives)
    s.frame(performance.now(), 0)
    if (calm) { look.logo?.addEventListener?.('load', () => s.frame(performance.now(), 0), { once: true }) } else kick()
    // hero: the chest layers may still be loading; draw again when they arrive (a still frame too)
    void s.ready?.then(() => { if (alive) { s.frame(performance.now(), 0); kick() } })
    return () => { alive = false; cancelAnimationFrame(raf); io?.disconnect(); ro?.disconnect(); document.removeEventListener('visibilitychange', onVis); st.current = null; kickRef.current = () => {} }
    // items only matter at mount (an already opened box); later changes come through the stage handle
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [design, look, compact, opened, still, enter, full])
  return <canvas ref={cv} className={className} style={style} role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true} />
})
