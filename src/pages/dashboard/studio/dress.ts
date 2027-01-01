/** A design's pictures, read from our own site into the flyer, and the design each new flyer starts in. */
import type { FlyerType, ProDoc, StudioFont } from '../../../domain/studio'
import { artUrl } from './ArtShelf'
import type { Has } from './compose'
import { DESIGNS, applyDesign, picturesOf, type Design } from './designs'
import { importImage } from 'gm/studio/editor-render.mjs'

/** Picture id to an address the document can hold; null where a file did not arrive. */
export async function designData(x: Design): Promise<Map<string, string | null>> {
  return new Map(await Promise.all(picturesOf(x).map(async (id) => {
    try {
      const r = await fetch(artUrl(id))
      return [id, r.ok ? await importImage(new File([await r.blob()], `${id}.webp`, { type: 'image/webp' }), /^(bg|ph)-/.test(id) ? 1280 : 420) : null] as const
    } catch { return [id, null] as const }
  })))
}

/** What each kind of flyer wears until the person chooses. */
const FIRST: Record<FlyerType, string> = { teaser: 'n-window', launch: 'n-lock', encourage: 'n-chat', 'daily-summary': 'n-gold', achievement: 'n-homes', countdown: 'n-flip', goal: 'n-thermo', thanks: 'n-homes' }
/** A new flyer in its first design. If the design's pictures did not arrive, the flyer as it was. */
export async function dressed(d: ProDoc, has: Has, fonts: StudioFont[]): Promise<{ doc: ProDoc; label: string | null }> {
  const x = DESIGNS.find((q) => q.id === FIRST[d.base.type])
  if (!x || (x.needs && !has.value)) return { doc: d, label: null }
  const got = await designData(x)
  if ([...got.values()].some((v) => !v)) return { doc: d, label: null }
  return { doc: applyDesign(d, x, has, fonts, (id) => got.get(id) ?? null), label: x.label }
}
