/**
 * The pictures behind the finished designs, drawn by us in code: nothing to download, nothing licensed, and each one is
 * composed for the size it is drawn in, so a status is not a cropped square. The page is always 1080 wide.
 */
type C = CanvasRenderingContext2D
type Draw = (c: C, H: number) => void
const W = 1080, TAU = Math.PI * 2
const ball = (c: C, color: string, x: number, y: number, r: number) => { c.fillStyle = color; c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill() }
const wash = (c: C, H: number, line: [number, number, number, number], stops: [number, string][]) => { const g = c.createLinearGradient(...line); for (const [k, v] of stops) g.addColorStop(k, v); c.fillStyle = g; c.fillRect(0, 0, W, H) }

/* Flat on purpose: clean colour and nothing glowing. The number does the work. */
/** Colour that moves from sea to violet, and two quiet circles in the corner. */
const day: Draw = (c, H) => {
  wash(c, H, [W * 0.1, 0, W * 0.9, H], [[0, '#22b3cf'], [0.38, '#2489d6'], [0.7, '#4767d8'], [1, '#6c3be2']])
  ball(c, 'rgba(120,240,225,.20)', 20, -20, 520); ball(c, 'rgba(150,250,235,.24)', 20, -20, 355)
}
/** A white card in a bright frame. */
const card: Draw = (c, H) => {
  wash(c, H, [0, 0, W, 0], [[0, '#1a28b4'], [0.5, '#0077ff'], [1, '#00cfff']])
  c.fillStyle = '#ffffff'; c.beginPath(); c.roundRect(46, H * 0.061, W - 92, H * 0.939 - 80, 54); c.fill()
}
const navy: Draw = (c, H) => wash(c, H, [0, 0, 0, H], [[0, '#2b6299'], [0.62, '#114272'], [1, '#0f3f6e']])
const sky: Draw = (c, H) => wash(c, H, [0, 0, 0, H], [[0, '#8fd0f3'], [0.6, '#dff3fd'], [1, '#ffffff']])

const DRAW = { day, card, navy, sky } satisfies Record<string, Draw>
export type ArtName = keyof typeof DRAW
export const isArt = (s: string): s is ArtName => s in DRAW

const kept = new Map<string, HTMLCanvasElement | null>()
/** The picture at a width, for a flyer `ratio` times as tall as it is wide. Null where nothing can be drawn. */
export function drawArt(name: ArtName, ratio: number, width: number): HTMLCanvasElement | null {
  const key = `${name}:${ratio.toFixed(3)}:${width}`
  if (kept.has(key)) return kept.get(key)!
  const cv = document.createElement('canvas'), c = cv.getContext('2d')
  if (!c) return null
  cv.width = width; cv.height = Math.round(width * ratio)
  c.scale(width / W, width / W)
  DRAW[name](c, W * ratio)
  if (kept.size > 60) kept.delete(kept.keys().next().value!)
  kept.set(key, cv)
  return cv
}
/** The same picture as an image a flyer can hold. */
export function artData(name: ArtName, ratio: number): string | null {
  try {
    const cv = drawArt(name, ratio, W), webp = cv?.toDataURL('image/webp', 0.9)
    return webp?.startsWith('data:image/webp') ? webp : cv?.toDataURL('image/jpeg', 0.88) ?? null
  } catch { return null }
}
