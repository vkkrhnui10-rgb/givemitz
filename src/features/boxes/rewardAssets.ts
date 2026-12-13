/**
 * Loads the owner's reward illustrations in the browser (gift v2): one small WebP per reward kind, fetched once, the first
 * time a gift box is about to be shown. On failure the reward screen keeps the drawn medal.
 */
import { REWARD_ART, setRewardArt, setRewardArtLoader } from './gift'

const FILES = import.meta.glob('../../assets/boxes/rewards/*.webp', { query: '?url', import: 'default', eager: true }) as Record<string, string>
function img(src: string | undefined): Promise<HTMLImageElement> {
  return new Promise((res, rej) => {
    if (!src) { rej(new Error('missing')); return }
    const i = new Image(); i.decoding = 'async'
    i.onload = () => (i.decode ? i.decode().catch(() => undefined) : Promise.resolve()).then(() => res(i))
    i.onerror = () => rej(new Error('image ' + src))
    i.src = src
  })
}
let pending: Promise<void> | null = null
export function preloadRewardArt(): Promise<void> {
  if (typeof Image === 'undefined') return Promise.resolve()
  if (!pending) pending = Promise.all(REWARD_ART.map((k) => img(FILES[`../../assets/boxes/rewards/${k}.webp`]).then((i) => setRewardArt(k, i), () => undefined))).then(() => undefined)
  return pending
}
setRewardArtLoader(preloadRewardArt)
