/** The app changes screens without loading a page, so a screen reader hears nothing. This says the new screen's name, and brings a lost focus to its top. */
import { useEffect, useRef, useState } from 'react'
export function RouteVoice({ at }: { at: string }) {
  const [say, setSay] = useState('')
  const first = useRef(true)
  useEffect(() => {
    if (first.current) { first.current = false; return }
    const t = setTimeout(() => {
      setSay(document.title.split(/ [·|] /)[0] ?? '')
      const a = document.activeElement
      if (a && a !== document.body) return // whoever put focus somewhere on the new screen knows better
      const m = document.querySelector<HTMLElement>('main')
      if (m) { if (!m.hasAttribute('tabindex')) m.tabIndex = -1; m.focus({ preventScroll: true }) }
    }, 500)
    return () => clearTimeout(t)
  }, [at])
  return <div className="sr-only" role="status" aria-live="polite">{say}</div>
}
