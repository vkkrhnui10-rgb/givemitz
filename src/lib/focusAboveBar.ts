import { useEffect } from 'react'

type Box = { top: number; bottom: number; left: number; right: number; width: number; height: number }

/**
 * How far to scroll down so that a focused element clears a bar fixed at the bottom of the screen (0 when it already does).
 * The bar must be shown (not zero size) and overlap the element across, as the dashboard's bottom bar and the report dock do.
 * An element pushed below the screen altogether counts too: content that loaded above it moved it there.
 * Never more than would push the element's top under the sticky header (topRoom).
 */
export function clearance(el: Box, bar: Box, gap = 12, topRoom = 96): number {
  if (!bar.width || !bar.height || !el.height) return 0
  if (el.right <= bar.left || el.left >= bar.right) return 0
  if (el.bottom + gap <= bar.top) return 0
  return Math.max(0, Math.min(el.bottom + gap - bar.top, el.top - topRoom))
}

/**
 * WCAG 2.4.11: an element that takes keyboard focus is not hidden behind a bar fixed at the bottom of the screen.
 * scroll-padding-bottom covers most cases; this catches the rest (content that loads after the focus moves, or a browser
 * that does not scroll an element it counts as already on screen). Checked right after the browser's own scroll, and twice
 * more within a second, while late content is still settling.
 */
export function useFocusAboveBar(selector: string) {
  useEffect(() => {
    const timers: number[] = []
    const on = (e: FocusEvent) => {
      const t = e.target
      if (!(t instanceof HTMLElement)) return
      const fix = () => {
        if (document.activeElement !== t) return
        const bar = document.querySelector<HTMLElement>(selector)
        // a sheet over the page (the bar hides under it) scrolls by itself: leave it alone
        if (!bar || bar.contains(t) || t.closest('.ui-modal') || getComputedStyle(bar).visibility === 'hidden') return
        const d = clearance(t.getBoundingClientRect(), bar.getBoundingClientRect())
        if (d > 0) window.scrollBy({ top: d, behavior: 'auto' })
      }
      requestAnimationFrame(() => requestAnimationFrame(fix))
      timers.push(window.setTimeout(fix, 350), window.setTimeout(fix, 900))
    }
    document.addEventListener('focusin', on)
    return () => { document.removeEventListener('focusin', on); timers.forEach(clearTimeout) }
  }, [selector])
}
