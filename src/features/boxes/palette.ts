/**
 * The one palette the box canvases draw with (ws-boxsound). Every brand value mirrors a token in src/styles/tokens.css
 * (tests/boxes-hero.test.tsx checks they still match), so the canvas, the page and the rest of GiveMitz stay one colour world.
 * The chest's own violet and turquoise come from the owner's chest image (they are in his artwork, not new brand colours).
 */
import type { RGB } from './geo'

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
}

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
