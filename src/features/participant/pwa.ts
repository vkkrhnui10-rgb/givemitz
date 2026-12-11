/**
 * ws-participant: install the app (PWA) and register the app-shell service worker (scripts/pwa-plugin.ts).
 * Production builds only, https (or localhost) only. The worker never caches API answers or personal data.
 */
import { useEffect, useState } from 'react'

export function registerShell(nav: Navigator = navigator, loc: Location = location, prod = import.meta.env.PROD) {
  if (!prod || !('serviceWorker' in nav) || (loc.protocol !== 'https:' && loc.hostname !== 'localhost')) return false
  nav.serviceWorker.register('./sw.js', { scope: './' }).catch(() => { /* the app works without it */ })
  return true
}

type PromptEvent = Event & { prompt(): Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> }
let deferred: PromptEvent | null = null
const subs = new Set<() => void>()
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e as PromptEvent; subs.forEach((f) => f()) })
  window.addEventListener('appinstalled', () => { deferred = null; subs.forEach((f) => f()) })
}

/** 'prompt' = the browser offers install; 'ios' = Safari (Share → Add to Home Screen); 'installed'; 'none'. */
export function installState(): 'prompt' | 'ios' | 'installed' | 'none' {
  if (typeof window === 'undefined') return 'none'
  if (window.matchMedia?.('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone) return 'installed'
  if (deferred) return 'prompt'
  return /iphone|ipad|ipod/i.test(navigator.userAgent) ? 'ios' : 'none'
}

export function useInstall() {
  const [state, setState] = useState(installState)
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
