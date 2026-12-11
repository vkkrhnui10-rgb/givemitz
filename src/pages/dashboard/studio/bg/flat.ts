/**
 * Background removal for logos and graphics on a plain background (white, one colour, paper, a soft gradient).
 * No model and no download: the background is read from the picture's edges, and every pixel is measured against
 * it. Runs in a fraction of a second, on any device. Pictures whose edges are not plain (a photo) return null, so
 * the caller can use the model instead (removeBg.ts).
 *
 * The one real ambiguity is a background-coloured area enclosed by the logo: the inside of an "O" is background,
 * the white text inside a red badge is logo. `holes` decides: 'auto' removes only areas shaped like the inside of
 * letters (about as wide as the strokes around them), 'all' removes every enclosed area of the background's colour,
 * 'none' keeps them all.
 */

export type Holes = 'auto' | 'all' | 'none'
export type FlatResult = {
  /** Alpha per pixel, 0..255. */
  alpha: Uint8ClampedArray<ArrayBuffer>
  /** The picture's colours with the background's tint taken out of soft edges (RGBA, alpha set). */
  rgba: Uint8ClampedArray<ArrayBuffer>
  /** Enclosed background-coloured areas found, and how many were made transparent. */
  holes: { found: number; removed: number }
}

const sq = (x: number) => x * x

/** A smooth background guess for every pixel, from the four edges (a Coons patch), robust to a logo touching an edge. */
function backdrop(px: Uint8ClampedArray, w: number, h: number) {
  const b = Math.max(2, Math.round(Math.min(w, h) * 0.01))
  const edge = (len: number, at: (i: number, k: number) => number) => {
    const out = new Float32Array(len * 3)
    const vals: number[][] = [[], [], []]
    for (let i = 0; i < len; i++) {
      for (let c = 0; c < 3; c++) {
        vals[c].length = 0
        for (let k = 0; k < b; k++) vals[c].push(px[at(i, k) + c])
        vals[c].sort((p, q) => p - q)
        out[i * 3 + c] = vals[c][vals[c].length >> 1]
      }
    }
    // A running median along the edge, so a logo that touches the edge does not stain the background guess.
    const win = Math.max(3, (Math.round(len / 8) | 1))
    const sm = new Float32Array(len * 3), buf: number[] = []
    for (let c = 0; c < 3; c++) for (let i = 0; i < len; i++) {
      buf.length = 0
      for (let j = Math.max(0, i - (win >> 1)); j <= Math.min(len - 1, i + (win >> 1)); j++) buf.push(out[j * 3 + c])
      buf.sort((p, q) => p - q)
      sm[i * 3 + c] = buf[buf.length >> 1]
    }
    return sm
  }
  const T = edge(w, (x, k) => (k * w + x) * 4), B = edge(w, (x, k) => ((h - 1 - k) * w + x) * 4)
  const L = edge(h, (y, k) => (y * w + k) * 4), R = edge(h, (y, k) => (y * w + w - 1 - k) * 4)
  const bg = new Float32Array(w * h * 3)
  for (let y = 0; y < h; y++) {
    const v = h > 1 ? y / (h - 1) : 0
    for (let x = 0; x < w; x++) {
      const u = w > 1 ? x / (w - 1) : 0, o = (y * w + x) * 3
      for (let c = 0; c < 3; c++) {
        const corners = (1 - u) * (1 - v) * T[c] + u * (1 - v) * T[(w - 1) * 3 + c] + (1 - u) * v * B[c] + u * v * B[(w - 1) * 3 + c]
        bg[o + c] = (1 - v) * T[x * 3 + c] + v * B[x * 3 + c] + (1 - u) * L[y * 3 + c] + u * R[y * 3 + c] - corners
      }
    }
  }
  return { bg, b }
}

/** Distance from each pixel to the background guess (0..441), weighted towards what the eye sees. */
function distances(px: Uint8ClampedArray, bg: Float32Array, n: number) {
  const d = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    const r = px[i * 4] - bg[i * 3], g = px[i * 4 + 1] - bg[i * 3 + 1], bl = px[i * 4 + 2] - bg[i * 3 + 2]
    const rm = (px[i * 4] + bg[i * 3]) / 2
    d[i] = Math.sqrt(((512 + rm) * r * r) / 256 + 4 * g * g + ((767 - rm) * bl * bl) / 256) / 3
  }
  return d
}

/** Two-pass chamfer distance (in pixels) from every set pixel to the nearest unset one. */
function inside(mask: Uint8Array, w: number, h: number) {
  const D = new Float32Array(w * h), A = 1, Dg = 1.4142
  for (let i = 0; i < w * h; i++) D[i] = mask[i] ? 1e9 : 0
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x; if (!D[i]) continue
    let m = D[i]
    m = Math.min(m, x ? D[i - 1] + A : A, y ? D[i - w] + A : A, x && y ? D[i - w - 1] + Dg : Dg, y && x < w - 1 ? D[i - w + 1] + Dg : Dg)
    D[i] = m
  }
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) {
    const i = y * w + x; if (!D[i]) continue
    let m = D[i]
    m = Math.min(m, x < w - 1 ? D[i + 1] + A : A, y < h - 1 ? D[i + w] + A : A, x < w - 1 && y < h - 1 ? D[i + w + 1] + Dg : Dg, y < h - 1 && x ? D[i + w - 1] + Dg : Dg)
    D[i] = m
  }
  return D
}

/** Is the picture's edge plain enough for this method? Returns the share of edge pixels close to the guess. */
export function plainEdge(px: Uint8ClampedArray, w: number, h: number): number {
  const { bg, b } = backdrop(px, w, h)
  let ok = 0, all = 0
  const near = (i: number) => {
    const d = Math.sqrt(sq(px[i * 4] - bg[i * 3]) + sq(px[i * 4 + 1] - bg[i * 3 + 1]) + sq(px[i * 4 + 2] - bg[i * 3 + 2]))
    all++; if (d < 28) ok++
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (x < b || y < b || x >= w - b || y >= h - b) near(y * w + x)
  return all ? ok / all : 0
}

export function removeFlat(px: Uint8ClampedArray, w: number, h: number, holes: Holes = 'auto'): FlatResult | null {
  const n = w * h
  if (n === 0 || plainEdge(px, w, h) < 0.7) return null
  const { bg, b } = backdrop(px, w, h)
  const d = distances(px, bg, n)

  // How noisy the background is (JPEG, paper, camera) sets where "background" ends and "logo" begins.
  const edgeD: number[] = []
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if ((x < b || y < b || x >= w - b || y >= h - b) && d[y * w + x] < 30) edgeD.push(d[y * w + x])
  edgeD.sort((p, q) => p - q)
  const noise = edgeD.length ? edgeD[Math.floor(edgeD.length * 0.97)] : 0
  const lo = Math.max(5, noise * 1.3 + 3), hi = lo + Math.max(18, lo * 1.6)

  // The outside: everything background-like that touches the edge of the picture.
  const out = new Uint8Array(n), stack: number[] = []
  const seed = (i: number) => { if (!out[i] && d[i] < hi) { out[i] = 1; stack.push(i) } }
  for (let x = 0; x < w; x++) { seed(x); seed((h - 1) * w + x) }
  for (let y = 0; y < h; y++) { seed(y * w); seed(y * w + w - 1) }
  while (stack.length) {
    const i = stack.pop()!, x = i % w, y = (i / w) | 0
    if (x) seed(i - 1); if (x < w - 1) seed(i + 1); if (y) seed(i - w); if (y < h - 1) seed(i + w)
  }

  // Enclosed background-coloured areas, each a candidate hole.
  const comp = new Int32Array(n).fill(-1), comps: number[][] = []
  for (let i = 0; i < n; i++) {
    if (out[i] || d[i] >= lo || comp[i] >= 0) continue
    const id = comps.length, list: number[] = [i]; comp[i] = id
    for (let k = 0; k < list.length; k++) {
      const j = list[k], x = j % w, y = (j / w) | 0
      for (const m of [x ? j - 1 : -1, x < w - 1 ? j + 1 : -1, y ? j - w : -1, y < h - 1 ? j + w : -1]) if (m >= 0 && !out[m] && d[m] < lo && comp[m] < 0) { comp[m] = id; list.push(m) }
    }
    comps.push(list)
  }
  const take = new Uint8Array(comps.length)
  if (holes === 'all') take.fill(1)
  else if (holes === 'auto' && comps.length) {
    // Like the inside of a letter: about as wide as the strokes around it, and small. The white text inside a
    // badge sits in much thicker colour; the white inside a shield outline is much wider than its line.
    const fg = new Uint8Array(n); for (let i = 0; i < n; i++) fg[i] = !out[i] && d[i] >= lo ? 1 : 0
    const fgIn = inside(fg, w, h)
    const holeMask = new Uint8Array(n); for (let i = 0; i < n; i++) holeMask[i] = comp[i] >= 0 ? 1 : 0
    const holeIn = inside(holeMask, w, h)
    for (let c = 0; c < comps.length; c++) {
      const list = comps[c]
      if (list.length < 6 || list.length > n * 0.25) continue
      let r = 0, x0 = w, x1 = 0, y0 = h, y1 = 0
      for (const j of list) { r = Math.max(r, holeIn[j]); const x = j % w, y = (j / w) | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y }
      const pad = Math.ceil(r * 4) + 2
      let t = 0
      for (let y = Math.max(0, y0 - pad); y <= Math.min(h - 1, y1 + pad); y++) for (let x = Math.max(0, x0 - pad); x <= Math.min(w - 1, x1 + pad); x++) { const v = fgIn[y * w + x]; if (v > t && v < 1e8) t = v }
      const ratio = t / Math.max(r, 0.5)
      if (ratio >= 0.4 && ratio <= 2.5) take[c] = 1
    }
  }

  const alpha = new Uint8ClampedArray(n), rgba = new Uint8ClampedArray(n * 4)
  let removed = 0
  for (let c = 0; c < comps.length; c++) if (take[c]) removed++
  // Background: the outside and the holes taken. Its edge band (2 px) is where soft, anti-aliased pixels live.
  const bgish = new Uint8Array(n)
  for (let i = 0; i < n; i++) bgish[i] = out[i] || (comp[i] >= 0 && take[comp[i]]) ? 1 : 0
  const band = new Uint8Array(n)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!bgish[y * w + x]) continue
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const xx = x + dx, yy = y + dy; if (xx >= 0 && yy >= 0 && xx < w && yy < h) band[yy * w + xx] = 1 }
  }
  // How far the nearby logo colour is from the background: an edge pixel's share of it is its opacity.
  const rowMax = new Float32Array(n), near = new Float32Array(n)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let m = 0; for (let k = -2; k <= 2; k++) { const xx = x + k; if (xx >= 0 && xx < w && d[y * w + xx] > m) m = d[y * w + xx] } rowMax[y * w + x] = m }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let m = 0; for (let k = -2; k <= 2; k++) { const yy = y + k; if (yy >= 0 && yy < h && rowMax[yy * w + x] > m) m = rowMax[yy * w + x] } near[y * w + x] = m }
  for (let i = 0; i < n; i++) {
    let a = !band[i] ? 1 : d[i] < lo ? 0 : Math.min(1, (d[i] - lo) / Math.max(near[i] - lo, hi - lo))
    // A faint trace next to the logo is noise (JPEG, paper grain), not edge: its colour cannot be recovered.
    if (a < 0.12) a = 0
    alpha[i] = Math.round(a * 255)
    const o = i * 4
    if (a > 0 && a < 1) {
      // Take the background's tint out of edge pixels, so no white or coloured halo is left on a new background.
      for (let k = 0; k < 3; k++) rgba[o + k] = Math.round(Math.min(255, Math.max(0, (px[o + k] - (1 - a) * bg[i * 3 + k]) / a)))
    } else { rgba[o] = px[o]; rgba[o + 1] = px[o + 1]; rgba[o + 2] = px[o + 2] }
    rgba[o + 3] = alpha[i]
  }
  return { alpha, rgba, holes: { found: comps.length, removed } }
}
