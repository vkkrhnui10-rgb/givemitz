/**
 * The pictures behind the finished designs, drawn by us in code: nothing to download, nothing licensed, and each one is
 * composed for the size it is drawn in, so a status is not a cropped square. The page is always 1080 wide.
 */
type C = CanvasRenderingContext2D
type Draw = (c: C, H: number) => void
const W = 1080, TAU = Math.PI * 2
const ball = (c: C, color: string, x: number, y: number, r: number) => { c.fillStyle = color; c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill() }
const wash = (c: C, H: number, line: [number, number, number, number], stops: [number, string][]) => { const g = c.createLinearGradient(...line); for (const [k, v] of stops) g.addColorStop(k, v); c.fillStyle = g; c.fillRect(0, 0, W, H) }

/** Colour that moves from sea to violet, and two quiet circles in the corner. Everything else is left to the numbers. */
const day: Draw = (c, H) => {
  wash(c, H, [W * 0.1, 0, W * 0.9, H], [[0, '#22b3cf'], [0.38, '#2489d6'], [0.7, '#4767d8'], [1, '#6c3be2']])
  ball(c, 'rgba(120,240,225,.20)', 20, -20, 520); ball(c, 'rgba(150,250,235,.24)', 20, -20, 355)
}
/** A white card in a bright frame. */
const card: Draw = (c, H) => {
  wash(c, H, [0, 0, W, 0], [[0, '#1a28b4'], [0.5, '#0077ff'], [1, '#00cfff']])
  c.fillStyle = '#ffffff'; c.beginPath(); c.roundRect(46, H * 0.061, W - 92, H * 0.939 - 80, 54); c.fill()
}
/** Clouds: smooth noise in several sizes, stretched sideways the way a sky is. The same sky every time. */
function clouds(c: C, H: number, light: [number, number, number], low: number, high: number, seed: number) {
  const w = 270, h = Math.round((w * H) / W), cv = document.createElement('canvas'), q = cv.getContext('2d')
  if (!q) return
  cv.width = w; cv.height = h
  const spot = (x: number, y: number) => { const n = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453; return n - Math.floor(n) }
  const ease = (t: number) => t * t * (3 - 2 * t)
  const noise = (x: number, y: number) => { const i = Math.floor(x), j = Math.floor(y), u = ease(x - i), v = ease(y - j); return (spot(i, j) * (1 - u) + spot(i + 1, j) * u) * (1 - v) + (spot(i, j + 1) * (1 - u) + spot(i + 1, j + 1) * u) * v }
  const px = q.createImageData(w, h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let n = 0, a = 0.5, f = 1
    for (let o = 0; o < 5; o++) { n += a * noise((x / 74) * f + o * 9.2, (y / 44) * f + o * 5.7); a *= 0.52; f *= 2.05 }
    const k = Math.max(0, Math.min(1, (n - low) / (high - low))), i = (y * w + x) * 4
    px.data[i] = light[0]; px.data[i + 1] = light[1]; px.data[i + 2] = light[2]; px.data[i + 3] = Math.round(ease(k) * 255)
  }
  q.putImageData(px, 0, 0)
  c.imageSmoothingEnabled = true; c.imageSmoothingQuality = 'high'
  c.drawImage(cv, 0, 0, W, H)
}
/** Evening clouds, for a flyer with no photograph of its own. */
const dusk: Draw = (c, H) => { wash(c, H, [0, 0, 0, H], [[0, '#4d86b8'], [0.5, '#2f6aa3'], [1, '#0f3f6e']]); clouds(c, H, [206, 224, 240], 0.38, 1.02, 3) }
/** A clear morning. */
const sky: Draw = (c, H) => { wash(c, H, [0, 0, 0, H], [[0, '#3aa7e2'], [0.55, '#a3dbf6'], [1, '#e2f5fd']]); clouds(c, H, [255, 255, 255], 0.32, 0.8, 8) }

const DRAW = { day, card, dusk, sky } satisfies Record<string, Draw>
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
