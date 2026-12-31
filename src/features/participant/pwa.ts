/**
 * ws-participant: install the app (PWA) and register the app-shell service worker (scripts/pwa-plugin.ts).
 * Production builds only, https (or localhost) only. The worker never caches API answers or personal data.
 */
import { useEffect, useState } from 'react'
import { siteRoot } from '../../lib/paths'

export function registerShell(nav: Navigator = navigator, loc: Location = location, prod = import.meta.env.PROD) {
  if (!prod || !('serviceWorker' in nav) || (loc.protocol !== 'https:' && loc.hostname !== 'localhost')) return false
  const root = siteRoot(loc.pathname ?? '/').replace(/[^/]*$/, '')
  nav.serviceWorker.register(`${root}sw.js`, { scope: root }).catch(() => { /* the app works without it */ })
  return true
}

type PromptEvent = Event & { prompt(): Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> }
let deferred: PromptEvent | null = null
const subs = new Set<() => void>()
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e as PromptEvent; subs.forEach((f) => f()) })
  window.addEventListener('appinstalled', () => { deferred = null; subs.forEach((f) => f()) })
}

type Nav = Pick<Navigator, 'userAgent' | 'maxTouchPoints'> & { standalone?: boolean }

/** iPhone, iPod and iPad. iPadOS Safari introduces itself as a Mac ("Macintosh"), so a Mac with a touch screen is an iPad. */
export function isIOS(nav: Nav = navigator): boolean {
  return /iphone|ipad|ipod/i.test(nav.userAgent) || (/Macintosh/.test(nav.userAgent) && (nav.maxTouchPoints ?? 0) > 1)
}

/** Opened from the home screen (iOS also says so through navigator.standalone). */
export function isInstalled(nav: Nav = navigator): boolean {
  return (typeof window !== 'undefined' && !!window.matchMedia?.('(display-mode: standalone)').matches) || !!nav.standalone
}

/**
 * How to add the site to the home screen where the browser has no install prompt (no beforeinstallprompt:
 * Safari on iPhone, iPad and Mac, Firefox, or Chrome once it has decided not to offer it).
 */
export function installHint(nav: Nav = navigator): string {
  const ua = nav.userAgent
  if (isIOS(nav)) return 'באייפון ובאייפד: לוחצים על כפתור השיתוף ⬆️ ובוחרים "הוספה למסך הבית".'
  if (/firefox|fxios/i.test(ua)) return /android/i.test(ua)
    ? 'בפיירפוקס: תפריט ⋮ ← "הוספה למסך הבית".'
    : 'בפיירפוקס במחשב אין הוספה למסך הבית. אפשר לשמור את הדף במועדפים, או לפתוח אותו בכרום ולהוסיף משם.'
  if (/safari/i.test(ua) && !/chrome|chromium|crios|edg|android/i.test(ua)) return 'בספארי במחשב: לוחצים על כפתור השיתוף ⬆️ ובוחרים להוסיף את האתר כאפליקציה.'
  return 'בכרום: תפריט ⋮ ← "התקנת האפליקציה" או "הוספה למסך הבית".'
}

/** 'prompt' = the browser offers install; 'ios' = Safari on iPhone or iPad (Share → Add to Home Screen); 'installed'; 'none'. */
export function installState(nav: Nav = typeof navigator === 'undefined' ? { userAgent: '', maxTouchPoints: 0 } : navigator): 'prompt' | 'ios' | 'installed' | 'none' {
  if (typeof window === 'undefined') return 'none'
  if (isInstalled(nav)) return 'installed'
  if (deferred) return 'prompt'
  return isIOS(nav) ? 'ios' : 'none'
}

export function useInstall() {
  const [state, setState] = useState(() => installState())
  useEffect(() => { const f = () => setState(installState()); subs.add(f); return () => { subs.delete(f) } }, [])
  const install = async () => {
    if (!deferred) return false
    const e = deferred; deferred = null
    await e.prompt()
    const r = await e.userChoice.catch(() => ({ outcome: 'dismissed' as const }))
    setState(installState())
    return r.outcome === 'accepted'
  }
  return { state, install }
}
