/**
 * Templates made in the editor: a flyer becomes a template, and a template becomes a flyer of another campaign.
 * What belongs to one campaign never enters a template: its name, logo, numbers and joining code.
 */
import { decodeImage } from 'gm/studio/editor-render.mjs'
import { validatePro } from 'gm/studio/pro-model.mjs'
import type { ProDoc, ProLayer, StudioFont, TemplateMeta } from '../../../domain/studio'
import { TEMPLATE_MAX } from '../../../domain/studio'
import { api } from '../../../api'
import { image, shape, type Has } from './compose'
import { reformat, sum, withoutDesign } from './designs'

const PRE = 'u-rd-'
const QR_WORDS = new Set(['סורקים ומצטרפים', 'סורקים ומצטרפים לקבוצה'])
export const isQr = (assetId: string) => assetId.startsWith('qr-')
export const hasLogoPlace = (d: ProDoc) => d.scene.some((l) => l.kind === 'image' && l.source === 'logo')

/** The flyer as a template. Colours, places, fonts, pictures and free words stay. */
export function toTemplate(d: ProDoc, codes: ReadonlySet<string> = new Set()): ProDoc {
  const qr = new Set(d.assets.filter((a) => isQr(a.id) || codes.has(a.data)).map((a) => a.id))
  const used = new Set<string>()
  const scene: ProLayer[] = []
  for (const l of d.scene) {
    if (l.id.startsWith(`${PRE}bg-`) || (l.kind === 'image' && qr.has(l.source)) || (l.kind === 'text' && qr.size && !l.binding && QR_WORDS.has(l.text.trim()))) continue
    let id = l.id.startsWith(PRE) ? `u-${l.id.slice(PRE.length).replace(/^t-/, '')}` : l.id
    while (used.has(id)) id = `${id.slice(0, 40)}-x`
    used.add(id)
    scene.push({ ...l, id } as ProLayer)
  }
  const assets = d.assets.filter((a) => scene.some((l) => l.kind === 'image' && l.source === a.id))
  return validatePro({ schema: 2, base: { ...d.base, logo: null, content: { ...d.base.content, title: '' } }, scene, assets }) as ProDoc
}

/** The template on this flyer: the campaign's own name, words, logo, numbers and size; the person's own layers stay. */
export function fromTemplate(from: ProDoc, t: ProDoc, has: Has, fonts: StudioFont[], words: 'flyer' | 'template' = 'flyer'): ProDoc {
  const d = withoutDesign(from), extras = d.scene.filter((l) => l.id.startsWith('u-') && l.id !== 'u-bggrad')
  const assets = d.assets.filter((a) => extras.some((l) => l.kind === 'image' && l.source === a.id)), taken = new Set(assets.map((a) => a.id))
  const rename = new Map<string, string>()
  for (const a of t.assets) { let i = rename.size; while (taken.has(`t${i}`)) i++; rename.set(a.id, `t${i}`); taken.add(`t${i}`) }
  const own = { ...d.base.content }, theirs = t.base.content
  for (const k of ['headline', 'footer', 'badge'] as const) if (theirs[k] && (words === 'template' || !own[k])) own[k] = theirs[k]
  const known = (id: string | null) => (id && fonts.some((f) => f.id === id) ? id : null)
  const base = { ...t.base, type: d.base.type, content: own, logo: d.base.logo, fontId: known(t.base.fontId), numberFontId: known(t.base.numberFontId) }
  let scene = t.scene.map((l): ProLayer => {
    const n = l.id.startsWith('u-') ? { ...l, id: `${PRE}t-${l.id.slice(2, 44)}` } : { ...l }
    if (n.kind === 'text' && n.font.length > 10 && !known(n.font)) n.font = 'brand'
    return n.kind === 'image' && rename.has(n.source) ? { ...n, source: rename.get(n.source)! } : n
  })
  // No number for this kind of flyer: the headline takes the number's place too, so the page has no hole in it.
  const at = (id: string) => scene.find((l) => l.kind === 'text' && l.binding === id && l.visible)
  const head = at('headline'), num = at('value')
  if (!has.value && head && num) {
    const parts = [head, num, at('unit')].filter((l): l is ProLayer => !!l)
    const top = Math.min(...parts.map((l) => l.y - l.h / 2)), end = Math.max(...parts.map((l) => l.y + l.h / 2))
    scene = scene.map((l) => (l === head && l.kind === 'text' ? { ...l, y: (top + end) / 2, h: end - top, w: Math.max(l.w, num.w), size: Math.min(600, Math.round(l.size * 1.7)) } : l))
  }
  if (d.base.logo && !hasLogoPlace(t)) scene.push(image('logo', { x: 0.12, y: 0.075, w: 0.15, h: 0.09, source: 'logo', fit: 'contain' }))
  const at0 = scene.findIndex((l) => l.id !== 'photo' && l.id !== 'o-veil')
  // The mark every design leaves, so the next one takes this one's background away with it.
  scene.splice(at0 < 0 ? scene.length : at0, 0, shape(`${PRE}bg-${t.base.background ? sum(t.base.background) : 'none'}`, { x: 0.5, y: 0.5, w: 1, h: 1, fill: '@bg', opacity: 0, locked: true }))
  const n = reformat({ schema: 2, base, scene, assets: [] } as ProDoc, d.base.format)
  return { ...n, scene: [...n.scene, ...extras], assets: [...t.assets.map((a) => ({ ...a, id: rename.get(a.id)! })), ...assets] }
}
/** A page with only the template's own texts on one colour: where designing from nothing starts. */
export const blankPage = (d: ProDoc): ProDoc => {
  const n = withoutDesign(d)
  return { ...n, base: { ...n.base, background: null }, scene: n.scene.filter((l) => (l.kind === 'text' && !!l.binding) || l.id === 'logo'), assets: [] }
}

/** Pictures light enough for a template: every campaign reads it. Null when it cannot be made to fit. */
export async function lighten(d: ProDoc): Promise<ProDoc | null> {
  const size = (x: ProDoc) => new TextEncoder().encode(JSON.stringify(x)).length
  let n = d
  for (const [side, q] of [[1600, 0.84], [1280, 0.76], [1080, 0.66], [820, 0.55]] as const) {
    const small = async (s: string | null, max: number) => {
      if (!s || s.length < 60_000) return s
      try {
        const im = await decodeImage(s)
        if (!im) return s
        const k = Math.min(1, max / Math.max(im.width, im.height)), c = document.createElement('canvas')
        c.width = Math.max(1, Math.round(im.width * k)); c.height = Math.max(1, Math.round(im.height * k))
        c.getContext('2d')!.drawImage(im, 0, 0, c.width, c.height)
        const out = c.toDataURL('image/webp', q)
        return out.startsWith('data:image/') && out.length < s.length ? out : s
      } catch { return s }
    }
    n = { ...d, base: { ...d.base, background: await small(d.base.background, side) }, assets: await Promise.all(d.assets.map(async (a) => ({ ...a, data: (await small(a.data, side * 0.6))! }))) }
    if (size(n) <= TEMPLATE_MAX) return n
  }
  return null
}

/* A template is read once per version and kept on the device: the list itself carries only names. */
const read = new Map<string, Promise<ProDoc>>()
const STORE = 'gm-flyer-templates'
const address = (m: Pick<TemplateMeta, 'id' | 'version'>) => `${location.origin}/__template/${m.id}/${m.version}`
export function templateDoc(cid: string, m: Pick<TemplateMeta, 'id' | 'version'>, demo = false): Promise<ProDoc> {
  const key = `${m.id}:${m.version}`
  const had = read.get(key)
  if (had) return had
  const p = (async () => {
    const box = demo || typeof caches === 'undefined' ? null : await caches.open(STORE).catch(() => null)
    const kept = await box?.match(address(m)).catch(() => undefined)
    if (kept) { try { return validatePro(await kept.json()) as ProDoc } catch { /* read it again */ } }
    const d = await api.studio.template(cid, m.id, m.version)
    void box?.put(address(m), new Response(JSON.stringify(d), { headers: { 'content-type': 'application/json' } })).catch(() => {})
    return d
  })()
  read.set(key, p)
  p.catch(() => read.delete(key))
  return p
}
