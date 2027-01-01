import { useEffect } from 'react'

/**
 * Motion system for the homepage.
 *  1. Reveal: `.rv` fades/rises into view; siblings stagger automatically.
 *  2. Count-up: `[data-count]` numbers tick up when they enter the view.
 *  3. Progress: a thin teal bar at the top tracks page scroll.
 *  4. Drift: `[data-drift]` elements move slightly slower than the scroll.
 * Everything is skipped under prefers-reduced-motion.
 */
const reduce = () => typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

function countUp(el: HTMLElement) {
  const target = Number((el.dataset.count || '').replace(/[^\d.]/g, ''))
  if (!target) return
  const fmt = new Intl.NumberFormat('en-US')
  const dur = 1400
  const t0 = performance.now()
  const tick = (t: number) => {
    const p = Math.max(0, Math.min(1, (t - t0) / dur)) // the first frame's time can be earlier than t0
    const eased = 1 - Math.pow(1 - p, 4)
    el.textContent = fmt.format(Math.round(target * (0.6 + 0.4 * eased))) // a story of 21,300 does not begin at 0
    if (p < 1) requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
}

/** Wraps every word of a heading in a masked span so it can rise line-by-line. */
function splitWords(h: HTMLElement) {
  if (h.dataset.split) return
  h.dataset.split = '1'
  h.classList.remove('rv')
  h.classList.add('split')
  let n = 0
  const walk = (node: Node) => {
    Array.from(node.childNodes).forEach((c) => {
      if (c.nodeType === Node.TEXT_NODE) {
        const frag = document.createDocumentFragment()
        ;(c.textContent || '').split(/(\s+)/).forEach((part) => {
          if (!part) return
          if (/^\s+$/.test(part)) { frag.append(' '); return }
          const w = document.createElement('span'); w.className = 'w'
          const i = document.createElement('span'); i.className = 'wi'
          i.style.setProperty('--n', String(n++)); i.textContent = part
          w.append(i); frag.append(w)
        })
        c.replaceWith(frag)
      } else if (c.nodeType === Node.ELEMENT_NODE) walk(c)
    })
  }
  walk(h)
}

export function useReveal() {
  useEffect(() => {
    const still = reduce()
    if (!still) document.querySelectorAll<HTMLElement>('.hero__title, .h2, .final__title').forEach(splitWords)
    const els = document.querySelectorAll<HTMLElement>('.rv, .split')

    // auto stagger: index among reveal siblings, unless set by hand
    const seen = new Map<Element, number>()
    els.forEach((e) => {
      if (e.style.getPropertyValue('--i')) return
      const parent = e.parentElement!
      const n = seen.get(parent) ?? 0
      e.style.setProperty('--i', String(Math.min(n, 5)))
      seen.set(parent, n + 1)
    })

    const counters = document.querySelectorAll<HTMLElement>('[data-count]')
    if (still || !('IntersectionObserver' in window)) {
      els.forEach((e) => e.classList.add('in'))
      return
    }
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((en) => {
          if (!en.isIntersecting) return
          const t = en.target as HTMLElement
          if (t.matches('.rv, .split')) t.classList.add('in')
          if (t.dataset.count) countUp(t)
          io.unobserve(t)
        })
      },
      { rootMargin: '0px 0px -8% 0px', threshold: 0 },
    )
    els.forEach((e) => io.observe(e))
    counters.forEach((c) => { c.textContent = '0'; io.observe(c) })

    // progress bar + drift
    const bar = document.createElement('div')
    bar.className = 'scrollbar'
    bar.setAttribute('aria-hidden', 'true')
    document.body.appendChild(bar)
    const drifts = document.querySelectorAll<HTMLElement>('[data-drift]')
    let raf = 0
    const update = () => {
      raf = 0
      const max = document.documentElement.scrollHeight - innerHeight
      bar.style.transform = `scaleX(${max > 0 ? scrollY / max : 0})`
      drifts.forEach((d) => {
        const r = d.getBoundingClientRect()
        const mid = r.top + r.height / 2 - innerHeight / 2
        d.style.setProperty('--dy', `${(-mid * Number(d.dataset.drift)).toFixed(1)}px`)
      })
    }
    const onScroll = () => { if (!raf) raf = requestAnimationFrame(update) }
    addEventListener('scroll', onScroll, { passive: true })
    update()
    return () => {
      io.disconnect()
      removeEventListener('scroll', onScroll)
      bar.remove()
    }
  }, [])
}
