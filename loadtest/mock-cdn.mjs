#!/usr/bin/env node
// CDN מדומה מקומי לבדיקת העומס של דף הקמפיין (חלק ד). לא פונה לשום שרת ולא מכיל סוד.
// מגיש בנייה של גרסת ההדגמה (מ-scripts/perf/build-weight.mjs --keep) ותמונת מצב ציבורית סינתטית
// בנתיב שבו Supabase Storage מגיש אותה באמת. מקשיב רק על 127.0.0.1.
//
//   node scripts/perf/build-weight.mjs --json /tmp/gm-weight.json --keep /tmp/gm-demo-dist
//   node loadtest/mock-cdn.mjs --dist /tmp/gm-demo-dist --weight /tmp/gm-weight.json [--port 8787]
//
// התנהגות כמו CDN: gzip לקובצי טקסט, ETag ו-304, ו-Cache-Control כמו ב-_headers (נכסים עם hash: immutable,
// index.html: no-cache). תמונת המצב מתחלפת כל SNAPSHOT_EVERY_S שניות (ברירת מחדל 60, כמו המתזמן), עם ETag חדש.
import { createServer } from 'node:http'
import { readFileSync, existsSync, statSync } from 'node:fs'
import { join, normalize, extname } from 'node:path'
import { gzipSync } from 'node:zlib'
import { createHash, randomUUID } from 'node:crypto'

const arg = (n, d) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : d }
const dist = arg('--dist', '/tmp/gm-demo-dist'), port = Number(arg('--port', '8787')), weight = arg('--weight', null)
const PARTICIPANTS = Number(process.env.SNAPSHOT_PARTICIPANTS ?? 300), EVERY = Number(process.env.SNAPSHOT_EVERY_S ?? 60)
if (!existsSync(join(dist, 'index.html'))) { console.error(`אין בנייה ב-${dist}. הריצו קודם scripts/perf/build-weight.mjs --keep ${dist}`); process.exit(2) }

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json', '.mp3': 'audio/mpeg', '.mp4': 'video/mp4' }
const TEXT = new Set(['.html', '.js', '.css', '.json', '.svg', '.webmanifest'])
const cache = new Map()
function load(path) {
  let e = cache.get(path)
  if (e) return e
  const body = readFileSync(path), ext = extname(path)
  e = { body, gz: TEXT.has(ext) ? gzipSync(body, { level: 6 }) : null, type: TYPES[ext] ?? 'application/octet-stream', etag: `"${createHash('sha1').update(body).digest('hex').slice(0, 16)}"`, ext }
  cache.set(path, e)
  return e
}
// תמונת מצב סינתטית: מבנה פשוט בגודל דומה לאמיתי (עד 125KB לפי public-snapshot-client.mjs). לא נתונים אמיתיים.
let snap = null, snapAt = 0
function snapshot() {
  const now = Date.now()
  if (snap && now - snapAt < EVERY * 1000) return snap
  snapAt = now
  const people = Array.from({ length: PARTICIPANTS }, (_, i) => ({ id: randomUUID(), n: `משתתף בדיקה ${i + 1}`, g: `g${i % 12}`, p: Math.floor(Math.random() * 5000), at: new Date(now - Math.floor(Math.random() * 864e5)).toISOString() }))
  const body = Buffer.from(JSON.stringify({ v: 2, synthetic: true, generated_at: new Date(now).toISOString(), campaign: { slug: 'demo-load', name: 'קמפיין בדיקת עומס' }, groups: Array.from({ length: 12 }, (_, i) => ({ id: `g${i}`, name: `קבוצה ${i + 1}`, points: Math.floor(Math.random() * 90000) })), leaders: people.slice(0, 50), feed: people.slice(0, 120) }))
  snap = { body, gz: gzipSync(body, { level: 6 }), type: 'application/json', etag: `"snap-${now}"`, ext: '.json' }
  return snap
}
const routes = weight ? Buffer.from(JSON.stringify(Object.fromEntries(Object.entries(JSON.parse(readFileSync(weight, 'utf8')).routes).map(([k, r]) => [k, r.files])))) : null

let count = 0, notModified = 0, bytes = 0
const started = Date.now()
const server = createServer((req, res) => {
  count++
  const url = new URL(req.url, 'http://127.0.0.1')
  let e = null, cc = 'no-cache'
  if (url.pathname === '/__routes.json' && routes) { e = { body: routes, gz: null, type: 'application/json', etag: '"routes"' } }
  else if (/^\/storage\/v1\/object\/public\/givemitz-public-snapshots\/snapshots-v2\/[a-z0-9-]{6,100}\.json$/.test(url.pathname)) { e = snapshot(); cc = 'public, max-age=10' }
  else {
    const rel = normalize(decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname)).replace(/^(\.\.[/\\])+/, '')
    const p = join(dist, rel)
    if (!p.startsWith(dist) || !existsSync(p) || statSync(p).isDirectory()) { res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }); return res.end('לא נמצא') }
    e = load(p)
    if (rel.startsWith('/assets/')) cc = 'public, max-age=31536000, immutable'
  }
  if (req.headers['if-none-match'] === e.etag) { notModified++; res.writeHead(304, { etag: e.etag, 'cache-control': cc }); return res.end() }
  const gz = e.gz && /\bgzip\b/.test(req.headers['accept-encoding'] ?? '')
  const body = gz ? e.gz : e.body
  bytes += body.length
  res.writeHead(200, { 'content-type': e.type, 'content-length': body.length, etag: e.etag, 'cache-control': cc, ...(gz ? { 'content-encoding': 'gzip', vary: 'Accept-Encoding' } : {}) })
  res.end(body)
})
server.listen({ port, host: '127.0.0.1', backlog: 4096 }, () => console.log(`CDN מדומה מקשיב על http://127.0.0.1:${port} (בנייה: ${dist}, ${PARTICIPANTS} משתתפים בתמונת המצב)`))
const stop = () => { const s = (Date.now() - started) / 1000; console.log(`נסגר: ${count} בקשות, ${notModified} תשובות 304, ${(bytes / 1048576).toFixed(1)} MB נשלחו ב-${s.toFixed(0)} שניות`); process.exit(0) }
process.on('SIGINT', stop); process.on('SIGTERM', stop)
