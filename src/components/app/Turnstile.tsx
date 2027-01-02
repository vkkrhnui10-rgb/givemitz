/**
 * Human check for joining a LIVE campaign (Cloudflare Turnstile, the provider the server verifies).
 * Loaded only when a live campaign needs it and a public site key is configured. A token is single-use:
 * every join attempt, including a retry, takes a fresh token (the parent bumps `nonce` to reset).
 */
import { useEffect, useRef } from 'react'
import { LIVE } from '../../config/live'

type TurnstileApi = { render(el: HTMLElement, o: Record<string, unknown>): string; reset(id: string): void; remove(id: string): void }
declare global { interface Window { turnstile?: TurnstileApi } }

let loading: Promise<TurnstileApi> | null = null
function load(): Promise<TurnstileApi> {
  if (window.turnstile) return Promise.resolve(window.turnstile)
  loading ??= new Promise((resolve, reject) => {
    const s = document.createElement('script')
    s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
    s.async = true
    s.onload = () => (window.turnstile ? resolve(window.turnstile) : reject(new Error('turnstile')))
    s.onerror = () => { loading = null; reject(new Error('turnstile')) }
    document.head.appendChild(s)
  })
  return loading
}

export function Turnstile({ onToken, nonce }: { onToken: (t: string | null) => void; nonce: number }) {
  const el = useRef<HTMLDivElement>(null)
  const id = useRef<string | null>(null)
  const cb = useRef(onToken)
  cb.current = onToken
  useEffect(() => {
    const key = LIVE?.turnstileSiteKey
    if (!key || !el.current) return
    let gone = false
    load().then((t) => {
      if (gone || !el.current) return
      id.current = t.render(el.current, { sitekey: key, language: 'he', appearance: 'interaction-only', callback: (tok: string) => { if (el.current) el.current.hidden = true; cb.current(tok) }, 'expired-callback': () => { if (el.current) el.current.hidden = false; cb.current(null) }, 'error-callback': () => cb.current(null) })
    }).catch(() => cb.current(null))
    return () => { gone = true; if (id.current) window.turnstile?.remove(id.current); id.current = null }
  }, [])
  useEffect(() => { if (nonce && id.current) { cb.current(null); if (el.current) el.current.hidden = false; window.turnstile?.reset(id.current) } }, [nonce])
  return <div ref={el} className="ts-box" />
}
