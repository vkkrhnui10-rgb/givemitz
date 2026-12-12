/**
 * Every relative import in scripts/ points at a file that exists (review 12.12: scripts/lib/mini-webaudio.mjs was
 * deleted; nothing may still import it). Cheap static check: `from '…'`, `import '…'` and `import('…')` with a literal path.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const walk = (d: string, out: string[] = []): string[] => {
  for (const e of readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name)
    if (e.isDirectory()) { if (e.name !== 'node_modules' && !e.name.startsWith('.')) walk(p, out) } else if (/\.(mjs|cjs|js|ts)$/.test(e.name)) out.push(p)
  }
  return out
}
const IMPORT = /(?:\bfrom\s*|\bimport\s*\(\s*|^\s*import\s+)['"](\.{1,2}\/[^'"]+)['"]/gm
const resolves = (from: string, spec: string) => {
  const base = path.resolve(path.dirname(from), spec)
  return ['', '.mjs', '.js', '.ts', '.tsx', '.json', '/index.ts', '/index.mjs', '/index.js'].some((x) => existsSync(base + x) && statSync(base + x).isFile())
}

describe('scripts: relative imports resolve', () => {
  it('no script imports a missing file (mini-webaudio.mjs included)', () => {
    const files = walk('scripts')
    expect(files.length).toBeGreaterThan(5)
    const missing: string[] = []
    let n = 0
    for (const f of files) for (const m of readFileSync(f, 'utf8').matchAll(IMPORT)) { n++; if (!resolves(f, m[1])) missing.push(`${f} → ${m[1]}`) }
    expect(n).toBeGreaterThan(0)
    expect(missing).toEqual([])
    expect(files.some((f) => /mini-webaudio/.test(readFileSync(f, 'utf8')))).toBe(false)
  })
})
