/**
 * ws-participant: photo compression in the browser (canvas). The picture is decoded, scaled to at most `maxDim` on the
 * long side and `maxPixels` in area, drawn on a fresh canvas (white background) and encoded again. Re-encoding through a
 * canvas keeps only pixels: EXIF, GPS/location, camera and any text chunks of the original file are not carried over.
 * If the result is still larger than `maxBytes`, the size steps down (x0.8) a few times, then it gives up.
 *
 * Live photo proof sends PNG: the campaign-proof server accepts only a strict PNG profile and re-canonicalises it, so a
 * JPEG would be refused. The demo keeps a small JPEG (quality 0.8) preview in this browser.
 */
export interface CompressOptions { type: 'image/png' | 'image/jpeg'; maxDim: number; maxPixels: number; maxBytes: number; quality?: number; maxInputBytes?: number }
export interface Decoded { width: number; height: number; close?(): void }
export interface CanvasLike { width: number; height: number; getContext(t: '2d', o?: unknown): { fillStyle: string; fillRect(x: number, y: number, w: number, h: number): void; drawImage(img: unknown, x: number, y: number, w: number, h: number): void } | null; toBlob(cb: (b: Blob | null) => void, type: string, q?: number): void }
export interface CompressDeps { decode(file: Blob): Promise<Decoded>; canvas(): CanvasLike }

export const PROOF_PNG: CompressOptions = { type: 'image/png', maxDim: 1600, maxPixels: 2_000_000, maxBytes: 2 * 1024 * 1024 }
export const DEMO_JPEG: CompressOptions = { type: 'image/jpeg', quality: 0.8, maxDim: 720, maxPixels: 600_000, maxBytes: 350 * 1024 }
const ACCEPT = ['image/png', 'image/jpeg', 'image/webp']

const browserDeps = (): CompressDeps => ({
  decode: (f) => createImageBitmap(f, { imageOrientation: 'from-image' } as ImageBitmapOptions),
  canvas: () => document.createElement('canvas') as unknown as CanvasLike,
})

/** Target size for an image (never upscales). Exported for tests. */
export function fitSize(w: number, h: number, o: Pick<CompressOptions, 'maxDim' | 'maxPixels'>): { w: number; h: number } {
  const s = Math.min(1, o.maxDim / w, o.maxDim / h, Math.sqrt(o.maxPixels / (w * h)))
  return { w: Math.max(1, Math.floor(w * s)), h: Math.max(1, Math.floor(h * s)) }
}

export async function compressImage(file: Blob, o: CompressOptions, deps: CompressDeps = browserDeps()): Promise<Blob> {
  if (!(file instanceof Blob) || !file.size || file.size > (o.maxInputBytes ?? 15 * 1024 * 1024) || !ACCEPT.includes(file.type)) throw new Error('INVALID_IMAGE')
  let img: Decoded
  try { img = await deps.decode(file) } catch { throw new Error('INVALID_IMAGE') }
  try {
    if (!img.width || !img.height || img.width * img.height > 40_000_000) throw new Error('INVALID_IMAGE')
    let { w, h } = fitSize(img.width, img.height, o)
    for (let i = 0; i < 6; i++) {
      const c = deps.canvas(); c.width = w; c.height = h
      const ctx = c.getContext('2d', { alpha: false })
      if (!ctx) throw new Error('INVALID_IMAGE')
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h); ctx.drawImage(img, 0, 0, w, h)
      const out = await new Promise<Blob | null>((res) => c.toBlob(res, o.type, o.quality))
      if (out && out.type === o.type && out.size > 0 && out.size <= o.maxBytes) return out
      w = Math.max(1, Math.floor(w * 0.8)); h = Math.max(1, Math.floor(h * 0.8))
    }
    throw new Error('REQUEST_TOO_LARGE')
  } finally { img.close?.() }
}

export const blobToDataUrl = (b: Blob) => new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => rej(new Error('INVALID_IMAGE')); r.readAsDataURL(b) })
