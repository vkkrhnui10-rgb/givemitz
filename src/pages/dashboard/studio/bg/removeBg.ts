/**
 * Removes the background of a picture on this device (see worker.ts and MODEL.md). The model is set by the
 * deployment (VITE_GM_BG_MODEL: the folder of model parts, with a manifest.json describing them); without it the
 * feature is not offered. Nothing is downloaded until someone asks to remove a background.
 */
import type { FromWorker, ToWorker } from './worker'
import { removeFlat, type Holes } from './flat'

const BASE = (import.meta.env.VITE_GM_BG_MODEL as string | undefined)?.trim() || ''
export const bgAvailable = () => !!BASE && typeof Worker !== 'undefined' && typeof WebAssembly !== 'undefined'

export type BgProgress = { stage: 'download'; loaded: number; total: number } | { stage: 'prepare' | 'run' | 'finish' }
/**
 * What the manifest says about its model: the files, their checksum, the square size the model takes, how pixels
 * are scaled (`mean`/`std` per channel, on 0..1 values) and what its output is (`clip`: already 0..1, `minmax`:
 * stretch to 0..1, `sigmoid`: raw scores).
 */
export type BgModel = { list: string[]; sha256: string; bytes: number; size: number; mean: [number, number, number]; std: [number, number, number]; output: 'clip' | 'minmax' | 'sigmoid' }
let worker: Worker | null = null
let seq = 0

const trio = (v: unknown, d: [number, number, number]): [number, number, number] =>
  Array.isArray(v) && v.length === 3 && v.every((n) => typeof n === 'number' && Number.isFinite(n)) ? [v[0], v[1], v[2]] : d

/** Checks a manifest and resolves its parts against the model folder; throws MODEL_MANIFEST if anything is off. */
export function readManifest(m: unknown, base: URL): BgModel {
  const o = (m ?? {}) as Record<string, unknown>
  const parts = o.parts, sha = o.sha256, size = o.size ?? 1024, out = o.output ?? 'minmax'
  if (!Array.isArray(parts) || !parts.length || parts.some((p) => typeof p !== 'string' || /[/\\]|\.\./.test(p)) || typeof sha !== 'string' || !/^[0-9a-f]{64}$/i.test(sha)) throw new Error('MODEL_MANIFEST')
  if (typeof size !== 'number' || size < 128 || size > 2048 || size % 16 || !['clip', 'minmax', 'sigmoid'].includes(out as string)) throw new Error('MODEL_MANIFEST')
  const std = trio(o.std, [1, 1, 1])
  if (std.some((n) => n <= 0)) throw new Error('MODEL_MANIFEST')
  const bytes = typeof o.bytes === 'number' && Number.isFinite(o.bytes) && o.bytes > 0 ? o.bytes : 0
  return { list: (parts as string[]).map((p) => new URL(p, base).href), sha256: sha, bytes, size, mean: trio(o.mean, [0.5, 0.5, 0.5]), std, output: out as BgModel['output'] }
}

async function model(): Promise<BgModel> {
  const base = new URL(BASE.endsWith('/') ? BASE : `${BASE}/`, document.baseURI)
  const m = await fetch(new URL('manifest.json', base), { cache: 'no-cache' }).then((r) => { if (!r.ok) throw new Error('MODEL_MANIFEST'); return r.json() })
  return readManifest(m, base)
}

/** Whether this device already holds the model (so a tap starts at once), and how much a first tap downloads. */
export async function bgDownload(): Promise<{ cached: boolean; bytes: number }> {
  const cfg = await model()
  if (!('caches' in window)) return { cached: false, bytes: cfg.bytes }
  try {
    const name = `gm-bg-${cfg.sha256.slice(0, 16).toLowerCase()}`
    if (!(await caches.has(name))) return { cached: false, bytes: cfg.bytes }
    const c = await caches.open(name)
    const hits = await Promise.all(cfg.list.map((u) => c.match(u)))
    return { cached: hits.every(Boolean), bytes: cfg.bytes }
  } catch { return { cached: false, bytes: cfg.bytes } }
}

/** RGBA pixels (size×size) to the model's planar float input. */
export function toInput(px: Uint8ClampedArray, size: number, mean: [number, number, number], std: [number, number, number]): Float32Array {
  const n = size * size, input = new Float32Array(3 * n)
  for (let c = 0; c < 3; c++) {
    const k = 1 / (255 * std[c]), b = mean[c] / std[c], o = c * n
    for (let i = 0; i < n; i++) input[o + i] = px[i * 4 + c] * k - b
  }
  return input
}

const load = (src: string) => new Promise<HTMLImageElement>((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => bad(new Error('IMAGE')); i.src = src })

/** A data URL of the picture with its background made transparent, at most `max` px on its long side and `bytes` long. */
export async function removeBackground(src: string, onProgress: (p: BgProgress) => void, signal?: AbortSignal, max = 1200, bytes = 1_150_000): Promise<string> {
  const img = await load(src)
  const cfg = await model()
  const SIZE = cfg.size, n = SIZE * SIZE
  // The model sees the picture squeezed into its square, scaled the way it was trained.
  const c = document.createElement('canvas'); c.width = c.height = SIZE
  const x = c.getContext('2d', { willReadFrequently: true })!
  x.imageSmoothingQuality = 'high'
  x.drawImage(img, 0, 0, SIZE, SIZE)
  const input = toInput(x.getImageData(0, 0, SIZE, SIZE).data, SIZE, cfg.mean, cfg.std)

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
    w.postMessage({ type: 'run', id, modelParts: cfg.list, sha256: cfg.sha256, input, size: SIZE, output: cfg.output } satisfies ToWorker, [input.buffer])
  })
  onProgress({ stage: 'finish' })

  // The mask, stretched back to the picture, becomes its transparency.
  const mc = document.createElement('canvas'); mc.width = mc.height = SIZE
  const md = mc.getContext('2d')!.createImageData(SIZE, SIZE)
  for (let i = 0; i < n; i++) { md.data[i * 4 + 3] = Math.round(Math.min(1, Math.max(0, mask[i])) * 255) }
  mc.getContext('2d')!.putImageData(md, 0, 0)
  return fit(img.width, img.height, max, bytes, (g, w, h) => {
    g.drawImage(img, 0, 0, w, h)
    g.globalCompositeOperation = 'destination-in'
    g.imageSmoothingQuality = 'high'
    g.drawImage(mc, 0, 0, w, h)
  })
}

/** Draws at most `max` px on the long side and shrinks until the data URL fits in `bytes`. */
function fit(iw: number, ih: number, max: number, bytes: number, draw: (g: CanvasRenderingContext2D, w: number, h: number) => void): string {
  let scale = Math.min(1, max / Math.max(iw, ih))
  for (let tries = 0; tries < 6; tries++) {
    const o = document.createElement('canvas')
    o.width = Math.max(1, Math.round(iw * scale)); o.height = Math.max(1, Math.round(ih * scale))
    const g = o.getContext('2d')!
    g.imageSmoothingQuality = 'high'
    draw(g, o.width, o.height)
    // WebP keeps transparency and is small where the browser can write it; elsewhere PNG.
    let url = o.toDataURL('image/webp', 0.92)
    if (!url.startsWith('data:image/webp')) url = o.toDataURL('image/png')
    if (url.length <= bytes) return url
    scale *= 0.8
  }
  throw new Error('BG_TOO_BIG')
}

/**
 * The quick way, for logos and graphics on a plain background (flat.ts): no download, well under a second.
 * Null when the picture's edges are not plain, so the model (or a message) takes over.
 */
export async function flatCutout(src: string, holes: Holes, max = 1200, bytes = 1_150_000): Promise<{ url: string; found: number; removed: number } | null> {
  const img = await load(src)
  const s = Math.min(1, max / Math.max(img.width, img.height))
  const w = Math.max(1, Math.round(img.width * s)), h = Math.max(1, Math.round(img.height * s))
  const c = document.createElement('canvas'); c.width = w; c.height = h
  const x = c.getContext('2d', { willReadFrequently: true })!
  x.imageSmoothingQuality = 'high'
  x.drawImage(img, 0, 0, w, h)
  const px = x.getImageData(0, 0, w, h)
  // A picture that already has transparency keeps its own; only its opaque part is looked at.
  const r = removeFlat(px.data, w, h, holes)
  if (!r) return null
  for (let i = 0; i < w * h; i++) r.rgba[i * 4 + 3] = Math.min(r.rgba[i * 4 + 3], px.data[i * 4 + 3])
  x.putImageData(new ImageData(r.rgba, w, h), 0, 0)
  return { url: fit(w, h, max, bytes, (g, ww, hh) => g.drawImage(c, 0, 0, ww, hh)), found: r.holes.found, removed: r.holes.removed }
}
