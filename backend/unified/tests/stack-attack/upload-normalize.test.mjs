// Uploads (task 5 part 7). Both upload functions need R2, which is off on the local stack (campaign-media answers
// R2_NOT_CONFIGURED, campaign-proof PROOF_NOT_CONFIGURED), so the end-to-end upload was NOT run there. What decides the bytes that
// get stored is the shared normalizer (campaign-proof/core.mjs normalizePNG, also used by campaign-media): it is pure code and
// runs here without the stack. Attack files: HTML/JS after IEND, script text in an ancillary chunk, SVG/HTML/GIF/JPEG bytes sent
// as image/png, a type that is not PNG.
import test from 'node:test'
import assert from 'node:assert/strict'
import { deflateSync } from 'node:zlib'
import * as proof from '../../supabase/functions/campaign-proof/core.mjs'
import * as media from '../../supabase/functions/campaign-media/core.mjs'

const crcT = Uint32Array.from({ length: 256 }, (_, i) => { for (let k = 0; k < 8; k++) i = i & 1 ? 0xedb88320 ^ (i >>> 1) : i >>> 1; return i >>> 0 })
const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0 }
const chunk = (t, d) => { const p = Buffer.concat([Buffer.from(t), d]); const n = Buffer.alloc(4); n.writeUInt32BE(d.length); const c = Buffer.alloc(4); c.writeUInt32BE(crc(p)); return Buffer.concat([n, p, c]) }
function png({ extra = [], tail = Buffer.alloc(0) } = {}) {
  const ih = Buffer.alloc(13); ih.writeUInt32BE(2, 0); ih.writeUInt32BE(2, 4); ih[8] = 8; ih[9] = 2
  const raw = Buffer.from([0, 1, 2, 3, 4, 5, 6, 0, 7, 8, 9, 10, 11, 12])
  return new Uint8Array(Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ih), ...extra, chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0)), tail]))
}
const js = Buffer.from('<html><script>alert(document.domain)</script></html>')

test('a PNG with script text in an ancillary chunk is stored without it', async () => {
  const out = Buffer.from(await proof.normalizePNG(png({ extra: [chunk('scRp', js), chunk('iTXt', js)] })))
  assert.ok(!out.includes('<script>'))
  assert.deepEqual([...out.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10])
})
test('bytes after IEND (PNG + HTML polyglot) are refused', async () => {
  await assert.rejects(proof.normalizePNG(png({ tail: js })))
})
test('SVG, HTML, GIF and JPEG bytes sent as image/png are refused', async () => {
  for (const b of [Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>'.padEnd(64)), Buffer.concat([js, Buffer.alloc(64)]), Buffer.from('GIF89a'.padEnd(64, '\0')), Buffer.from([255, 216, 255, 224, ...Array(60).fill(0), 255, 217])])
    await assert.rejects(proof.normalizePNG(new Uint8Array(b)))
})
test('the public picture path refuses any type but image/png and any slot but cover/logo', async () => {
  await assert.rejects(media.canonicalPublicImage(png(), 'image/svg+xml', 'cover'))
  await assert.rejects(media.canonicalPublicImage(png(), 'text/html', 'logo'))
  await assert.rejects(media.canonicalPublicImage(png(), 'image/png', '../cover'))
  assert.equal(media.validPath('campaigns/00000000-0000-4000-8000-000000000000/../x.png', '00000000-0000-4000-8000-000000000000', 'cover', 'image/png'), false)
})
