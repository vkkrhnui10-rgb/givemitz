/**
 * Loads the hero box layers in the browser (ws-herobox): WebP, with a PNG fallback per layer. 640 px is the default set
 * (preloaded when a boxes panel mounts); the 1024 px set is fetched only when a box is drawn bigger than ~700 device px.
 */
import { setHeroLayers, setHeroLoader, type HeroLayers, type HeroSize } from './hero'
import body640 from '../../assets/boxes/hero/body-640.webp'
import lid640 from '../../assets/boxes/hero/lid-640.webp'
import gem640 from '../../assets/boxes/hero/gem-640.webp'
import bow640 from '../../assets/boxes/hero/bow-640.webp'
import body1024 from '../../assets/boxes/hero/body-1024.webp'
import lid1024 from '../../assets/boxes/hero/lid-1024.webp'
import gem1024 from '../../assets/boxes/hero/gem-1024.webp'
import bow1024 from '../../assets/boxes/hero/bow-1024.webp'
import body640p from '../../assets/boxes/hero/body-640.png'
import lid640p from '../../assets/boxes/hero/lid-640.png'
import gem640p from '../../assets/boxes/hero/gem-640.png'
import bow640p from '../../assets/boxes/hero/bow-640.png'
import body1024p from '../../assets/boxes/hero/body-1024.png'
import lid1024p from '../../assets/boxes/hero/lid-1024.png'
import gem1024p from '../../assets/boxes/hero/gem-1024.png'
import bow1024p from '../../assets/boxes/hero/bow-1024.png'

type Urls = Record<keyof HeroLayers, [webp: string, png: string]>
const URLS: Record<HeroSize, Urls> = {
  640: { body: [body640, body640p], lid: [lid640, lid640p], gem: [gem640, gem640p], bow: [bow640, bow640p] },
  1024: { body: [body1024, body1024p], lid: [lid1024, lid1024p], gem: [gem1024, gem1024p], bow: [bow1024, bow1024p] },
}
function img(src: string): Promise<HTMLImageElement> {
  return new Promise((res, rej) => {
    const i = new Image(); i.decoding = 'async'
    i.onload = () => (i.decode ? i.decode().catch(() => undefined) : Promise.resolve()).then(() => res(i))
    i.onerror = () => rej(new Error('image ' + src))
    i.src = src
  })
}
const pending = new Map<HeroSize, Promise<void>>()
/** Fetches and decodes one set of layers (once). Never rejects: on failure the stage keeps its glow placeholder. */
export function preloadHero(size: HeroSize = 640): Promise<void> {
  if (typeof Image === 'undefined') return Promise.resolve()
  let p = pending.get(size)
  if (!p) {
    const u = URLS[size]
    const one = (k: keyof HeroLayers) => img(u[k][0]).catch(() => img(u[k][1]))
    p = Promise.all([one('body'), one('lid'), one('gem'), one('bow')]).then(([body, lid, gem, bow]) => setHeroLayers(size, { body, lid, gem, bow }), () => { pending.delete(size) })
    pending.set(size, p)
  }
  return p
}
setHeroLoader(preloadHero)
