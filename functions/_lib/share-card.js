/**
 * The picture of a campaign's link: a ready background in the campaign's theme with its name written on it. Small enough for a
 * free Worker: the letters are ready-made pixels (scripts/share-cards.mjs) that are only copied into place.
 */
export const CARD_W = 800, CARD_H = 420
const ROW = CARD_W + 1, RAMP = 240, BAND = [112, 302], ROOM = 706
export const THEMES = ['branch', 'happy', 'night', 'luxury', 'garden', 'goodday', 'blank']
export const themeOf = (t) => ({ midnight: 'night', mint: 'garden', sunrise: 'happy' })[t] ?? (THEMES.includes(t) ? t : 'branch')

/** Only what the letters can write; vowel marks and pictures are left out. */
export const writable = (name, glyphs) => [...String(name ?? '').normalize('NFC').replace(/[\u0591-\u05bd\u05bf-\u05c7]/g, '').replace(/[–—‒―־]/g, '-').replace(/[״“”]/g, '"').replace(/[׳‘’]/g, "'")]
  .map((c) => (/\s/.test(c) ? ' ' : c)).filter((c) => c === ' ' || glyphs[c]).join('').replace(/ +/g, ' ').trim()

/** Right-to-left line as it is seen from left to right: Latin words and numbers keep their own direction. */
export function visual(line) {
  const runs = line.match(/[A-Za-z0-9](?:[A-Za-z0-9 .,:'&/+-]*[A-Za-z0-9])?|[\s\S]/g) ?? []
  const flip = { '(': ')', ')': '(', '[': ']', ']': '[' }
  return runs.reverse().map((r) => (r.length > 1 ? r : flip[r] ?? r)).join('')
}
const widthOf = (t, f) => [...t].reduce((n, c) => n + (c === ' ' ? f.space : f.glyphs[c].a), 0)
function wrap(text, f) {
  const lines = ['']
  for (const w of text.split(' ')) {
    const last = lines[lines.length - 1], next = last ? `${last} ${w}` : w
    if (widthOf(next, f) <= ROOM) lines[lines.length - 1] = next
    else if (!last) return null
    else { if (widthOf(w, f) > ROOM) return null; lines.push(w) }
  }
  // two lines of similar length read better than a long one and a leftover
  if (lines.length === 2) {
    const words = text.split(' '); let best = lines, gap = Math.abs(widthOf(lines[0], f) - widthOf(lines[1], f))
    for (let i = 1; i < words.length; i++) { const a = words.slice(0, i).join(' '), b = words.slice(i).join(' '), wa = widthOf(a, f), wb = widthOf(b, f); if (wa <= ROOM && wb <= ROOM && Math.abs(wa - wb) < gap) { gap = Math.abs(wa - wb); best = [a, b] } }
    return best
  }
  return lines
}
/** The biggest size in which the name stands in the middle of the card. */
export function layout(name, fonts) {
  for (const f of fonts) { const text = writable(name, f.glyphs); if (!text) return null; const lines = wrap(text, f); if (lines && lines.length * f.line <= BAND[1] - BAND[0]) return { f, lines } }
  const f = fonts[fonts.length - 1]; let text = writable(name, f.glyphs)
  while (text.length > 4) { text = text.slice(0, -1).trim(); const lines = wrap(`${text}...`, f); if (lines && lines.length * f.line <= BAND[1] - BAND[0]) return { f, lines } }
  return null
}
export function draw(rows, { f, lines }, pixels) {
  const top = Math.round((BAND[0] + BAND[1] - lines.length * f.line) / 2)
  lines.forEach((l, n) => {
    const seen = visual(l); let x = Math.round((CARD_W - widthOf(seen, f)) / 2)
    for (const c of seen) {
      if (c === ' ') { x += f.space; continue }
      const g = f.glyphs[c], y0 = top + n * f.line
      for (let y = 0; y < f.h; y++) {
        const to = (y0 + y) * ROW + 1 + x - f.pad, from = g.o + y * g.w
        for (let i = 0; i < g.w; i++) { const v = pixels[from + i]; if (v && RAMP + v > rows[to + i]) rows[to + i] = RAMP + v; else if (v && rows[to + i] < RAMP) rows[to + i] = RAMP + v }
      }
      x += g.a
    }
  })
}
let table
function crc(bytes, c = 0xffffffff) {
  if (!table) table = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0 })
  for (let i = 0; i < bytes.length; i++) c = table[(c ^ bytes[i]) & 255] ^ (c >>> 8)
  return c
}
function chunk(type, data) {
  const out = new Uint8Array(data.length + 12), v = new DataView(out.buffer)
  v.setUint32(0, data.length); for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i)
  out.set(data, 8); v.setUint32(data.length + 8, (crc(out.subarray(4, data.length + 8)) ^ 0xffffffff) >>> 0)
  return out
}
const through = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer())
export const inflate = (b) => through(b, new DecompressionStream('deflate'))
/** base = 768 bytes of palette, then the rows as PNG wants them. */
export async function card(name, base, fonts, pixelsOf) {
  const plan = layout(name, fonts); if (!plan) return null
  const raw = await inflate(base), rows = raw.subarray(768)
  draw(rows, plan, await pixelsOf(plan.f.size))
  const head = new Uint8Array(13), v = new DataView(head.buffer); v.setUint32(0, CARD_W); v.setUint32(4, CARD_H); head[8] = 8; head[9] = 3
  const parts = [Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10), chunk('IHDR', head), chunk('PLTE', raw.slice(0, 768)), chunk('IDAT', await through(rows, new CompressionStream('deflate'))), chunk('IEND', new Uint8Array())]
  return new Blob(parts, { type: 'image/png' })
}
