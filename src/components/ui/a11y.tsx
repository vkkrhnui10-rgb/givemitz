import { useEffect, type MouseEvent, type RefObject } from 'react'

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

/**
 * Keeps keyboard focus inside `ref` while `active`: moves focus in on open (to `initial` or the first focusable),
 * wraps Tab / Shift+Tab, calls `onEscape` on Escape, and gives focus back to what had it before on close.
 */
export function useFocusTrap(ref: RefObject<HTMLElement | null>, active: boolean, opts: { onEscape?: () => void; initial?: () => HTMLElement | null | undefined; restore?: boolean } = {}) {
  const { onEscape, initial, restore = true } = opts
  useEffect(() => {
    if (!active) return
    const box = ref.current
    if (!box) return
    const prev = document.activeElement as HTMLElement | null
    const items = () => [...box.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => !el.closest('[aria-hidden="true"]'))
    const t = setTimeout(() => (initial?.() ?? items()[0] ?? box).focus(), 0)
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && onEscape) { e.preventDefault(); onEscape(); return }
      if (e.key !== 'Tab') return
      const list = items()
      if (!list.length) { e.preventDefault(); return }
      const first = list[0], last = list[list.length - 1]
      const cur = document.activeElement as HTMLElement | null
      if (!cur || !box.contains(cur)) { e.preventDefault(); first.focus(); return }
      if (e.shiftKey && cur === first) { e.preventDefault(); last.focus() }
      else if (!e.shiftKey && cur === last) { e.preventDefault(); first.focus() }
    }
    document.addEventListener('keydown', key)
    return () => {
      clearTimeout(t)
      document.removeEventListener('keydown', key)
      if (restore && prev && document.contains(prev)) prev.focus?.()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active])
}

/** Moves focus to an element without the hash router treating its id as a route. */
export function focusTarget(id: string) {
  const el = document.getElementById(id)
  if (!el) return false
  if (!el.hasAttribute('tabindex')) el.setAttribute('tabindex', '-1')
  el.focus({ preventScroll: true })
  el.scrollIntoView?.({ block: 'start' })
  return true
}

/**
 * "Skip to content" for hash-routed pages. A plain href="#main" would change the hash and the router would
 * open the home page instead, so the click focuses the target directly.
 */
export function SkipLink({ target = 'main', children = 'דילוג לתוכן' }: { target?: string; children?: string }) {
  const onClick = (e: MouseEvent<HTMLAnchorElement>) => { if (focusTarget(target)) e.preventDefault() }
  return <a href={`#${target}`} className="skip" onClick={onClick}>{children}</a>
}
