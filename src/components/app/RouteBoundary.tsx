/**
 * ws-infra (phase 2, package 3): a screen that failed to load or crashed shows an honest Hebrew state with a way out,
 * never a blank page. Two cases:
 * - a lazy route chunk could not be fetched (offline, flaky network, or a new version replaced the old files):
 *   the page reloads by itself when the network comes back, or on the button;
 * - any other render error: "something went wrong" with reload and home. Nothing is retried silently.
 * Reset on route change (the parent keys it by route), so one broken screen never blocks the others.
 */
import { Component, type ReactNode } from 'react'
import { RefreshCw, WifiOff } from 'lucide-react'
import { Btn, StateScreen } from '../ui/kit'

/** Errors the browsers raise when a dynamic import (a route chunk) cannot be loaded. */
export function isChunkLoadError(e: unknown): boolean {
  const m = e instanceof Error ? `${e.name} ${e.message}` : String(e ?? '')
  return /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|ChunkLoadError|Unable to preload CSS/i.test(m)
}

type Props = { children: ReactNode; reload?: () => void }
type State = { error: unknown | null }

export class RouteBoundary extends Component<Props, State> {
  state: State = { error: null }
  static getDerivedStateFromError(error: unknown): State { return { error } }
  private onOnline = () => { if (this.state.error && isChunkLoadError(this.state.error)) this.reload() }
  componentDidMount() { window.addEventListener('online', this.onOnline) }
  componentWillUnmount() { window.removeEventListener('online', this.onOnline) }
  private reload = () => { (this.props.reload ?? (() => window.location.reload()))() }
  render() {
    const { error } = this.state
    if (error == null) return this.props.children
    const offline = typeof navigator !== 'undefined' && navigator.onLine === false
    if (isChunkLoadError(error)) {
      return (
        <StateScreen alert icon={offline ? <WifiOff /> : <RefreshCw />} color="sky" title={offline ? 'אין חיבור לרשת' : 'צריך לטעון את הדף מחדש'}
          actions={<Btn variant="dark" onClick={this.reload}><RefreshCw size={16} /> טעינה מחדש</Btn>}>
          {offline ? 'החלק הזה של האתר עוד לא נשמר במכשיר. כשהרשת תחזור הדף ייטען מחדש לבד.' : 'יש גרסה חדשה של האתר, או שהחיבור נקטע באמצע. טעינה מחדש תפתור את זה. שום דבר שכבר נשמר לא יאבד.'}
        </StateScreen>
      )
    }
    return (
      <StateScreen alert icon={<RefreshCw />} color="coral" title="משהו השתבש במסך הזה"
        actions={<><Btn variant="dark" onClick={this.reload}><RefreshCw size={16} /> טעינה מחדש</Btn><Btn variant="ghost" href="#/">לדף הבית</Btn></>}>
        טעינה מחדש בדרך כלל פותרת את זה. אם זה חוזר, כתבו לנו מה עשיתם רגע לפני.
      </StateScreen>
    )
  }
}
