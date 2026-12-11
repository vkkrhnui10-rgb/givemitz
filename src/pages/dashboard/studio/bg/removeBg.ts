/**
 * Removes the background of a picture on this device (see worker.ts). The model is set by the deployment
 * (VITE_GM_BG_MODEL: the folder of model parts, with a manifest.json listing them); without it the feature is
 * not offered. Nothing is downloaded until someone asks to remove a background.
 */
import type { FromWorker, ToWorker } from './worker'

const BASE = (import.meta.env.VITE_GM_BG_MODEL as string | undefined)?.trim() || ''
export const bgAvailable = () => !!BASE && typeof Worker !== 'undefined' && typeof WebAssembly !== 'undefined'

export type BgProgress = { stage: 'download'; loaded: number; total: number } | { stage: 'prepare' | 'run' | 'finish' }
const SIZE = 1024
let worker: Worker | null = null
let seq = 0

async function parts(): Promise<{ list: string[]; sha256: string }> {
  const base = new URL(BASE.endsWith('/') ? BASE : `${BASE}/`, document.baseURI)
  const m = await fetch(new URL('manifest.json', base)).then((r) => { if (!r.ok) throw new Error('MODEL_MANIFEST'); return r.json() }) as { parts: string[]; sha256: string }
  if (!Array.isArray(m.parts) || !m.parts.length || m.parts.some((p) => typeof p !== 'string' || /[/\\]|\.\./.test(p)) || !/^[0-9a-f]{64}$/i.test(m.sha256 ?? '')) throw new Error('MODEL_MANIFEST')
  return { list: m.parts.map((p) => new URL(p, base).href), sha256: m.sha256 }
}

const load = (src: string) => new Promise<HTMLImageElement>((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => bad(new Error('IMAGE')); i.src = src })

/** A data URL of the picture with its background made transparent, at most `max` px on its long side and `bytes` long. */
export async function removeBackground(src: string, onProgress: (p: BgProgress) => void, signal?: AbortSignal, max = 1200, bytes = 1_150_000): Promise<string> {
  const img = await load(src)
  // The model sees the picture squeezed into 1024×1024, values 0..1 less 0.5 (as it was trained).
  const c = document.createElement('canvas'); c.width = c.height = SIZE
  const x = c.getContext('2d', { willReadFrequently: true })!
  x.drawImage(img, 0, 0, SIZE, SIZE)
  const px = x.getImageData(0, 0, SIZE, SIZE).data
  let mx = 1; for (let i = 0; i < px.length; i += 4) mx = Math.max(mx, px[i], px[i + 1], px[i + 2])
  const input = new Float32Array(3 * SIZE * SIZE), n = SIZE * SIZE
  for (let i = 0; i < n; i++) { input[i] = px[i * 4] / mx - 0.5; input[n + i] = px[i * 4 + 1] / mx - 0.5; input[2 * n + i] = px[i * 4 + 2] / mx - 0.5 }

  const { list, sha256 } = await parts()
  worker ??= new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
  const w = worker, id = ++seq
  const mask = await new Promise<Float32Array>((ok, bad) => {
    const stop = () => { w.terminate(); if (worker === w) worker = null; bad(new DOMException('cancelled', 'AbortError')) }
    signal?.addEventListener('abort', stop, { once: true })
    w.onmessage = (e: MessageEvent<FromWorker>) => {
      const m = e.data
      if (m.id !== id) return
      if (m.type === 'progress') onProgress(m.stage === 'download' ? { stage: 'download', loaded: m.loaded, total: m.total } : { stage: m.stage })
      else { signal?.removeEventListener('abort', stop); if (m.type === 'done') ok(m.mask); else bad(new Error(m.message)) }
    }
    w.onerror = () => { signal?.removeEventListener('abort', stop); bad(new Error('BG_WORKER')) }
    w.postMessage({ type: 'run', id, modelParts: list, sha256, input, size: SIZE } satisfies ToWorker, [input.buffer])
  })
  onProgress({ stage: 'finish' })

  // The mask, stretched back to the picture, becomes its transparency.
  const mc = document.createElement('canvas'); mc.width = mc.height = SIZE
  const md = mc.getContext('2d')!.createImageData(SIZE, SIZE)
  for (let i = 0; i < n; i++) { md.data[i * 4 + 3] = Math.round(Math.min(1, Math.max(0, mask[i])) * 255) }
  mc.getContext('2d')!.putImageData(md, 0, 0)
  let scale = Math.min(1, max / Math.max(img.width, img.height))
  for (let tries = 0; tries < 6; tries++) {
    const o = document.createElement('canvas')
    o.width = Math.max(1, Math.round(img.width * scale)); o.height = Math.max(1, Math.round(img.height * scale))
    const g = o.getContext('2d')!
    g.drawImage(img, 0, 0, o.width, o.height)
    g.globalCompositeOperation = 'destination-in'
    g.imageSmoothingQuality = 'high'
    g.drawImage(mc, 0, 0, o.width, o.height)
    // WebP keeps transparency and is small where the browser can write it; elsewhere PNG.
    let url = o.toDataURL('image/webp', 0.9)
    if (!url.startsWith('data:image/webp')) url = o.toDataURL('image/png')
    if (url.length <= bytes) return url
    scale *= 0.8
  }
  throw new Error('BG_TOO_BIG')
}
