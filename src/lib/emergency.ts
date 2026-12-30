/**
 * Emergency mode: one switch with the war's name, and the public pages speak about the war. Two sources: a preview kept in this
 * browser only (to see it before anybody else does), and the platform's own switch on the server (R122), read once per visit.
 * Nothing a visitor types or a link carries can turn it on for somebody else.
 */
import { useSyncExternalStore } from 'react'
import { LIVE } from '../config/live'

const KEY = 'givemitz:emergency:preview'
const clean = (s: unknown) => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim().slice(0, 40) : '')
const subs = new Set<() => void>()
let server = '', asked = false

const preview = () => { try { return clean(localStorage.getItem(KEY)) } catch { return '' } }
const now = () => preview() || server
const tell = () => subs.forEach((f) => f())

/** whether this deployment has the server switch at all */
export const canPublish = () => !!LIVE?.accepted?.emergency

function ask() {
  if (asked || !canPublish()) return
  asked = true
  void fetch(`${LIVE!.projectUrl}functions/v1/campaign-api`, { method: 'POST', body: JSON.stringify({ action: 'emergency' }), headers: { apikey: LIVE!.publishableKey, 'content-type': 'application/json' } })
    .then((r) => (r.ok ? r.json() : null)).then((r) => { server = clean(r?.name); tell() }).catch(() => {})
}

export function setPreview(name: string) {
  try { if (clean(name)) localStorage.setItem(KEY, clean(name)); else localStorage.removeItem(KEY) } catch { /* private mode */ }
  tell()
}

/** shown in this browser only, so this browser may switch it off from anywhere */
export const isPreview = () => preview() !== ''

/** what the operator just published, so this screen shows it without a reload */
export function published(name: string) { server = clean(name); setPreview('') }

const subscribe = (f: () => void) => { ask(); subs.add(f); window.addEventListener('storage', f); return () => { subs.delete(f); window.removeEventListener('storage', f) } }

/** the war's name while emergency mode is on, '' otherwise */
export const useEmergency = () => useSyncExternalStore(subscribe, now, () => '')
