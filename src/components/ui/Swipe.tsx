import { useEffect, useRef, useState } from 'react'
import './phone.css'

/** Placed right after a row with the class `swp`: on a phone the row is swiped card by card, and this shows where you are. Elsewhere it is nothing. */
export function SwipeDots({ n }: { n: number }) {
  const dots = useRef<HTMLDivElement>(null)
  const [at, setAt] = useState(0)
  useEffect(() => {
    const row = dots.current?.previousElementSibling as HTMLElement | null
    if (!row) return
    const on = () => {
      const step = (row.scrollWidth - row.clientWidth) / Math.max(1, n - 1)
      setAt(step > 0 ? Math.min(n - 1, Math.round(Math.abs(row.scrollLeft) / step)) : 0)
    }
    // a row that scrolls can be reached with the keyboard too; a row that does not is no stop at all
    const fit = () => { if (row.scrollWidth > row.clientWidth + 8) row.tabIndex = 0; else row.removeAttribute('tabindex'); on() }
    fit()
    row.addEventListener('scroll', on, { passive: true })
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(fit)
    ro?.observe(row)
    return () => { row.removeEventListener('scroll', on); ro?.disconnect() }
  }, [n])
  return <div className="swp-dots" aria-hidden="true" ref={dots}>{Array.from({ length: n }, (_, i) => <i key={i} className={i === at ? 'is-on' : undefined} />)}</div>
}

/** Placed right before such a row: every card by name, so what is off the screen is still in sight. A touch brings the card. */
export function SwipeTabs({ labels }: { labels: string[] }) {
  const me = useRef<HTMLDivElement>(null)
  const [at, setAt] = useState(0)
  const n = labels.length
  useEffect(() => {
    const row = me.current?.nextElementSibling as HTMLElement | null
    if (!row) return
    const on = () => {
      const step = (row.scrollWidth - row.clientWidth) / Math.max(1, n - 1)
      setAt(step > 0 ? Math.min(n - 1, Math.round(Math.abs(row.scrollLeft) / step)) : 0)
    }
    row.addEventListener('scroll', on, { passive: true })
    return () => row.removeEventListener('scroll', on)
  }, [n])
  const show = (i: number) => {
    const row = me.current?.nextElementSibling as HTMLElement | null
    if (!row) return
    const left = ((row.scrollWidth - row.clientWidth) / Math.max(1, n - 1)) * i
    row.scrollTo({ left: getComputedStyle(row).direction === 'rtl' ? -left : left, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  }
  return <div className="swp-tabs" role="group" aria-label="מעבר בין הכרטיסים" ref={me}>{labels.map((l, i) => <button key={l} type="button" aria-pressed={i === at} onClick={() => show(i)}>{l}</button>)}</div>
}
