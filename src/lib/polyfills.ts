/**
 * The few browser functions the app calls that are newer than the browsers it is built for (vite: Safari/iOS 16.4,
 * Chrome 111, Firefox 114). Loaded first, from main.tsx. Each one is added only where the browser lacks it.
 *
 * AbortSignal.any (Safari 17.4, Chrome 116, Firefox 124): every call to the server goes through it (the vendored
 * product runtime joins its own cancel signal with each request's timeout), so without it an iPhone on iOS 16 or
 * iOS 17.0-17.3 could not send a report, join or open the dashboard: each call threw "AbortSignal.any is not a function".
 */
type AnyFn = (signals: Iterable<AbortSignal>) => AbortSignal

export function abortSignalAny(signals: Iterable<AbortSignal>): AbortSignal {
  const list = [...signals]
  const out = new AbortController()
  const done = list.find((s) => s.aborted)
  if (done) { out.abort(done.reason); return out.signal }
  const stop = () => { for (const s of list) s.removeEventListener('abort', onAbort) }
  function onAbort(this: AbortSignal) { stop(); out.abort(this.reason) }
  for (const s of list) s.addEventListener('abort', onAbort)
  return out.signal
}

export function installPolyfills(g: { AbortSignal?: { any?: AnyFn } } = globalThis as never) {
  if (g.AbortSignal && typeof g.AbortSignal.any !== 'function') g.AbortSignal.any = abortSignalAny
}

installPolyfills()
