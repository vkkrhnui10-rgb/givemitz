/**
 * Files made in the browser, no outside service: a PDF with one picture per page (for print), and a ZIP of
 * pictures (a flyer for every group in one download). Both are the plainest forms of their formats.
 */

const enc = new TextEncoder()

/** A PDF, one page per JPEG, each page the size of its picture (96 dpi). */
export async function pdfOf(pages: { jpeg: Blob; w: number; h: number }[]): Promise<Blob> {
  const parts: Uint8Array[] = []
  const offsets: number[] = []
  let at = 0
  const put = (x: string | Uint8Array) => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); at += b.length }
  const obj = (n: number, body: () => void) => { offsets[n] = at; put(`${n} 0 obj\n`); body(); put('\nendobj\n') }
  put('%PDF-1.4\n%âãÏÓ\n')
  const kids = pages.map((_, i) => 3 + i * 3)
  obj(1, () => put('<< /Type /Catalog /Pages 2 0 R >>'))
  obj(2, () => put(`<< /Type /Pages /Count ${pages.length} /Kids [${kids.map((k) => `${k} 0 R`).join(' ')}] >>`))
  for (let i = 0; i < pages.length; i++) {
    const p = pages[i], n = 3 + i * 3, pw = (p.w * 72) / 96, ph = (p.h * 72) / 96
    const img = new Uint8Array(await p.jpeg.arrayBuffer())
    const draw = `q ${pw.toFixed(2)} 0 0 ${ph.toFixed(2)} 0 0 cm /Im0 Do Q`
    obj(n, () => put(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pw.toFixed(2)} ${ph.toFixed(2)}] /Resources << /XObject << /Im0 ${n + 2} 0 R >> >> /Contents ${n + 1} 0 R >>`))
    obj(n + 1, () => { put(`<< /Length ${draw.length} >>\nstream\n`); put(draw); put('\nendstream') })
    obj(n + 2, () => { put(`<< /Type /XObject /Subtype /Image /Width ${p.w} /Height ${p.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${img.length} >>\nstream\n`); put(img); put('\nendstream') })
  }
  const size = 3 + pages.length * 3
  const xref = at
  put(`xref\n0 ${size}\n0000000000 65535 f \n`)
  for (let n = 1; n < size; n++) put(`${String(offsets[n]).padStart(10, '0')} 00000 n \n`)
  put(`trailer\n<< /Size ${size} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`)
  return new Blob(parts as BlobPart[], { type: 'application/pdf' })
}

let table: Uint32Array | null = null
function crc32(b: Uint8Array): number {
  if (!table) { table = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; table[n] = c >>> 0 } }
  let c = 0xffffffff
  for (let i = 0; i < b.length; i++) c = table[(c ^ b[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
/** A ZIP of files, stored as they are (pictures are compressed already). Names in UTF-8. */
export async function zipOf(files: { name: string; blob: Blob }[]): Promise<Blob> {
  const parts: Uint8Array[] = [], central: Uint8Array[] = []
  let at = 0
  for (const f of files) {
    const data = new Uint8Array(await f.blob.arrayBuffer()), name = enc.encode(f.name), crc = crc32(data)
    const local = new DataView(new ArrayBuffer(30))
    local.setUint32(0, 0x04034b50, true); local.setUint16(4, 20, true); local.setUint16(6, 0x0800, true); local.setUint16(8, 0, true)
    local.setUint32(14, crc, true); local.setUint32(18, data.length, true); local.setUint32(22, data.length, true); local.setUint16(26, name.length, true)
    const cen = new DataView(new ArrayBuffer(46))
    cen.setUint32(0, 0x02014b50, true); cen.setUint16(4, 20, true); cen.setUint16(6, 20, true); cen.setUint16(8, 0x0800, true)
    cen.setUint32(16, crc, true); cen.setUint32(20, data.length, true); cen.setUint32(24, data.length, true); cen.setUint16(28, name.length, true); cen.setUint32(42, at, true)
    parts.push(new Uint8Array(local.buffer), name, data)
    central.push(new Uint8Array(cen.buffer), name)
    at += 30 + name.length + data.length
  }
  const size = central.reduce((a, b) => a + b.length, 0)
  const end = new DataView(new ArrayBuffer(22))
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true); end.setUint32(12, size, true); end.setUint32(16, at, true)
  return new Blob([...parts, ...central, new Uint8Array(end.buffer)] as BlobPart[], { type: 'application/zip' })
}
