/**
 * The one palette the box canvases draw with (ws-boxsound). Every brand value mirrors a token in src/styles/tokens.css
 * (tests/boxes-hero.test.tsx checks they still match), so the canvas, the page and the rest of GiveMitz stay one colour world.
 * The chest's own violet and turquoise come from the owner's chest image (they are in his artwork, not new brand colours).
 */
import { mix, type RGB } from './geo'
import type { BoxDesign } from '../../api/boxes'

/** tokens.css values, as RGB for canvas drawing (token name -> value) */
export const TOKENS = {
  '--spark': [22, 184, 157],
  '--spark-ink': [8, 114, 96],
  '--spark-soft': [226, 246, 241],
  '--spark-bright': [79, 216, 191],
  '--ink': [52, 62, 78],
  '--ink-deep': [31, 37, 48],
  '--muted': [95, 104, 120],
  '--line': [225, 229, 235],
  '--white': [255, 255, 255],
  '--sun': [255, 201, 51],
  '--coral': [255, 90, 110],
} as const satisfies Record<string, RGB>

export const PAL = {
  spark: TOKENS['--spark'] as RGB,
  sparkInk: TOKENS['--spark-ink'] as RGB,
  sparkSoft: TOKENS['--spark-soft'] as RGB,
  sparkBright: TOKENS['--spark-bright'] as RGB,
  ink: TOKENS['--ink'] as RGB,
  inkDeep: TOKENS['--ink-deep'] as RGB,
  muted: TOKENS['--muted'] as RGB,
  line: TOKENS['--line'] as RGB,
  white: TOKENS['--white'] as RGB,
  sun: TOKENS['--sun'] as RGB,
  coral: TOKENS['--coral'] as RGB,
  /** from the owner's chest image (its lock crystal and its lacquer) */
  chestTurq: [78, 232, 212] as RGB,
  chestViolet: [168, 120, 255] as RGB,
  /** the chest's silver frame (the lid's inner lip, the frame ring of a type swatch) */
  chestSilver: [214, 214, 232] as RGB,
  /** candle flame, for the Hanukkah type's embers (ws-boxtypes) */
  flame: [255, 150, 60] as RGB,
  /** the turquoise of the heart on the owner's three gift boxes (ws-giftbox) */
  giftHeart: [64, 226, 214] as RGB,
  /** the warm gold light of the gift box's opening (the gold edges of his ribbons) */
  giftGold: [255, 204, 107] as RGB,
  /** the light circle that covers the screen (the owner's flow): a warm cream at the heart, a deeper amber towards its turquoise rim */
  irisCream: [255, 236, 190] as RGB,
  irisAmber: [235, 150, 60] as RGB,
}

/**
 * The owner's three gift boxes (ws-giftbox), measured on his images: the box's colour and the ribbon's (the swatch in the
 * editor, the inside of the open box, the type's light). The silver box's metal is a pale lavender-silver.
 */
export const GIFT_TONE = {
  yellow: { box: [238, 163, 6] as RGB, rib: [222, 28, 72] as RGB, metal: [255, 204, 107] as RGB },
  silver: { box: [176, 178, 214] as RGB, rib: [150, 60, 220] as RGB, metal: [226, 228, 246] as RGB },
  copper: { box: [170, 66, 44] as RGB, rib: [246, 184, 30] as RGB, metal: [236, 140, 84] as RGB },
} as const

/** The room behind the chest: the deepest brand slate, warmed by the chest's violet (subtle, no new hue). */
export const ROOM: [string, string] = ['#353251', '#14161f']
/** The card radius of GiveMitz (--r, in CSS px) and its text face (--font-sans). */
export const CARD_RADIUS = 16
/** The fallback when there is no document (tests, the render script); the same stack as --font-sans. */
export const FONT = "Polin, 'Heebo Variable', Heebo, system-ui, sans-serif"
let fontMemo: string | null = null
/** The canvas text face: read from the design token --font-sans (Polin first), so the canvas follows the app's font. */
export function canvasFont(): string {
  if (fontMemo) return fontMemo
  const v = typeof document !== 'undefined' && typeof getComputedStyle === 'function' ? getComputedStyle(document.documentElement).getPropertyValue('--font-sans').trim() : ''
  fontMemo = v || FONT
  return fontMemo
}
/** Load the token's face (regular and bold) before the canvas draws text, so the reward card is never drawn in a fallback face. */
export function loadCanvasFont(): Promise<void> {
  const f = typeof document !== 'undefined' ? (document as Document & { fonts?: FontFaceSet }).fonts : undefined
  if (!f?.load) return Promise.resolve()
  const fam = canvasFont()
  return Promise.all([f.load(`500 20px ${fam}`, 'אב'), f.load(`700 20px ${fam}`, 'אב')]).then(() => undefined, () => undefined)
}
export const CONFETTI = ['#4fd8bf', '#16b89d', '#ffffff', '#ffc933', '#a878ff', '#e2f6f1']

/**
 * The room behind each classic code-drawn design (ws-boxes2; used when renderer.ts switches to 'classic'): the colours the
 * classic stage's light is tuned for. One table for the canvas (designs.ts) and the page around it (BoxOpener sets them as
 * --bx-room / --bx-night), so boxes.css holds no colour of its own.
 */
export const CLASSIC_ROOM: Record<Exclude<BoxDesign, 'brand'>, [string, string]> = {
  gift: ['#3d1f55', '#120a1e'],
  treasure: ['#3a240f', '#0c0704'],
  gold: ['#3a300b', '#0b0902'],
  parcel: ['#34281a', '#0d0905'],
  trophy: ['#15284a', '#050912'],
  hanukkah: ['#1b2152', '#070818'],
  festive: ['#4a1840', '#0e0510'],
}
/** The classic brand design's room: the campaign's primary sunk into the night. */
export const brandRoom = (primary: RGB): [string, string] => [`rgb(${mix(primary, [12, 10, 24], 0.62).map(Math.round).join(',')})`, '#06060a']
export const classicRoom = (design: BoxDesign, primary: RGB): [string, string] => (design === 'brand' ? brandRoom(primary) : CLASSIC_ROOM[design] ?? CLASSIC_ROOM.gift)
