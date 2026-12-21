#!/usr/bin/env node
/**
 * Dead code in src (no dependency, finish 3 part ד). Fails (exit 1) when:
 *  1. a .ts/.tsx file under src is not reachable from src/main.tsx through static or dynamic imports (src/vendor and .d.ts excluded:
 *     the vendored backend is synced as a whole, declaration files are ambient), or
 *  2. an exported top-level name in src appears nowhere else: not in its own file after the definition, and not in src, tests, e2e
 *     or scripts. Such a function or constant is dead; an export used only inside its own file is fine and not reported.
 *     Default exports (imported under any name) and files that scripts build into the backend are not checked.
 * Usage: node scripts/check-dead-code.mjs [--json]
 */
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs'
import path from 'node:path'

const ROOT = path.resolve(import.meta.dirname, '..')
const SRC = path.join(ROOT, 'src')
const walk = (d, out = []) => { for (const n of readdirSync(d)) { const p = path.join(d, n); if (statSync(p).isDirectory()) { if (n !== 'node_modules') walk(p, out) } else out.push(p) } return out }
const code = (p) => /\.(ts|tsx|mjs|js)$/.test(p) && !p.endsWith('.d.ts')
const own = walk(SRC).filter(code).filter((p) => !p.startsWith(path.join(SRC, 'vendor') + path.sep))

function resolve(from, spec) {
  if (spec.startsWith('gm/')) return null // vendored backend, not checked
  if (!spec.startsWith('.')) return null
  const base = path.resolve(path.dirname(from), spec.replace(/\?.*$/, ''))
  for (const c of [base, base + '.ts', base + '.tsx', base + '.mjs', base + '.js', path.join(base, 'index.ts'), path.join(base, 'index.tsx')]) if (existsSync(c) && statSync(c).isFile()) return c
  return null
}
const IMPORT = /(?:import|export)\s+(?:type\s+)?(?:[^'"`;]*?\sfrom\s*)?['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g
// roots: the app entry, plus src files that scripts, tests or e2e import or name as a build entry (e.g. the MCP core bundle)
const outside = []
for (const dir of ['tests', 'e2e', 'scripts']) { const d = path.join(ROOT, dir); if (existsSync(d)) for (const f of walk(d)) if (/\.(ts|tsx|mjs|js|cjs)$/.test(f) && !f.includes(`${path.sep}node_modules${path.sep}`)) outside.push(readFileSync(f, 'utf8')) }
const named = (f) => { const rel = path.relative(ROOT, f).replace(/\.(tsx?|mjs|js)$/, ''); const tail = rel.split('/').slice(-2).join('/'); return outside.some((t) => t.includes(rel) || t.includes(tail + "'") || t.includes(tail + '"') || t.includes(tail + '.ts')) }
const reach = new Set(); const stack = [path.join(SRC, 'main.tsx'), ...own.filter(named)]
while (stack.length) {
  const f = stack.pop(); if (reach.has(f)) continue; reach.add(f)
  if (!code(f)) continue
  for (const m of readFileSync(f, 'utf8').matchAll(IMPORT)) { const r = resolve(f, m[1] || m[2]); if (r && !reach.has(r)) stack.push(r) }
}
const unreachable = own.filter((f) => !reach.has(f)).map((f) => path.relative(ROOT, f))

// every word in the places that may use a src export
const corpus = new Map()
for (const dir of ['src', 'tests', 'e2e', 'scripts']) {
  const d = path.join(ROOT, dir); if (!existsSync(d)) continue
  for (const f of walk(d)) if (/\.(ts|tsx|mjs|js|cjs)$/.test(f) && !f.includes(`${path.sep}node_modules${path.sep}`) && f !== import.meta.filename) corpus.set(f, readFileSync(f, 'utf8'))
}
const EXPORT = /^export\s+(?:async\s+)?(?:function\*?|const|let|class|type|interface|enum)\s+([A-Za-z_$][\w$]*)/gm
const dead = []
const builds = existsSync(path.join(ROOT, 'scripts')) ? readdirSync(path.join(ROOT, 'scripts')).filter((n) => /^build-.*\.mjs$/.test(n)).map((n) => readFileSync(path.join(ROOT, 'scripts', n), 'utf8')) : []
const entries = new Set(own.filter((f) => builds.some((t) => t.includes(path.relative(ROOT, f)) || t.includes(path.relative(SRC, f))))) // a bundle entry (built into the backend) keeps its exports as that bundle's API
for (const f of own) {
  const s = corpus.get(f); if (!s || entries.has(f)) continue
  for (const m of s.matchAll(EXPORT)) {
    const name = m[1]; const re = new RegExp(`(?<![\\w$])${name.replace(/\$/g, '\\$')}(?![\\w$])`, 'g'); const one = new RegExp(re.source)
    if ((s.match(re) || []).length > 1) continue
    let used = false
    for (const [g, t] of corpus) if (g !== f && one.test(t)) { used = true; break }
    if (!used) dead.push(`${path.relative(ROOT, f)}: ${name}`)
  }
}
if (process.argv.includes('--json')) console.log(JSON.stringify({ unreachable, dead }))
else {
  for (const f of unreachable) console.log(`קובץ שלא בשימוש: ${f}`)
  for (const d of dead) console.log(`ייצוא שלא בשימוש: ${d}`)
  console.log(unreachable.length + dead.length ? `נמצאו ${unreachable.length} קבצים ו-${dead.length} ייצואים שלא בשימוש` : 'dead code: OK (0)')
}
process.exit(unreachable.length + dead.length ? 1 : 0)
