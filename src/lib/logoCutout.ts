/**
 * Logo background removal, on the device (nothing is uploaded for this): when the picture has a plain background
 * (the four corners agree), that colour is flood-filled from the edges to transparent with a soft edge, and the
 * result is a trimmed PNG. A picture that already has transparency, or whose background is not plain, is returned as it is.
 */
export async function cutLogoBackground(file: File): Promise<File> {
  try {
    const bmp = await createImageBitmap(file)
    const k = Math.min(1, 1024 / Math.max(bmp.width, bmp.height))
    const w = Math.max(1, Math.round(bmp.width * k)), h = Math.max(1, Math.round(bmp.height * k))
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h
    const ctx = cv.getContext('2d', { willReadFrequently: true }); if (!ctx) return file
    ctx.drawImage(bmp, 0, 0, w, h); bmp.close()
    const img = ctx.getImageData(0, 0, w, h), d = img.data
    const at = (x: number, y: number) => (y * w + x) * 4
    const corners = [at(0, 0), at(w - 1, 0), at(0, h - 1), at(w - 1, h - 1)]
    if (corners.some((i) => d[i + 3] < 250)) return file // already transparent
    const bg = [0, 1, 2].map((c) => Math.round(corners.reduce((a, i) => a + d[i + c], 0) / 4))
    const dist = (i: number) => Math.hypot(d[i] - bg[0], d[i + 1] - bg[1], d[i + 2] - bg[2])
    if (corners.some((i) => dist(i) > 26)) return file // the corners disagree: not a plain background
    const T = 42, SOFT = 70
    const seen = new Uint8Array(w * h), stack: number[] = []
    const push = (x: number, y: number) => { const p = y * w + x; if (!seen[p] && dist(p * 4) < T) { seen[p] = 1; stack.push(p) } }
    for (let x = 0; x < w; x++) { push(x, 0); push(x, h - 1) }
    for (let y = 0; y < h; y++) { push(0, y); push(w - 1, y) }
    while (stack.length) { const p = stack.pop()!, x = p % w, y = (p - x) / w; if (x > 0) push(x - 1, y); if (x < w - 1) push(x + 1, y); if (y > 0) push(x, y - 1); if (y < h - 1) push(x, y + 1) }
    let removed = 0
    for (let p = 0; p < w * h; p++) {
      if (seen[p]) { d[p * 4 + 3] = 0; removed++; continue }
      // a soft edge next to the removed area, so the outline is not jagged
      const x = p % w, y = (p - x) / w
      const near = (x > 0 && seen[p - 1]) || (x < w - 1 && seen[p + 1]) || (y > 0 && seen[p - w]) || (y < h - 1 && seen[p + w])
      if (near) { const t = dist(p * 4); if (t < SOFT) d[p * 4 + 3] = Math.round(255 * Math.max(0, (t - T) / (SOFT - T))) }
    }
    if (removed < w * h * 0.04 || removed > w * h * 0.92) return file // nothing sensible to remove
    ctx.putImageData(img, 0, 0)
    // trim the empty border
    let x0 = w, y0 = h, x1 = 0, y1 = 0
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (d[at(x, y) + 3] > 8) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y }
    if (x1 <= x0 || y1 <= y0) return file
    const m = Math.round(Math.max(w, h) * 0.02), sx = Math.max(0, x0 - m), sy = Math.max(0, y0 - m), sw = Math.min(w, x1 + m) - sx, sh = Math.min(h, y1 + m) - sy
    const out = document.createElement('canvas'); out.width = sw; out.height = sh
    out.getContext('2d')?.drawImage(cv, sx, sy, sw, sh, 0, 0, sw, sh)
    const blob = await new Promise<Blob | null>((res) => out.toBlob(res, 'image/png'))
    return blob ? new File([blob], 'logo.png', { type: 'image/png' }) : file
  } catch { return file }
}
