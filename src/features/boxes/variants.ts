/**
 * The box types on the owner's chest (ws-boxtypes). Every type is the owner's own chest image, recoloured: its lacquer
 * (the blue-violet panels and the ribbon), its glowing accents (the turquoise crystals and light lines) and, for two types,
 * its silver frame turned to gold. The GiveMitz logo plate is never recoloured. Each type also has its own light, room,
 * confetti, an extra particle at the burst and, for some, a signature sound. The server's `design` value names the type.
 *
 * All colours come from the owner's chest (palette.ts) or the GiveMitz tokens; the brand type takes the campaign's colours.
 */
import type { BoxDesign } from '../../api/boxes'
import { mix, type RGB } from './geo'
import { GIFT_TONE, PAL, ROOM, classicRoom } from './palette'
import { rendererFor } from './renderer'
import type { SigName } from './sfxPlan'
import type { GiftName } from './giftManifest'

/** [target hue in degrees, hue spread (1 = the chest's own range), saturation factor, value factor] */
export type HueMap = readonly [h: number, spread: number, sat: number, val: number]
export type Extra = 'coin' | 'ember' | 'heart' | 'ice' | 'confetti' | null
export type Signature = SigName | null

export interface HeroVariant {
  design: BoxDesign
  /** the name the owner sees when choosing the type */
  label: string
  /** null = the owner's chest exactly as drawn */
  lac: HueMap | null
  acc: HueMap | null
  /** the metal frame's colour (null = the chest's own silver) */
  metal: RGB | null
  /** the light of the box (lock crystal, seam, rays) */
  light: RGB
  /** its second glow (the lacquer's light) */
  glow2: RGB
  /** the room behind it (top, bottom) */
  room: [string, string]
  confetti: string[]
  extra: Extra
  sig: Signature
}

/** The chest's own hue centres (measured on the owner's image): lacquer ~255°, accents ~175°. */
export const LAC_CENTER = 255
export const ACC_CENTER = 175
const GOLD: RGB = [255, 204, 107]

const hex = (c: RGB) => '#' + c.map((x) => Math.round(Math.max(0, Math.min(255, x))).toString(16).padStart(2, '0')).join('')
export const hd = (a: number, b: number) => ((((a - b + 180) % 360) + 360) % 360) - 180

export function rgbToHsv([r, g, b]: RGB): [number, number, number] {
  r /= 255; g /= 255; b /= 255
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn
  let h = 0
  if (d > 1e-6) h = mx === r ? (g - b) / d : mx === g ? 2 + (b - r) / d : 4 + (r - g) / d
  return [(((h / 6) % 1) + 1) % 1 * 360, mx > 1e-6 ? d / mx : 0, mx]
}
export function hsvToRgb(h: number, s: number, v: number): RGB {
  h = ((((h % 360) + 360) % 360) / 60)
  const i = Math.floor(h) % 6, f = h - Math.floor(h), p = v * (1 - s), q = v * (1 - s * f), t = v * (1 - s * (1 - f))
  const [r, g, b] = [[v, t, p], [q, v, p], [p, v, t], [p, q, v], [t, p, v], [v, p, q]][i]
  return [r * 255, g * 255, b * 255]
}
/** One colour of the chest through a hue map (the same rule the pixels follow, tint.ts). */
export function mapColor(c: RGB, m: HueMap | null, center: number): RGB {
  if (!m) return c
  const [h, s, v] = rgbToHsv(c)
  return hsvToRgb(m[0] + hd(h, center) * m[1], Math.min(1, s * m[2]), Math.min(1, v * m[3]))
}

/** The fixed types. `brand` is built from the campaign's colours (heroVariant). */
const BASE: Record<Exclude<BoxDesign, 'brand'>, Pick<HeroVariant, 'label' | 'lac' | 'acc' | 'metal' | 'extra' | 'sig'>> = {
  gift: { label: 'סגולה (המקורית)', lac: null, acc: null, metal: null, extra: null, sig: null },
  treasure: { label: 'אוצר אדום־זהב', lac: [348, 0.55, 1, 0.92], acc: [168, 1, 1, 1], metal: GOLD, extra: 'coin', sig: 'sig-coins' },
  gold: { label: 'שחור־זהב', lac: [252, 0.4, 0.35, 0.62], acc: [44, 0.6, 1.1, 1.05], metal: GOLD, extra: 'coin', sig: 'sig-coins' },
  parcel: { label: 'טורקיז', lac: [176, 0.45, 0.95, 0.82], acc: [46, 0.6, 1.1, 1.05], metal: null, extra: 'confetti', sig: null },
  trophy: { label: 'קרח', lac: [204, 0.35, 0.6, 1.18], acc: [192, 0.6, 0.7, 1.1], metal: null, extra: 'ice', sig: 'sig-ice' },
  hanukkah: { label: 'חנוכה', lac: [222, 0.35, 1.05, 1], acc: [44, 0.6, 1.1, 1.05], metal: null, extra: 'ember', sig: 'sig-bells' },
  festive: { label: 'חגיגית', lac: [338, 0.4, 0.9, 1.06], acc: [168, 1, 1, 1], metal: null, extra: 'confetti', sig: 'sig-pop' },
}
export const BRAND_LABEL = 'בצבעי הקמפיין'

/** The labels in the owner's box editor, by type. */
export const HERO_LABEL: Record<BoxDesign, string> = { ...Object.fromEntries(Object.entries(BASE).map(([k, v]) => [k, v.label])), brand: BRAND_LABEL } as Record<BoxDesign, string>

/** The campaign's colours as hue maps: the lacquer takes the primary's hue, the accents the accent colour's hue. */
export function brandMaps(primary: RGB, accent: RGB): { lac: HueMap; acc: HueMap } {
  const [ph, ps, pv] = rgbToHsv(primary), [ah, as] = rgbToHsv(accent)
  // a grey or near-white campaign colour keeps the chest's own colour for that part
  const lac: HueMap = ps < 0.12 ? [LAC_CENTER, 1, 1, 1] : [ph, 0.35, Math.max(0.75, Math.min(1.05, ps + 0.2)), Math.max(0.8, Math.min(1.05, pv + 0.1))]
  const acc: HueMap = as < 0.12 ? [ACC_CENTER, 1, 1, 1] : Math.abs(hd(ah, ph)) < 25 ? [ah + 160, 0.6, 1, 1] : [ah, 0.6, 1.05, 1.05]
  return { lac, acc }
}

const cache = new Map<string, HeroVariant>()
export function heroVariant(design: BoxDesign, look?: { primary: RGB; accent: RGB }): HeroVariant {
  const key = design === 'brand' ? `brand:${(look?.primary ?? []).join(',')}:${(look?.accent ?? []).join(',')}` : design
  const hit = cache.get(key)
  if (hit) return hit
  const base = design === 'brand'
    ? { label: BRAND_LABEL, ...(look ? brandMaps(look.primary, look.accent) : { lac: null, acc: null }), metal: null, extra: 'heart' as const, sig: null }
    : BASE[design] ?? BASE.gift
  const light = mapColor(PAL.chestTurq, base.acc, ACC_CENTER)
  const glow2 = mapColor(PAL.chestViolet, base.lac, LAC_CENTER)
  // the room: the deepest brand slate warmed by the box's own glow (the owner's chest gives the original #353251)
  const room: [string, string] = [hex(mix(PAL.inkDeep, glow2, 0.16)), ROOM[1]]
  const confetti = [hex(PAL.sparkBright), hex(light), hex(PAL.white), hex(base.metal ?? PAL.sun), hex(glow2), hex(PAL.sparkSoft)]
  const v: HeroVariant = { design, ...base, light, glow2, room, confetti }
  cache.set(key, v)
  return v
}
/** A stable key for the recoloured layers of a variant (same maps = same pixels). */
export const variantKey = (v: HeroVariant) => (v.lac || v.acc || v.metal ? JSON.stringify([v.lac, v.acc, v.metal]) : 'orig')

/**
 * The room behind a box (top, bottom) for whichever renderer draws it, as CSS custom properties for the page around the
 * canvas (the opener overlay, the editor preview, the list thumbnail): boxes.css keeps no colour of its own.
 */
export function roomOf(design: BoxDesign, look: { primary: RGB; accent: RGB }): [string, string] {
  const r = rendererFor(design)
  return r === 'gift' ? giftVariant(design, look).room : r === 'hero' ? heroVariant(design, look).room : classicRoom(design, look.primary)
}
export const roomVars = (design: BoxDesign, look: { primary: RGB; accent: RGB }) => {
  const [a, b] = roomOf(design, look)
  return { '--box-room': a, '--box-night': b } as Record<string, string>
}
/** The type's signature sound at the burst (hero renderer only; the classic designs have none). */
export const sigOf = (design: BoxDesign, look?: { primary: RGB; accent: RGB }): Signature => {
  const r = rendererFor(design)
  return r === 'gift' ? giftVariant(design, look).sig : r === 'hero' ? heroVariant(design, look).sig : null
}

// ---------- the gift box (ws-giftbox): the owner's three gift images, and the types made from them ----------
/** A recolour of one part of a gift (box or ribbon): pixels whose hue is within `win`° of `from` move to the map. */
export interface PartMap { from: number; win: number; to: HueMap }
export interface GiftLook { design: BoxDesign; base: GiftName; label: string; box: PartMap | null; rib: PartMap | null; tone: RGB; ribTone: RGB }
// the hue centres of the owner's images (measured): yellow box ~44°, its red ribbon ~345°; copper box ~12°, its yellow ribbon ~40°;
// silver box (no hue), its purple ribbon ~280° with gold edges (kept)
const GIFT_BASE: Record<GiftName, { box: number; rib: number; tone: RGB; ribTone: RGB }> = {
  yellow: { box: 44, rib: 345, tone: GIFT_TONE.yellow.box, ribTone: GIFT_TONE.yellow.rib },
  silver: { box: 0, rib: 280, tone: GIFT_TONE.silver.box, ribTone: GIFT_TONE.silver.rib },
  copper: { box: 12, rib: 40, tone: GIFT_TONE.copper.box, ribTone: GIFT_TONE.copper.rib },
}
/**
 * The owner chose three gift types (12 Dec 2026): gold (his yellow gift), silver and copper, each exactly as his image.
 * The server's other design values still open as one of the three (old boxes keep working); only these three are offered.
 * Recolours (box and ribbon maps) stay possible here, for a later type.
 */
export const GIFT_DESIGNS: BoxDesign[] = ['gold', 'gift', 'treasure']
const GIFT_TYPES: Record<Exclude<BoxDesign, 'brand'>, { base: GiftName; label: string; box?: HueMap; rib?: HueMap }> = {
  gold: { base: 'yellow', label: 'זהב' },
  gift: { base: 'silver', label: 'כסף' },
  treasure: { base: 'copper', label: 'נחושת' },
  parcel: { base: 'copper', label: 'נחושת' },
  trophy: { base: 'silver', label: 'כסף' },
  hanukkah: { base: 'silver', label: 'כסף' },
  festive: { base: 'yellow', label: 'זהב' },
}
export const GIFT_LABEL: Record<BoxDesign, string> = { ...Object.fromEntries(Object.entries(GIFT_TYPES).map(([k, v]) => [k, v.label])), brand: 'זהב' } as Record<BoxDesign, string>

const giftCache = new Map<string, GiftLook>()
export function giftLook(design: BoxDesign, look?: { primary: RGB; accent: RGB }): GiftLook {
  const key = design === 'brand' ? `brand:${(look?.primary ?? []).join(',')}:${(look?.accent ?? []).join(',')}` : design
  const hit = giftCache.get(key)
  if (hit) return hit
  let t: { base: GiftName; label: string; box?: HueMap; rib?: HueMap }
  // an old box with the campaign-colours type opens as the gold gift (the owner's three types have no campaign recolour)
  if (design === 'brand') { void look; t = GIFT_TYPES.gold } else t = GIFT_TYPES[design] ?? GIFT_TYPES.gold
  const b = GIFT_BASE[t.base]
  const g: GiftLook = {
    design, base: t.base, label: t.label,
    box: t.box && t.base !== 'silver' ? { from: b.box, win: 40, to: t.box } : null,
    rib: t.rib ? { from: b.rib, win: 45, to: t.rib } : null,
    tone: t.box && t.base !== 'silver' ? mapColor(b.tone, t.box, b.box) : b.tone,
    ribTone: t.rib ? mapColor(b.ribTone, t.rib, b.rib) : b.ribTone,
  }
  giftCache.set(key, g)
  return g
}
export const giftKey = (g: GiftLook) => (g.box || g.rib ? `${g.base}:${JSON.stringify([g.box, g.rib])}` : `${g.base}:orig`)

/**
 * A gift type's own touch (colours, room, confetti, burst particle, signature sound), in the same shape as a chest type, so
 * the motion (gift.ts) only reads it: gold rains coins, silver sparkles with ice glints and a crystal chime, copper sends
 * hearts with bells (the opening's own pop plays for all three). The light is the turquoise of his hearts; the second glow and the metal come from the box's own colour.
 */
const GIFT_FX: Record<GiftName, Pick<HeroVariant, 'extra' | 'sig'>> = {
  yellow: { extra: 'coin', sig: 'sig-coins' },
  silver: { extra: 'ice', sig: 'sig-ice' },
  copper: { extra: 'heart', sig: 'sig-bells' },
}
const giftVar = new Map<string, HeroVariant>()
export function giftVariant(design: BoxDesign, look?: { primary: RGB; accent: RGB }): HeroVariant {
  const g = giftLook(design, look), key = giftKey(g) + design
  const hit = giftVar.get(key)
  if (hit) return hit
  const metal = GIFT_TONE[g.base].metal
  const light = PAL.giftHeart, glow2 = mix(g.tone, PAL.white, 0.25)
  const room: [string, string] = [hex(mix(PAL.inkDeep, glow2, 0.14)), ROOM[1]]
  const confetti = [hex(PAL.sparkBright), hex(light), hex(PAL.white), hex(g.ribTone), hex(glow2), hex(metal)]
  const v: HeroVariant = { design, label: g.label, lac: null, acc: null, metal, light, glow2, room, confetti, ...GIFT_FX[g.base] }
  giftVar.set(key, v)
  return v
}
