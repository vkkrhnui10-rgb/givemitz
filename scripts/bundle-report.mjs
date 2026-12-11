#!/usr/bin/env node
// ws-infra (package 4): what the first load costs. Builds once (demo mode, temp dir) and prints the entry chunk, the
// chunks it imports statically (all of them load before the first paint), the biggest modules inside them, and the
// per-route lazy chunks. Sizes: raw bytes and gzip -9 bytes. Usage: node scripts/bundle-report.mjs [--json]
import { build } from 'vite'
import { gzipSync } from 'node:zlib'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const root = new URL('..', import.meta.url).pathname
const out = mkdtempSync(join(tmpdir(), 'gm-bundle-'))
let bundle = null
const spy = { name: 'bundle-report', enforce: 'post', generateBundle(_o, b) { bundle = b } }
await build({ root, configFile: join(root, 'vite.config.ts'), logLevel: 'silent', plugins: [spy], build: { outDir: out, emptyOutDir: true } })
rmSync(out, { recursive: true, force: true })
const chunks = Object.values(bundle).filter((c) => c.type === 'chunk')
const gz = (s) => gzipSync(Buffer.from(s), { level: 9 }).length
const size = (c) => ({ raw: Buffer.byteLength(c.code), gz: gz(c.code) })
const entry = chunks.find((c) => c.isEntry)
const closure = (start, seen = new Set()) => { for (const f of start) if (!seen.has(f)) { seen.add(f); const c = bundle[f]; if (c?.type === 'chunk') closure(c.imports, seen) } return seen }
const first = [...closure([entry.fileName])].map((f) => bundle[f])
const sum = (xs) => xs.reduce((a, c) => { const s = size(c); return { raw: a.raw + s.raw, gz: a.gz + s.gz } }, { raw: 0, gz: 0 })
const mods = Object.entries(entry.modules).map(([id, m]) => ({ id: id.replace(root, '').replace(/^.*node_modules\//, 'npm:'), bytes: m.renderedLength })).sort((a, b) => b.bytes - a.bytes)
const route = (re) => { const c = chunks.find((x) => x.facadeModuleId && re.test(x.facadeModuleId)); if (!c) return null; const own = [...closure([c.fileName])].filter((f) => !closure([entry.fileName]).has(f)).map((f) => bundle[f]); return { file: c.fileName, ...sum(own) } }
const report = {
  entry: { file: entry.fileName, ...size(entry) },
  firstLoad: { files: first.length, ...sum(first) },
  topEntryModules: mods.slice(0, 15),
  routes: Object.fromEntries(Object.entries({ home: /HomePage\.tsx$/, campaign: /CampaignPage\.tsx$/, group: /GroupPage\.tsx$/, dashboard: /DashboardPage\.tsx$/, start: /StartPage\.tsx$/, control: /ControlPage\.tsx$/ }).map(([k, re]) => [k, route(re)])),
  totalJs: sum(chunks),
}
if (process.argv.includes('--json')) console.log(JSON.stringify(report, null, 1))
else {
  console.log(`entry ${report.entry.file}: ${report.entry.raw} B (gzip ${report.entry.gz} B)`)
  console.log(`first load (entry + static imports, ${report.firstLoad.files} files): ${report.firstLoad.raw} B (gzip ${report.firstLoad.gz} B)`)
  console.log('largest modules in the entry:'); for (const m of report.topEntryModules) console.log(`  ${String(m.bytes).padStart(7)}  ${m.id}`)
  console.log('route chunks (beyond the first load):'); for (const [k, v] of Object.entries(report.routes)) console.log(`  ${k.padEnd(10)} ${v ? `${v.raw} B (gzip ${v.gz} B)` : '-'}`)
  console.log(`all JS: ${report.totalJs.raw} B (gzip ${report.totalJs.gz} B)`)
}
