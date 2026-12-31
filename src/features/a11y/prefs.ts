/**
 * What a visitor asked for in the accessibility menu. Kept on this device only, applied as classes on <html>
 * before the first screen is drawn, and never inside our own framed previews (a phone drawn on a page is a picture).
 */
export type Text = 0 | 1 | 2 | 3
export type Flag = 'contrast' | 'light' | 'gray' | 'links' | 'heads' | 'font' | 'space' | 'still' | 'cursor'
export interface Prefs { text: Text; on: Flag[] }
export const TEXT_SCALE = [1, 1.15, 1.3, 1.5] as const
export const FLAGS: Flag[] = ['contrast', 'light', 'gray', 'links', 'heads', 'font', 'space', 'still', 'cursor']
export const NONE: Prefs = { text: 0, on: [] }
const KEY = 'givemitz:a11y'

export function parsePrefs(raw: string | null): Prefs {
  try {
    const p = JSON.parse(raw ?? 'null') as Partial<Prefs> | null
    if (!p || typeof p !== 'object') return NONE
    const on = Array.isArray(p.on) ? FLAGS.filter((f) => p.on!.includes(f)) : []
    return { text: p.text === 1 || p.text === 2 || p.text === 3 ? p.text : 0, on: on.includes('contrast') ? on.filter((f) => f !== 'light') : on }
  } catch { return NONE }
}
export const readPrefs = (): Prefs => { try { return parsePrefs(localStorage.getItem(KEY)) } catch { return NONE } }

const framed = () => { try { return window.self !== window.top } catch { return true } }
export const toggleFlag = (p: Prefs, f: Flag): Prefs => {
  if (p.on.includes(f)) return { ...p, on: p.on.filter((x) => x !== f) }
  // the two contrasts replace each other
  const off: Flag | null = f === 'contrast' ? 'light' : f === 'light' ? 'contrast' : null
  return { ...p, on: [...p.on.filter((x) => x !== off), f] }
}

let still = false
/** Code asks the browser whether to move; while motion is stopped here, the answer is "no". */
function hookMotion() {
  const real = window.matchMedia?.bind(window)
  if (!real) return
  window.matchMedia = (q: string) => {
    const m = real(q)
    if (!still || !q.includes('prefers-reduced-motion')) return m
    const matches = !/no-preference/.test(q)
    return new Proxy(m, { get: (t, k) => { if (k === 'matches') return matches; const v = Reflect.get(t, k, t) as unknown; return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(t) : v } })
  }
}

export function applyPrefs(p: Prefs) {
  const el = document.documentElement
  for (const f of FLAGS) el.classList.toggle(`ax-${f}`, p.on.includes(f))
  const k = TEXT_SCALE[p.text]
  if (p.text) { el.style.setProperty('--ax-text', String(k)); el.style.setProperty('--ax-big', String(1 + (k - 1) * 0.35)); el.style.setProperty('--ax-ui', String(Math.min(k, 1.1))) } else { el.style.removeProperty('--ax-text'); el.style.removeProperty('--ax-big'); el.style.removeProperty('--ax-ui') }
  el.classList.toggle('ax-roomy', p.text > 0 || p.on.includes('space') || p.on.includes('font'))
  still = p.on.includes('still')
  if (still) document.querySelectorAll('video').forEach((v) => v.pause())
}
export function savePrefs(p: Prefs) {
  try { if (p.text || p.on.length) localStorage.setItem(KEY, JSON.stringify(p)); else localStorage.removeItem(KEY) } catch { /* the choice still holds for this visit */ }
}

if (typeof window !== 'undefined' && !framed()) { hookMotion(); applyPrefs(readPrefs()) }
