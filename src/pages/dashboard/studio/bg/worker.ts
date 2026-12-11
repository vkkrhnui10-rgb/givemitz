/// <reference lib="webworker" />
/**
 * Background removal, off the main thread: the segmentation model runs here with ONNX Runtime Web (WASM), so the
 * editor stays responsive while it works. The model is fetched once (kept in Cache Storage), only when asked.
 * Photos never leave the device: this worker gets pixels and gives back a mask, nothing is sent anywhere.
 */
import * as ort from 'onnxruntime-web/wasm'
// The runtime's own files, served with the app (the package does not export them, hence the path).
import wasmUrl from '../../../../../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm?url'
import mjsUrl from '../../../../../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.mjs?url'

export type ToWorker = { type: 'run'; id: number; modelParts: string[]; sha256: string; input: Float32Array; size: number; output: 'clip' | 'minmax' | 'sigmoid' }
export type FromWorker =
  | { type: 'progress'; id: number; stage: 'download'; loaded: number; total: number }
  | { type: 'progress'; id: number; stage: 'prepare' | 'run' }
  | { type: 'done'; id: number; mask: Float32Array; ms: number }
  | { type: 'error'; id: number; message: string }

const post = (m: FromWorker, t?: Transferable[]) => (self as unknown as DedicatedWorkerGlobalScope).postMessage(m, t ?? [])
let session: Promise<ort.InferenceSession> | null = null

const cacheName = (sha: string) => `gm-bg-${sha.slice(0, 16).toLowerCase()}`

async function fetchParts(id: number, parts: string[], sha: string): Promise<Uint8Array> {
  // One cache per model file: a new model leaves the old one's parts to be cleared.
  if ('caches' in self) for (const k of await caches.keys().catch(() => [] as string[])) if (k.startsWith('gm-bg-') && k !== cacheName(sha)) await caches.delete(k).catch(() => {})
  const cache = 'caches' in self ? await caches.open(cacheName(sha)).catch(() => null) : null
  const bufs: Uint8Array[] = []
  const heads = await Promise.all(parts.map(async (u) => (cache ? await cache.match(u) : undefined) ?? null))
  let total = 0, loaded = 0
  const res = await Promise.all(parts.map(async (u, i) => heads[i] ?? fetch(u).then((r) => { if (!r.ok) throw new Error(`MODEL_${r.status}`); return r })))
  for (const r of res) total += Number(r.headers.get('content-length') ?? 0)
  for (const [i, r] of res.entries()) {
    const reader = r.clone().body?.getReader()
    if (!reader) { const b = new Uint8Array(await r.arrayBuffer()); bufs.push(b); loaded += b.length; continue }
    const chunks: Uint8Array[] = []
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      chunks.push(value); loaded += value.length
      post({ type: 'progress', id, stage: 'download', loaded, total: Math.max(total, loaded) })
    }
    const b = new Uint8Array(chunks.reduce((a, c) => a + c.length, 0))
    let at = 0; for (const c of chunks) { b.set(c, at); at += c.length }
    bufs.push(b)
    if (cache && !heads[i]) await cache.put(parts[i], new Response(b, { headers: { 'content-type': 'application/octet-stream' } })).catch(() => {})
  }
  const all = new Uint8Array(bufs.reduce((a, b) => a + b.length, 0))
  let at = 0; for (const b of bufs) { all.set(b, at); at += b.length }
  return all
}

self.onmessage = async (e: MessageEvent<ToWorker>) => {
  const m = e.data
  if (m.type !== 'run') return
  try {
    if (!session) {
      ort.env.wasm.wasmPaths = { wasm: wasmUrl, mjs: mjsUrl }
      // Several threads need a cross-origin isolated page; otherwise one thread (slower, still works).
      ort.env.wasm.numThreads = (self as unknown as { crossOriginIsolated?: boolean }).crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 2) : 1
      session = fetchParts(m.id, m.modelParts, m.sha256).then(async (bytes) => {
        post({ type: 'progress', id: m.id, stage: 'prepare' })
        // The model runs only if it is exactly the file the manifest names.
        const hex = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as BufferSource))].map((b) => b.toString(16).padStart(2, '0')).join('')
        if (hex !== m.sha256.toLowerCase()) { if ('caches' in self) await caches.delete(cacheName(m.sha256)).catch(() => {}); throw new Error('MODEL_INTEGRITY') }
        return ort.InferenceSession.create(bytes, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' })
      })
      session.catch(() => { session = null })
    }
    const s = await session
    post({ type: 'progress', id: m.id, stage: 'run' })
    const t = performance.now()
    const out = await s.run({ [s.inputNames[0]]: new ort.Tensor('float32', m.input, [1, 3, m.size, m.size]) })
    const raw = out[s.outputNames[0]].data as Float32Array
    const mask = raw.slice(0, m.size * m.size)
    if (m.output === 'sigmoid') for (let i = 0; i < mask.length; i++) mask[i] = 1 / (1 + Math.exp(-mask[i]))
    else if (m.output === 'clip') for (let i = 0; i < mask.length; i++) mask[i] = Math.min(1, Math.max(0, mask[i]))
    else {
      let lo = Infinity, hi = -Infinity
      for (const v of mask) { if (v < lo) lo = v; if (v > hi) hi = v }
      const k = 1 / Math.max(hi - lo, 1e-6)
      for (let i = 0; i < mask.length; i++) mask[i] = (mask[i] - lo) * k
    }
    post({ type: 'done', id: m.id, mask, ms: Math.round(performance.now() - t) }, [mask.buffer])
  } catch (err) { post({ type: 'error', id: m.id, message: (err as Error)?.message || 'BG_FAILED' }) }
}
