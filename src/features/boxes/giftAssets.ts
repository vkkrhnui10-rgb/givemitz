/**
 * Loads the gift-box layers in the browser (ws-giftbox): WebP, with a PNG fallback per layer; 640 px is the default set,
 * 1024 px for large, sharp screens. Only the design a box uses is fetched, and only when it is about to be shown.
 */
import { setGiftLayers, setGiftLoader, type GiftLayers, type GiftSize } from './gift'
import type { GiftName } from './giftManifest'
import './rewardAssets' // the reward illustrations load with the gift (gift v2)

const FILES = import.meta.glob('../../assets/boxes/gift/*/*.{webp,png}', { query: '?url', import: 'default', eager: true }) as Record<string, string>
const url = (n: GiftName, k: keyof GiftLayers, z: GiftSize, ext: 'webp' | 'png') => FILES[`../../assets/boxes/gift/${n}/${k}-${z}.${ext}`]
function img(src: string | undefined): Promise<HTMLImageElement> {
  return new Promise((res, rej) => {
    if (!src) { rej(new Error('missing')); return }
    const i = new Image(); i.decoding = 'async'
    i.onload = () => (i.decode ? i.decode().catch(() => undefined) : Promise.resolve()).then(() => res(i))
    i.onerror = () => rej(new Error('image ' + src))
    i.src = src
  })
}
const pending = new Map<string, Promise<void>>()
/** Fetches and decodes one design's layers at one size (once). Never rejects: on failure the stage keeps its glow placeholder. */
export function preloadGift(name: GiftName, size: GiftSize = 640): Promise<void> {
  if (typeof Image === 'undefined') return Promise.resolve()
  const id = `${name}@${size}`
  let p = pending.get(id)
  if (!p) {
    const one = (k: keyof GiftLayers) => img(url(name, k, size, 'webp')).catch(() => img(url(name, k, size, 'png')))
    p = Promise.all([one('body'), one('lid'), one('band'), one('bow'), one('heart')])
      .then(([body, lid, band, bow, heart]) => setGiftLayers(name, size, { body, lid, band, bow, heart }), () => { pending.delete(id) })
    pending.set(id, p)
  }
  return p
}
setGiftLoader(preloadGift)
