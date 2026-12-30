/**
 * A page that uses a class whose styles live only in another page's file looks right in development (where both were opened)
 * and broken for a visitor who came straight to it. This is how the join form lost its look on the live campaign page.
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { expect, it } from 'vitest'

const SRC = resolve('src')
const walk = (d: string): string[] => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : [p] })
const files = walk(SRC), text = new Map<string, string>()
const read = (f: string) => { let t = text.get(f); if (t === undefined) text.set(f, (t = readFileSync(f, 'utf8'))); return t }
const find = (from: string, to: string) => ['', '.tsx', '.ts', '/index.tsx', '/index.ts'].map((e) => resolve(dirname(from), to) + e).find((p) => existsSync(p) && statSync(p).isFile())
/** everything a file brings with it (static imports only: a lazy import is another moment) */
function reach(f: string, seen = new Set<string>()): Set<string> {
  if (seen.has(f)) return seen
  seen.add(f)
  if (/\.tsx?$/.test(f)) for (const m of read(f).matchAll(/(?:from|import)\s+'(\.[^']+)'/g)) { const p = find(f, m[1]); if (p) reach(p, seen) }
  return seen
}

it('every page brings the styles of the classes it uses', () => {
  const homes = new Map<string, Set<string>>()
  for (const f of files.filter((x) => x.endsWith('.css'))) for (const m of read(f).matchAll(/\.([a-z][a-zA-Z0-9]*(?:__|-)[a-zA-Z0-9_-]+)/g)) (homes.get(m[1]) ?? homes.set(m[1], new Set()).get(m[1])!).add(f)
  const base = reach(join(SRC, 'main.tsx')), lazy = new Set<string>()
  for (const f of files.filter((x) => /\.tsx?$/.test(x))) for (const m of read(f).matchAll(/import\('(\.[^']+)'\)/g)) { const p = find(f, m[1]); if (p?.endsWith('.tsx')) lazy.add(p) }
  // reported only when NO page that shows the file has the styles (shared files also hold parts for other pages)
  const seen = new Map<string, { page: Set<string>; ok: boolean; at: string }>()
  // a part loaded later by a page opens inside that page, whose styles are already there
  const loads = new Map<string, Set<string>>()
  for (const f of files.filter((x) => x.endsWith('.tsx'))) for (const m of read(f).matchAll(/import\('(\.[^']+)'\)/g)) { const p = find(f, m[1]); if (p) (loads.get(p) ?? loads.set(p, new Set()).get(p)!).add(f) }
  const around = (part: string, seen = new Set<string>()): string[] => {
    if (seen.has(part)) return []
    seen.add(part)
    return [...(loads.get(part) ?? [])].flatMap((f) => [...lazy].filter((l) => l !== part && reach(l).has(f)).flatMap((l) => [...reach(l), ...around(l, seen)]))
  }
  for (const page of lazy) {
    const own = reach(page), has = new Set([...own, ...around(page)])
    for (const f of own) if (f.endsWith('.tsx')) for (const m of read(f).matchAll(/className="([^"]+)"/g)) for (const c of m[1].split(/\s+/)) {
      const h = homes.get(c)
      if (!h) continue
      const k = `.${c} in ${f.slice(SRC.length + 1)}`, r = seen.get(k) ?? { page: new Set<string>(), ok: false, at: [...h].map((x) => x.slice(SRC.length + 1)).join(', ') }
      r.page.add(page); r.ok ||= [...h].some((x) => has.has(x) || base.has(x)); seen.set(k, r)
    }
  }
  expect([...seen].filter(([, r]) => !r.ok).map(([k, r]) => `${k}: styles only in ${r.at}`)).toEqual([])
}, 60_000)
