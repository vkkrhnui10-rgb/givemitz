/**
 * Licensed Hebrew fonts for the studio. Every file is SIL Open Font License 1.1 (licence texts beside the files in
 * public/studio-fonts/licenses/), subset to Hebrew, Latin, digits and common marks, and checked by SHA-256 when it
 * loads. A flyer stores a font by its id in the approved registry (S47 fontId / numberFontId); a live deployment
 * shows only the fonts the operator registered, the demo shows this whole list. Polin and Bingo are not here.
 */
import type { ProDoc, StudioFont } from '../../../domain/studio'
import { BUNDLED_FONTS, thicknesses } from '../../../domain/studioFonts'
import { setLineFace } from './proRender'
import { FLYER_FONT } from './util'

export { BUNDLED_FONTS }

const cache = new Map<string, Promise<string>>()
const fonts = new Map<string, Promise<string>>()
/**
 * The font a flyer is drawn in, with its thicknesses under one CSS family: a line asks for 400, 700 or 900 and gets the face
 * really cut for it, never a smeared one. One that does not arrive is covered by its neighbour.
 */
export function loadFlyerFace(f: StudioFont | null | undefined): Promise<string> {
  const all = f ? thicknesses(f) : []
  if (!f || all.length < 2) return loadStudioFace(f)
  const key = `${f.family}:${f.sha256}`
  if (!fonts.has(key)) fonts.set(key, (async () => {
    const got = (await Promise.all(all.map(async (t) => ({ t, bytes: await fetchFace(t.font).catch(() => null) })))).flatMap(({ t, bytes }) => (bytes ? [{ t, bytes }] : []))
    if (!got.some((x) => x.t.font === f)) throw Error('FONT_UNAVAILABLE')
    if (got.length < all.length) fonts.delete(key)
    const family = `GM-${f.family}-${f.sha256.slice(0, 12)}-${got.length === all.length ? 'all' : got.map((x) => x.t.weight).join('-')}`
    const faces = got.map(({ t, bytes }, i) => new FontFace(family, bytes, { weight: `${i ? got[i - 1].t.weight + 1 : 1} ${i === got.length - 1 ? 1000 : t.weight}` }))
    await Promise.all(faces.map((x) => x.load()))
    faces.forEach((x) => document.fonts.add(x))
    return family
  })().catch(() => { fonts.delete(key); return FLYER_FONT }))
  return fonts.get(key)!
}

/** The ids of fonts that single lines of a flyer ask for. */
export const lineFonts = (d: ProDoc) => [...new Set(d.scene.flatMap((l) => (l.kind === 'text' && l.font.length > 10 ? [l.font] : [])))]
/** Brings them, so the flyer can be drawn. */
export const loadLineFaces = (ids: string[], fonts: StudioFont[]) => Promise.all(ids.map(async (id) => { const f = fonts.find((x) => x.id === id); if (f) setLineFace(id, await loadFlyerFace(f)) }))

/** One face by itself, for a list. Returns the CSS family to draw with; the default font on any problem. */
export function loadStudioFace(f: StudioFont | null | undefined): Promise<string> {
  if (!f) return Promise.resolve(FLYER_FONT)
  const key = `${f.family}:${f.sha256}`
  if (!cache.has(key)) {
    const p = (async () => {
      const bytes = await fetchFace(f)
      const family = `GM-${f.family}-${f.sha256.slice(0, 12)}`
      const face = new FontFace(family, bytes, { weight: '100 900' })
      await face.load()
      document.fonts.add(face)
      return family
    })().catch(() => { cache.delete(key); return FLYER_FONT })
    cache.set(key, p)
  }
  return cache.get(key)!
}

async function fetchFace(f: StudioFont) {
  if (!/^\/studio-fonts\/[A-Za-z0-9_-]{1,100}\.woff2$/.test(f.path) || !/^[a-f0-9]{64}$/.test(f.sha256)) throw Error('FONT_INVALID')
  // Same files and checks as the vendor registry loader, resolved against the app's own address.
  const url = new URL('.' + f.path, document.baseURI)
  if (url.origin !== location.origin) throw Error('FONT_ORIGIN')
  const r = await fetch(url, { redirect: 'error', credentials: 'omit' })
  if (!r.ok) throw Error('FONT_UNAVAILABLE')
  const bytes = new Uint8Array(await r.arrayBuffer())
  if (bytes.length > 2_000_000 || new TextDecoder().decode(bytes.slice(0, 4)) !== 'wOF2') throw Error('FONT_FORMAT')
  const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (x) => x.toString(16).padStart(2, '0')).join('')
  if (hash !== f.sha256) throw Error('FONT_INTEGRITY')
  return bytes
}
