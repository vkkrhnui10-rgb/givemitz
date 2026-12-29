/**
 * The pictures behind the finished designs, drawn by us in code: nothing to download, nothing licensed, and each one is
 * composed for the size it is drawn in, so a status is not a cropped square. The page is always 1080 wide.
 */
type C = CanvasRenderingContext2D
type Draw = (c: C, H: number) => void
const W = 1080, TAU = Math.PI * 2
const ball = (c: C, color: string, x: number, y: number, r: number) => { c.fillStyle = color; c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill() }
const wash = (c: C, H: number, line: [number, number, number, number], stops: [number, string][]) => { const g = c.createLinearGradient(...line); for (const [k, v] of stops) g.addColorStop(k, v); c.fillStyle = g; c.fillRect(0, 0, W, H) }

const dice = (seed: number) => () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646 }
/** Light that fades to nothing. */
const glow = (c: C, x: number, y: number, r: number, rgb: string, a: number, flat = 1) => { c.save(); c.translate(x, y); c.scale(1, flat); const g = c.createRadialGradient(0, 0, 0, 0, 0, r); g.addColorStop(0, `rgba(${rgb},${a})`); g.addColorStop(0.45, `rgba(${rgb},${a * 0.38})`); g.addColorStop(1, `rgba(${rgb},0)`); c.fillStyle = g; c.fillRect(-r, -r, r * 2, r * 2); c.restore() }
/** Beams from one point, soft at both edges. */
const beams = (c: C, x: number, y: number, n: number, rgb: string, a: number, seed: number, long: number) => {
  const r = dice(seed)
  for (let i = 0; i < n; i++) {
    const turn = (i / n) * TAU + r() * 0.3, wide = 0.03 + r() * 0.075, k = a * (0.35 + r() * 0.65)
    for (let q = 5; q > 0; q--) { const g = c.createRadialGradient(x, y, 0, x, y, long); g.addColorStop(0, `rgba(${rgb},${k / 5})`); g.addColorStop(1, `rgba(${rgb},0)`); c.fillStyle = g; c.beginPath(); c.moveTo(x, y); c.arc(x, y, long, turn - (wide * q) / 5, turn + (wide * q) / 5); c.fill() }
  }
}
/** Lights out of focus, thick at the foot of the page and thinning upwards, and fine dust everywhere. */
const lights = (c: C, H: number, tones: string[], a: number, seed: number) => {
  const r = dice(seed)
  for (let i = 0; i < 46; i++) {
    const side = r() < 0.5 ? r() ** 1.6 * 0.24 : 1 - r() ** 1.6 * 0.24, y = 1.02 - r() ** 1.6 * 0.55, R = 14 + r() ** 2 * 74, x = side * W, tone = tones[Math.floor(r() * tones.length)], k = a * (0.25 + r() * 0.75)
    const g = c.createRadialGradient(x, y * H, 0, x, y * H, R); g.addColorStop(0, `rgba(${tone},${k * 0.62})`); g.addColorStop(0.6, `rgba(${tone},${k * 0.66})`); g.addColorStop(0.8, `rgba(${tone},${k * 0.6})`); g.addColorStop(1, `rgba(${tone},0)`); c.fillStyle = g; c.beginPath(); c.arc(x, y * H, R, 0, TAU); c.fill()
  }
  for (let i = 0; i < 230; i++) ball(c, `rgba(${tones[0]},${(0.2 + r() * 0.7) * a * 1.5})`, r() * W, r() * H, 0.7 + r() ** 3 * 3.6)
}
/** A stage at night, lit from behind the number. */
const stage: Draw = (c, H) => {
  wash(c, H, [0, 0, 0, H], [[0, '#0a2350'], [0.45, '#0c2f68'], [1, '#040f29']])
  beams(c, W / 2, H * 0.44, 22, '120,180,255', 0.34, 9, Math.hypot(W, H) * 0.72)
  glow(c, W / 2, H * 0.44, 760, '70,140,255', 0.62, H / W > 1.2 ? 1.2 : 0.85); glow(c, W / 2, H * 1.03, 760, '255,176,64', 0.42, 0.42)
  lights(c, H, ['255,206,120', '255,176,74', '150,196,255'], 0.42, 31)
  const g = c.createRadialGradient(W / 2, H * 0.46, W * 0.42, W / 2, H * 0.46, Math.hypot(W, H) * 0.62); g.addColorStop(0, 'rgba(2,8,26,0)'); g.addColorStop(1, 'rgba(2,8,26,.72)'); c.fillStyle = g; c.fillRect(0, 0, W, H)
}
/** The same light by day. */
const dawn: Draw = (c, H) => {
  wash(c, H, [0, 0, 0, H], [[0, '#8fd0f5'], [0.5, '#d9f0fd'], [1, '#ffffff']])
  beams(c, W / 2, H * 0.47, 24, '255,255,255', 0.95, 4, Math.hypot(W, H) * 0.8)
  glow(c, W / 2, H * 0.47, 720, '255,255,255', 0.95); glow(c, 0, 0, 640, '44,146,226', 0.5); glow(c, W, 0, 560, '70,170,240', 0.42); glow(c, W / 2, H * 1.02, 700, '255,200,96', 0.4, 0.4)
  lights(c, H, ['236,176,62', '255,255,255', '255,214,130'], 0.3, 12)
}
/** Colour that moves from sea to violet, with light inside it. */
const day: Draw = (c, H) => {
  wash(c, H, [W * 0.1, 0, W * 0.9, H], [[0, '#19b6cf'], [0.4, '#1f7fe0'], [0.72, '#4a55dc'], [1, '#7a2fe0']])
  glow(c, 40, 0, 760, '120,255,232', 0.55); glow(c, W, H, 760, '214,74,255', 0.5); glow(c, W * 0.5, H * 0.36, 700, '140,205,255', 0.42)
  c.lineWidth = 2; for (let i = 0; i < 9; i++) { c.strokeStyle = `rgba(255,255,255,${0.2 - i * 0.018})`; c.beginPath(); c.arc(0, 0, 330 + i * 92, 0, TAU); c.stroke() }
  lights(c, H, ['255,255,255', '160,235,255', '236,170,255'], 0.16, 77)
}

const DRAW = { day, stage, dawn } satisfies Record<string, Draw>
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
