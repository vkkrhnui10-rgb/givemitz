#!/usr/bin/env node
/**
 * Copies the backend integration closure (browser-safe JS only) from the R37+ source tree
 * into src/vendor/gm, preserving relative paths, and writes a SHA256 manifest.
 * Never copies SQL, Edge entrypoints (index.ts), secrets or fonts. Vendored files are not edited by hand.
 * Usage: node scripts/sync-integration.mjs <path-to-unified>   (default: ../gm/work/unified)
 */
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'

const src = path.resolve(process.argv[2] ?? path.join(import.meta.dirname, '../../gm/work/unified'))
const out = path.resolve(import.meta.dirname, '../src/vendor/gm')
const roots = ['integration/product-runtime.mjs', 'integration/campaign-launch-kit.mjs', 'integration/public-snapshot-client.mjs', 'integration/recoverable-report-outbox.mjs', 'integration/campaign-media-client.mjs', 'integration/daily-raffle-client.mjs', 'integration/final-raffle-client.mjs', 'supabase/functions/campaign-workspace/raffle-review.mjs']
const seen = new Set()
function walk(rel) {
  const abs = path.resolve(src, rel)
  const r = path.relative(src, abs)
  if (seen.has(r)) return
  if (r.startsWith('..') || !r.endsWith('.mjs') || /(^|\/)index\.ts$/.test(r)) throw new Error('Refusing to vendor ' + r)
  seen.add(r)
  const s = readFileSync(abs, 'utf8')
  if (/Deno\.env|SERVICE_ROLE|service_role_key|sb_secret_/i.test(s)) throw new Error('Server-only code in ' + r)
  for (const m of s.matchAll(/(?:import|export)[^'"]*?from\s*['"](\.[^'"]+)['"]|import\(\s*['"](\.[^'"]+)['"]\s*\)/g)) walk(path.join(path.dirname(r), m[1] || m[2]))
}
roots.forEach(walk)
rmSync(out, { recursive: true, force: true })
const manifest = []
for (const r of [...seen].sort()) {
  const buf = readFileSync(path.join(src, r))
  mkdirSync(path.dirname(path.join(out, r)), { recursive: true })
  writeFileSync(path.join(out, r), buf)
  manifest.push(`${createHash('sha256').update(buf).digest('hex')}  ${r}`)
}
writeFileSync(path.join(out, 'MANIFEST.sha256'), manifest.join('\n') + '\n')
console.log(`vendored ${manifest.length} files from ${src}`)
