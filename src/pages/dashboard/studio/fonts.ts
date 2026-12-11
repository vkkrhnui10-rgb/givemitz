/**
 * Licensed Hebrew fonts for the studio. Every file is SIL Open Font License 1.1 (licence texts beside the files in
 * public/studio-fonts/licenses/), subset to Hebrew, Latin, digits and common marks, and checked by SHA-256 when it
 * loads. A flyer stores a font by its id in the approved registry (S47 fontId / numberFontId); a live deployment
 * shows only the fonts the operator registered, the demo shows this whole list. Polin and Bingo are not here.
 */
import type { StudioFont } from '../../../domain/studio'
import { BUNDLED_FONTS } from '../../../domain/studioFonts'
import { FLYER_FONT } from './util'

export { BUNDLED_FONTS }
export const fontNote = (family: string) => BUNDLED_FONTS.find((f) => f.family === family)?.note ?? ''

const cache = new Map<string, Promise<string>>()
/** Loads a registry font and returns the CSS family to draw with. Falls back to the default font on any problem. */
export function loadStudioFont(f: StudioFont | null | undefined): Promise<string> {
  if (!f) return Promise.resolve(FLYER_FONT)
  const key = `${f.family}:${f.sha256}`
  if (!cache.has(key)) {
    const p = (async () => {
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
