import { useEffect, type MouseEvent } from 'react'
import { focusTarget } from './useFocusTrap'

/**
 * "Skip to content" for hash-routed pages. A plain href="#main" would change the hash and the router would
 * open the home page instead, so the click focuses the target directly.
 */
export function SkipLink({ target = 'main', children = 'דילוג לתוכן' }: { target?: string; children?: string }) {
  // the address is real before it is pressed too, so a reader that lists links knows where this one goes
  useEffect(() => { const main = document.querySelector('main'); if (!document.getElementById(target) && main && !main.id) main.id = target }, [target])
  const onClick = (e: MouseEvent<HTMLAnchorElement>) => {
    // a screen without id="main" still has its <main>: give it the id, so the link never falls through to the router
    const main = document.querySelector('main')
    if (!document.getElementById(target) && main && !main.id) main.id = target
    if (focusTarget(target)) e.preventDefault()
  }
  return <a href={`#${target}`} className="skip" onClick={onClick}>{children}</a>
}
