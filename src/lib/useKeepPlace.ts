import { useEffect, useLayoutEffect, useRef } from 'react'

/**
 * Something above the reader appeared or grew (their own progress card after joining, a prize teaser): the page scrolls by
 * exactly that much, before the next paint, so what they are looking at stays under their finger. The browser's own scroll
 * anchoring does this only sometimes (never in older Safari, and not around sticky columns), so it is switched off
 * here (`overflow-anchor: none` on the page) and one rule works everywhere.
 */
export function useKeepPlace(root: string, marks: string) {
  const was = useRef(new Map<Element, number>())
  const hold = useRef(() => {
    const el = document.querySelector<HTMLElement>(root)
    if (!el) return
    const y = window.scrollY
    // a sticky column travels with the screen, so its cards say nothing about where the page is
    const rides = [...el.querySelectorAll('aside')].filter((a) => getComputedStyle(a).position === 'sticky')
    const now = new Map([...el.querySelectorAll(marks)].filter((m) => !rides.some((a) => a.contains(m))).map((m) => [m, m.getBoundingClientRect().top + y]))
    // the last section that starts above the middle of the screen is where the person is; at the top of the page nothing is held
    const here = y < 80 ? undefined : [...was.current].filter(([m, top]) => now.has(m) && top - y < window.innerHeight * 0.55).sort((a, b) => a[1] - b[1]).pop()
    was.current = now
    const by = here ? now.get(here[0])! - here[1] : 0
    if (Math.abs(by) >= 1) window.scrollBy({ top: by, behavior: 'instant' })
  })
  useLayoutEffect(() => hold.current()) // what this render changed
  useEffect(() => { // what a child, a picture or a font changed later
    const el = document.querySelector<HTMLElement>(root)
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => hold.current())
    ro.observe(el)
    return () => ro.disconnect()
  }, [root])
}
