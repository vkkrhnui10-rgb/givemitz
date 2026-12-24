/**
 * Entry for the sample opening (ws-herobox). Light on purpose (screens import it): the opener, the chest images and the demo
 * store load only when the button is pressed. The caller passes its own button (existing button components and styles).
 */
import { lazy, Suspense, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import './demo-entry.css'

const Opener = lazy(() => import('./DemoBox'))
export const DEMO_BOX_LABEL = 'פתחו תיבת הפתעה לדוגמה'

export function DemoBoxEntry({ children }: { children: (open: () => void) => ReactNode }) {
  const [on, setOn] = useState(false)
  // warm the chest images as soon as the visitor shows interest (hover / focus), not on page load
  const warm = () => { void import('./giftAssets').then((m) => m.preloadGift('yellow', 640)) }
  return (
    <span className="bx-demo-entry" onPointerEnter={warm} onFocus={warm}>
      {children(() => { warm(); setOn(true) })}
      {on && typeof document !== 'undefined' && createPortal(<Suspense fallback={<div className="bx-wait" role="status">טוענים…</div>}><Opener onClose={() => setOn(false)} /></Suspense>, document.body)}
    </span>
  )
}
