#!/usr/bin/env node
// Fails (exit 1) if a build output contains a font that may not be shipped:
// Polin (Hafontia trial) or Bingo (no licence on record), as a file or as an @font-face / font-family reference.
// Usage: node scripts/check-font-licence.mjs dist-public [dist ...]
// Prints the fonts that ARE in each output, so the evidence shows what ships.
import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs'
import { join, relative } from 'node:path'

const BANNED = /polin|bingo/i
const FONT_FILE = /\.(otf|ttf|woff2?|eot)$/i
const dirs = process.argv.slice(2)
if (!dirs.length) { console.error('usage: check-font-licence.mjs <outDir> [...]'); process.exit(2) }

const walk = (d) => readdirSync(d).flatMap((n) => {
  const p = join(d, n)
  return statSync(p).isDirectory() ? walk(p) : [p]
})

let bad = 0
for (const dir of dirs) {
  if (!existsSync(dir)) { console.error(`${dir}: missing (build it first)`); bad++; continue }
  const files = walk(dir)
  const fonts = files.filter((f) => FONT_FILE.test(f)).map((f) => relative(dir, f))
  const problems = []
  const warnings = []
  for (const f of fonts) if (BANNED.test(f)) problems.push(`font file ${f}`)
  for (const f of files.filter((x) => /\.(css|js|html)$/i.test(x))) {
    const t = readFileSync(f, 'utf8')
    // @font-face blocks naming or pointing at a banned family
    for (const m of t.matchAll(/@font-face\s*\{[^}]*\}/gi)) if (BANNED.test(m[0])) problems.push(`${relative(dir, f)}: ${m[0].slice(0, 120)}`)
    // any url(...) to a banned font file
    for (const m of t.matchAll(/url\(\s*['"]?([^'")]+)['"]?\s*\)/gi)) if (BANNED.test(m[1]) && FONT_FILE.test(m[1])) problems.push(`${relative(dir, f)}: url(${m[1]})`)
    // a font-family stack that still names a banned family: nothing is shipped, but a copy installed on the
    // visitor's machine would be used. Reported as a warning (the fix is var(--font-logo) in the owning file).
    for (const m of t.matchAll(/font-?family\s*[:=]\s*["']?([^;}"']+)/gi)) if (BANNED.test(m[1])) warnings.push(`${relative(dir, f)}: font-family ${m[1].slice(0, 60)}`)
  }
  const families = [...new Set(fonts.map((f) => f.split('/').pop().replace(/-[A-Za-z0-9_-]{8}\.(\w+)$/, '.$1')))]
  console.log(`${dir}: ${fonts.length} font files -> ${families.join(', ') || '(none)'}`)
  for (const w of [...new Set(warnings)]) console.log(`  warn (name only, no file shipped) ${w}`)
  if (problems.length) { bad++; for (const p of problems) console.log(`  BANNED ${p}`) } else console.log('  OK: no Polin / Bingo font file, @font-face or url()')
}
process.exit(bad ? 1 : 0)
