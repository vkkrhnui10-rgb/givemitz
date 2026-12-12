/**
 * Recolours the owner's chest layers for a box type (ws-boxtypes). Pure pixel maths on RGBA (tested in node), plus a small
 * cache that turns loaded layers into recoloured canvases once per type and size.
 *
 * Every pixel keeps its own light and shading; only its hue family moves:
 *  - lacquer (hue ~205–315°, saturated): rotated to the type's hue, keeping the chest's own spread of blues and violets;
 *  - accents (hue ~145–205°, saturated): the turquoise crystals and light lines, to the type's accent hue;
 *  - metal (unsaturated), only when the type has a metal colour: its brightness carried by that colour, highlights stay pale.
 * Membership is smooth (no hard edges between the zones). Inside the logo plate the accents and the metal never change, so the
 * GiveMitz logo (white letters, turquoise heart and dot) stays exact on every type.
 */
import { HERO } from './heroManifest'
import { ACC_CENTER, LAC_CENTER, hd, variantKey, type HeroVariant, type HueMap } from './variants'
import type { HeroLayers, HeroSize } from './hero'
import type { RGB } from './geo'
import type { GiftLayers, GiftSize } from './gift'
import { giftKey, type GiftLook, type PartMap } from './variants'

const ss = (e0: number, e1: number, x: number) => { const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t) }
/** The logo plate, in the chest image's own 0..1 coordinates, and its soft edge. */
export const PLATE = { x0: 0.155, y0: 0.555, x1: 0.7, y1: 0.735, feather: 0.006 } as const
export function plateMask(u: number, v: number): number {
  const f = PLATE.feather
  const dx = Math.min(u - PLATE.x0, PLATE.x1 - u), dy = Math.min(v - PLATE.y0, PLATE.y1 - v)
  return ss(-f, f, Math.min(dx, dy))
}

/** HSV channel of one pixel through a hue map (h in degrees, s and v 0..1), written to out[0..2] as 0..1 RGB. */
function mapPx(h: number, s: number, v: number, m: HueMap, center: number, out: number[]) {
  let H = m[0] + hd(h, center) * m[1]
  const S = Math.min(1, s * m[2]), V = Math.min(1, v * m[3])
  H = ((((H % 360) + 360) % 360) / 60)
  const i = Math.floor(H) % 6, f = H - Math.floor(H), p = V * (1 - S), q = V * (1 - S * f), t = V * (1 - S * (1 - f))
  switch (i) {
    case 0: out[0] = V; out[1] = t; out[2] = p; break
    case 1: out[0] = q; out[1] = V; out[2] = p; break
    case 2: out[0] = p; out[1] = V; out[2] = t; break
    case 3: out[0] = p; out[1] = q; out[2] = V; break
    case 4: out[0] = t; out[1] = p; out[2] = V; break
    default: out[0] = V; out[1] = p; out[2] = q
  }
}

export interface TintMaps { lac: HueMap | null; acc: HueMap | null; metal: RGB | null }

/**
 * Recolours RGBA pixels in place. `rect` = where these pixels sit in the chest image ([x, y, w, h] in 0..1), so the logo plate
 * can be protected in any layer.
 */
export function tintPixels(px: Uint8ClampedArray, w: number, h: number, maps: TintMaps, rect: readonly number[] = [0, 0, 1, 1]) {
  const { lac, acc, metal } = maps
  if (!lac && !acc && !metal) return
  const lacO = [0, 0, 0], accO = [0, 0, 0]
  const met = metal ? [metal[0] / 255, metal[1] / 255, metal[2] / 255] : null
  for (let y = 0; y < h; y++) {
    const v0 = rect[1] + ((y + 0.5) / h) * rect[3]
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4
      if (px[i + 3] === 0) continue
      const r = px[i] / 255, g = px[i + 1] / 255, b = px[i + 2] / 255
      const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn
      const s = mx > 1e-6 ? d / mx : 0
      let hue = 0
      if (d > 1e-6) { hue = mx === r ? (g - b) / d : mx === g ? 2 + (b - r) / d : 4 + (r - g) / d; hue = ((((hue / 6) % 1) + 1) % 1) * 360 }
      const sat = ss(0.1, 0.28, s)
      const plate = plateMask(rect[0] + ((x + 0.5) / w) * rect[2], v0)
      let R = r, G = g, B = b
      if (lac) {
        const wl = ss(196, 212, hue) * (1 - ss(305, 325, hue)) * sat
        if (wl > 0) { mapPx(hue, s, mx, lac, LAC_CENTER, lacO); R += (lacO[0] - R) * wl; G += (lacO[1] - G) * wl; B += (lacO[2] - B) * wl }
      }
      if (acc) {
        const wa = ss(140, 155, hue) * (1 - ss(196, 212, hue)) * sat * (1 - plate)
        if (wa > 0) { mapPx(hue, s, mx, acc, ACC_CENTER, accO); R += (accO[0] - R) * wa; G += (accO[1] - G) * wa; B += (accO[2] - B) * wa }
      }
      if (met) {
        const wm = (1 - sat) * (1 - plate)
        if (wm > 0) {
          const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b, hi = Math.max(0, lum - 0.72) / 0.28 * lum
          const mr = Math.min(1, (lum * met[0] + (1 - met[0]) * hi) * 1.12), mg = Math.min(1, (lum * met[1] + (1 - met[1]) * hi) * 1.12), mb = Math.min(1, (lum * met[2] + (1 - met[2]) * hi) * 1.12)
          R += (mr - R) * wm; G += (mg - G) * wm; B += (mb - B) * wm
        }
      }
      px[i] = Math.round(R * 255); px[i + 1] = Math.round(G * 255); px[i + 2] = Math.round(B * 255)
    }
  }
}

type Cv = HTMLCanvasElement | OffscreenCanvas
function canvas(w: number, h: number): Cv | null {
  const O = (globalThis as unknown as { OffscreenCanvas?: new (w: number, h: number) => OffscreenCanvas }).OffscreenCanvas
  if (O) return new O(w, h)
  if (typeof document !== 'undefined') return Object.assign(document.createElement('canvas'), { width: w, height: h })
  return null
}
function size(im: CanvasImageSource): [number, number] {
  const a = im as { naturalWidth?: number; naturalHeight?: number; width?: number | { baseVal: { value: number } }; height?: number | { baseVal: { value: number } } }
  const w = a.naturalWidth || (typeof a.width === 'number' ? a.width : 0), h = a.naturalHeight || (typeof a.height === 'number' ? a.height : 0)
  return [w, h]
}
function tintOne(im: CanvasImageSource, maps: TintMaps, rect: readonly number[]): CanvasImageSource {
  const [w, h] = size(im)
  const cv = w && h ? canvas(w, h) : null
  const g = cv?.getContext('2d') as CanvasRenderingContext2D | null | undefined
  if (!cv || !g) return im
  g.drawImage(im, 0, 0)
  try {
    const data = g.getImageData(0, 0, w, h)
    tintPixels(data.data, w, h, maps, rect)
    g.putImageData(data, 0, 0)
  } catch { return im }
  return cv
}

const done = new Map<string, HeroLayers>()
const busy = new Map<string, Promise<HeroLayers>>()
const L = HERO.layers
/** The recoloured layers of a type at a size, when ready (the owner's own layers for the original type). */
export function tintedLayers(v: HeroVariant, size: HeroSize, src: HeroLayers | null): HeroLayers | null {
  if (!src) return null
  const k = variantKey(v)
  if (k === 'orig') return src
  return done.get(`${k}@${size}`) ?? null
}
/**
 * Makes the recoloured layers (one layer per animation frame, so a phone never stalls on the whole set at once).
 * Resolves at once for the original type.
 */
export function prepareTint(v: HeroVariant, size: HeroSize, src: HeroLayers): Promise<HeroLayers> {
  const k = variantKey(v), id = `${k}@${size}`
  if (k === 'orig') return Promise.resolve(src)
  const ready = done.get(id)
  if (ready) return Promise.resolve(ready)
  let p = busy.get(id)
  if (!p) {
    const maps: TintMaps = { lac: v.lac, acc: v.acc, metal: v.metal }
    const next = () => new Promise<void>((res) => (typeof requestAnimationFrame === 'function' && typeof document !== 'undefined' && !document.hidden ? requestAnimationFrame(() => res()) : setTimeout(res, 0)))
    p = (async () => {
      const out = {} as HeroLayers
      for (const name of ['body', 'lid', 'gem', 'bow'] as const) { await next(); out[name] = tintOne(src[name], maps, L[name]) }
      done.set(id, out); busy.delete(id)
      return out
    })()
    busy.set(id, p)
  }
  return p
}
/** Drop the cache (tests). */
export function resetTint() { done.clear(); busy.clear(); gdone.clear(); gbusy.clear() }

// ---------- the gift box (ws-giftbox): box layers and ribbon layers recolour separately; the heart never ----------

/** Recolours RGBA pixels whose hue is within `m.win`° of `m.from` (saturated pixels only; smooth edges of the window). */
export function tintPart(px: Uint8ClampedArray, m: PartMap) {
  const o = [0, 0, 0]
  for (let i = 0; i < px.length; i += 4) {
    if (px[i + 3] === 0) continue
    const r = px[i] / 255, g = px[i + 1] / 255, b = px[i + 2] / 255
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn, s = mx > 1e-6 ? d / mx : 0
    if (d < 1e-6) continue
    let hue = mx === r ? (g - b) / d : mx === g ? 2 + (b - r) / d : 4 + (r - g) / d; hue = ((((hue / 6) % 1) + 1) % 1) * 360
    const dist = Math.abs(hd(hue, m.from))
    const w = (1 - ss(m.win * 0.75, m.win, dist)) * ss(0.12, 0.3, s)
    if (w <= 0) continue
    mapPx(hue, s, mx, m.to, m.from, o)
    px[i] = Math.round((r + (o[0] - r) * w) * 255); px[i + 1] = Math.round((g + (o[1] - g) * w) * 255); px[i + 2] = Math.round((b + (o[2] - b) * w) * 255)
  }
}
function tintImg(im: CanvasImageSource, m: PartMap | null): CanvasImageSource {
  if (!m) return im
  const [w, h] = size(im)
  const cv = w && h ? canvas(w, h) : null
  const g = cv?.getContext('2d') as CanvasRenderingContext2D | null | undefined
  if (!cv || !g) return im
  g.drawImage(im, 0, 0)
  try { const data = g.getImageData(0, 0, w, h); tintPart(data.data, m); g.putImageData(data, 0, 0) } catch { return im }
  return cv
}
const gdone = new Map<string, GiftLayers>()
const gbusy = new Map<string, Promise<GiftLayers>>()
export function tintedGift(gl: GiftLook, z: GiftSize, src: GiftLayers | null): GiftLayers | null {
  if (!src) return null
  const k = giftKey(gl)
  if (k.endsWith(':orig')) return src
  return gdone.get(`${k}@${z}`) ?? null
}
export function prepareGiftTint(gl: GiftLook, z: GiftSize, src: GiftLayers): Promise<GiftLayers> {
  const k = giftKey(gl), id = `${k}@${z}`
  if (k.endsWith(':orig')) return Promise.resolve(src)
  const ready = gdone.get(id); if (ready) return Promise.resolve(ready)
  let p = gbusy.get(id)
  if (!p) {
    const next = () => new Promise<void>((res) => (typeof requestAnimationFrame === 'function' && typeof document !== 'undefined' && !document.hidden ? requestAnimationFrame(() => res()) : setTimeout(res, 0)))
    p = (async () => {
      const out = { heart: src.heart } as GiftLayers
      for (const n of ['body', 'lid'] as const) { await next(); out[n] = tintImg(src[n], gl.box) }
      for (const n of ['band', 'bow'] as const) { await next(); out[n] = tintImg(src[n], gl.rib) }
      gdone.set(id, out); gbusy.delete(id)
      return out
    })()
    gbusy.set(id, p)
  }
  return p
}
