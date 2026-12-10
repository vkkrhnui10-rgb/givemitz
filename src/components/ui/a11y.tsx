import type { MouseEvent } from 'react'
import { focusTarget } from './useFocusTrap'

/**
 * "Skip to content" for hash-routed pages. A plain href="#main" would change the hash and the router would
 * open the home page instead, so the click focuses the target directly.
 */
export function SkipLink({ target = 'main', children = 'דילוג לתוכן' }: { target?: string; children?: string }) {
  const onClick = (e: MouseEvent<HTMLAnchorElement>) => { if (focusTarget(target)) e.preventDefault() }
  return <a href={`#${target}`} className="skip" onClick={onClick}>{children}</a>
}
