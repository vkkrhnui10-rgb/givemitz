/**
 * Ready-made flyer backgrounds. Every one is drawn here in code (no files, no photos, no licences) at the size asked
 * for: a small one for the picker, 1400 px when it goes into a flyer. The flyer puts its colour layer over the picture,
 * so these are calm on purpose and leave room for the numbers.
 */
export interface Backdrop { id: string; label: string; draw: (c: CanvasRenderingContext2D, s: number) => void }

/** Same picture every time: a small seeded random. */
function rng(seed: number) { let a = seed; return () => { a = (a * 1664525 + 1013904223) % 4294967296; return a / 4294967296 } }
function lin(c: CanvasRenderingContext2D, s: number, stops: [number, string][], x1 = 0, y1 = 0, x2 = 0, y2 = 1) {
  const g = c.createLinearGradient(x1 * s, y1 * s, x2 * s, y2 * s)
  stops.forEach(([o, col]) => g.addColorStop(o, col))
  c.fillStyle = g; c.fillRect(0, 0, s, s)
}
function glow(c: CanvasRenderingContext2D, s: number, x: number, y: number, r: number, col: string, a: number) {
  const g = c.createRadialGradient(x * s, y * s, 0, x * s, y * s, r * s)
  g.addColorStop(0, col.replace('A', String(a))); g.addColorStop(1, col.replace('A', '0'))
  c.fillStyle = g; c.fillRect(0, 0, s, s)
}

export const BACKDROPS: Backdrop[] = [
  { id: 'sky', label: 'שמיים', draw: (c, s) => {
    lin(c, s, [[0, '#7fc3ee'], [0.6, '#cfe9f8'], [1, '#f4faff']])
    const r = rng(7)
    for (let i = 0; i < 9; i++) glow(c, s, r(), 0.1 + r() * 0.55, 0.12 + r() * 0.16, 'rgba(255,255,255,A)', 0.55)
  } },
  { id: 'dawn', label: 'זריחה', draw: (c, s) => {
    lin(c, s, [[0, '#26335f'], [0.55, '#c0627b'], [1, '#ffc58a']])
    glow(c, s, 0.5, 0.95, 0.7, 'rgba(255,224,150,A)', 0.8)
  } },
  { id: 'navy', label: 'כחול עמוק', draw: (c, s) => {
    lin(c, s, [[0, '#0f2f5c'], [1, '#07182f']])
    glow(c, s, 0.2, 0.1, 0.7, 'rgba(70,140,230,A)', 0.4)
  } },
  { id: 'gold', label: 'קרני זהב', draw: (c, s) => {
    lin(c, s, [[0, '#14213d'], [1, '#0b1226']])
    c.save(); c.translate(s / 2, s * 0.9)
    for (let i = 0; i < 18; i++) {
      c.rotate((Math.PI * 2) / 36)
      c.fillStyle = 'rgba(240,200,110,0.09)'
      c.beginPath(); c.moveTo(0, 0); c.lineTo(-s * 0.08, -s * 1.6); c.lineTo(s * 0.08, -s * 1.6); c.closePath(); c.fill()
    }
    c.restore(); glow(c, s, 0.5, 0.9, 0.6, 'rgba(255,214,130,A)', 0.55)
  } },
  { id: 'waves', label: 'גלים', draw: (c, s) => {
    lin(c, s, [[0, '#0e8f9c'], [1, '#064e63']])
    for (let k = 0; k < 6; k++) {
      c.beginPath(); c.moveTo(0, s)
      for (let x = 0; x <= s; x += 10) c.lineTo(x, s * (0.35 + k * 0.11) + Math.sin(x / s * 6 + k) * s * 0.03)
      c.lineTo(s, s); c.closePath(); c.fillStyle = `rgba(255,255,255,${0.05 + k * 0.012})`; c.fill()
    }
  } },
  { id: 'confetti', label: 'חגיגה', draw: (c, s) => {
    lin(c, s, [[0, '#ff6b81'], [1, '#c2255c']])
    const r = rng(21), cols = ['rgba(255,214,64,.8)', 'rgba(255,255,255,.7)', 'rgba(72,200,190,.75)', 'rgba(120,160,255,.7)']
    for (let i = 0; i < 70; i++) { c.save(); c.translate(r() * s, r() * s); c.rotate(r() * 6.3); c.fillStyle = cols[i % 4]; c.fillRect(-s * 0.012, -s * 0.006, s * 0.024, s * 0.012 + r() * s * 0.012); c.restore() }
  } },
  { id: 'diamonds', label: 'מעויינים', draw: (c, s) => {
    lin(c, s, [[0, '#1d3557'], [1, '#274c77']])
    const n = 8, w = s / n
    c.strokeStyle = 'rgba(233,196,106,.28)'; c.lineWidth = Math.max(1, s / 500)
    for (let i = -1; i <= n; i++) for (let j = -1; j <= n; j++) { c.beginPath(); c.moveTo(i * w + w / 2, j * w); c.lineTo((i + 1) * w, j * w + w / 2); c.lineTo(i * w + w / 2, (j + 1) * w); c.lineTo(i * w, j * w + w / 2); c.closePath(); c.stroke() }
  } },
  { id: 'stars', label: 'כוכבים', draw: (c, s) => {
    lin(c, s, [[0, '#0a1030'], [1, '#1b2a63']])
    const r = rng(5)
    for (let i = 0; i < 110; i++) { c.fillStyle = `rgba(255,244,200,${0.3 + r() * 0.6})`; c.beginPath(); c.arc(r() * s, r() * s, (0.5 + r() * 2.2) * s / 1000, 0, 6.3); c.fill() }
    glow(c, s, 0.82, 0.18, 0.2, 'rgba(255,236,170,A)', 0.55)
  } },
  { id: 'hills', label: 'גבעות', draw: (c, s) => {
    lin(c, s, [[0, '#bfe6f5'], [0.55, '#f6efd2']])
    const cols = ['#9ccf9a', '#6fb27b', '#3f8f66', '#256e55']
    cols.forEach((col, k) => { c.beginPath(); c.moveTo(0, s); for (let x = 0; x <= s; x += 10) c.lineTo(x, s * (0.52 + k * 0.12) + Math.sin(x / s * (3 + k) + k * 1.7) * s * 0.05); c.lineTo(s, s); c.closePath(); c.fillStyle = col; c.fill() })
  } },
  { id: 'paper', label: 'נייר', draw: (c, s) => {
    c.fillStyle = '#f7f3ea'; c.fillRect(0, 0, s, s)
    const r = rng(3)
    for (let i = 0; i < 2200; i++) { c.fillStyle = `rgba(120,100,60,${r() * 0.07})`; c.fillRect(r() * s, r() * s, s / 700, s / 700) }
    glow(c, s, 0.5, 0.5, 0.8, 'rgba(255,255,255,A)', 0.5)
  } },
  { id: 'violet', label: 'סגול', draw: (c, s) => {
    lin(c, s, [[0, '#5b3fd6'], [1, '#2a1b7a']], 0, 0, 1, 1)
    glow(c, s, 0.85, 0.15, 0.7, 'rgba(120,200,255,A)', 0.35); glow(c, s, 0.1, 0.9, 0.6, 'rgba(255,120,200,A)', 0.3)
  } },
  { id: 'night-city', label: 'עיר בלילה', draw: (c, s) => {
    lin(c, s, [[0, '#101a3d'], [1, '#2b3f7a']])
    const r = rng(11)
    for (let x = 0; x < s;) { const w = s * (0.04 + r() * 0.06), h = s * (0.12 + r() * 0.3); c.fillStyle = 'rgba(8,14,36,.92)'; c.fillRect(x, s - h, w, h); for (let k = 0; k < 14; k++) { if (r() > 0.45) { c.fillStyle = 'rgba(255,220,130,.75)'; c.fillRect(x + r() * (w - 6), s - h + r() * (h - 8), s / 150, s / 150) } } x += w + s * 0.004 }
  } },
]

export function renderBackdrop(b: Backdrop, size: number, type: 'image/jpeg' | 'image/png' = 'image/jpeg'): string {
  const cv = document.createElement('canvas'); cv.width = cv.height = size
  const c = cv.getContext('2d')
  if (!c) return ''
  b.draw(c, size)
  return cv.toDataURL(type, 0.86)
}
