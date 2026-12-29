#!/usr/bin/env node
// Font gate of every build output (ws-brand, owner's decision of Dec 2026: the brand faces ship).
// Fails (exit 1) when:
//   - the logo face is missing: no Bingo WOFF2 file, or no @font-face for 'Bingo' in the CSS (it is REQUIRED);
//   - a brand face ships unsubset (a raw Bingo/Polin .otf/.ttf/.woff instead of the WOFF2 subsets of scripts/brand-fonts.ts);
//   - any font file or @font-face belongs to a family that is not on the allowlist below.
// Allowed: Heebo (OFL, @fontsource-variable/heebo), Outfit (OFL, @fontsource/outfit), Bingo (logo, owner's decision,
// no licence on record in the repo), Polin (Hafontia trial, owner's decision; only when its files are present locally),
// and the flyer studio's OFL files in studio-fonts/ that have a licence text in studio-fonts/licenses/.
// Prints the families and the font bytes of each output, so the evidence shows what ships.
// Usage: node scripts/check-font-licence.mjs dist [dist-public ...]
import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs'
import { join, relative, basename } from 'node:path'

const FONT_FILE = /\.(otf|ttf|woff2?|eot)$/i
const BRAND = /^(bingo|polin)/i
const ALLOWED_FILE = /^(heebo|outfit|bingo-logo|polin-[a-z]+-(hebrew|latin))[\w.-]*\.woff2?$/i
const ALLOWED_FACE = /^(heebo( variable)?|outfit( variable)?|bingo|polin( condensed)?)$/i
const dirs = process.argv.slice(2)
if (!dirs.length) { console.error('usage: check-font-licence.mjs <outDir> [...]'); process.exit(2) }

const walk = (d) => readdirSync(d).flatMap((n) => {
  const p = join(d, n)
  return statSync(p).isDirectory() ? walk(p) : [p]
})
const kb = (n) => `${(n / 1024).toFixed(1)} KB`

let bad = 0
for (const dir of dirs) {
  if (!existsSync(dir)) { console.error(`${dir}: missing (build it first)`); bad++; continue }
  const files = walk(dir)
  const fonts = files.filter((f) => FONT_FILE.test(f))
  const problems = []
  const studioLicences = existsSync(join(dir, 'studio-fonts/licenses')) ? readdirSync(join(dir, 'studio-fonts/licenses')).join('\n').toLowerCase() : ''
  const bytes = { heebo: 0, bingo: 0, polin: 0, studio: 0, other: 0 }
  for (const f of fonts) {
    const rel = relative(dir, f).split('\\').join('/')
    const name = basename(f)
    const size = statSync(f).size
    if (rel.startsWith('studio-fonts/')) {
      const fam = name.replace(/\.\w+$/, '').toLowerCase()
      if (!/\.woff2$/i.test(name) || !(studioLicences.includes(fam) || (/^x-/.test(fam) && studioLicences.includes('external')))) problems.push(`studio font without a licence file: ${rel}`)
      bytes.studio += size
      continue
    }
    if (BRAND.test(name) && !/\.woff2$/i.test(name)) problems.push(`brand font shipped unsubset: ${rel} (use the WOFF2 subsets of scripts/brand-fonts.ts)`)
    else if (!ALLOWED_FILE.test(name)) problems.push(`font file of an unknown family: ${rel}`)
    const k = /^bingo/i.test(name) ? 'bingo' : /^polin/i.test(name) ? 'polin' : /^heebo/i.test(name) ? 'heebo' : 'other'
    bytes[k] += size
  }
  let bingoFace = false
  for (const f of files.filter((x) => /\.(css|js|html)$/i.test(x))) {
    const t = readFileSync(f, 'utf8')
    for (const m of t.matchAll(/@font-face\s*\{[^}]*\}/gi)) {
      const fam = /font-family:\s*['"]?([^;'"]+)['"]?/i.exec(m[0])?.[1]?.trim() ?? ''
      if (/^bingo$/i.test(fam) && /\.woff2/i.test(m[0])) bingoFace = true
      if (!ALLOWED_FACE.test(fam)) problems.push(`${relative(dir, f)}: @font-face of an unknown family "${fam}"`)
    }
  }
  if (!fonts.some((f) => /^bingo-logo[\w.-]*\.woff2$/i.test(basename(f)))) problems.push('logo face missing: no Bingo WOFF2 file (scripts/brand-fonts.ts)')
  if (!bingoFace) problems.push("logo face missing: no @font-face for 'Bingo' with a WOFF2 source")
  const families = [...new Set(fonts.map((f) => basename(f).replace(/\.[0-9a-f]{10}/, '').replace(/-[A-Za-z0-9_-]{8}\.(\w+)$/, '.$1')))]
  const total = Object.values(bytes).reduce((a, b) => a + b, 0)
  console.log(`${dir}: ${fonts.length} font files -> ${families.join(', ') || '(none)'}`)
  console.log(`  font bytes: Bingo ${kb(bytes.bingo)} · Polin ${bytes.polin ? kb(bytes.polin) : '0 (files missing, Heebo fallback)'} · Heebo ${kb(bytes.heebo)} · studio ${kb(bytes.studio)}${bytes.other ? ` · other ${kb(bytes.other)}` : ''} · total ${kb(total)}`)
  if (problems.length) { bad++; for (const p of problems) console.log(`  FAIL ${p}`) } else console.log(`  OK: Bingo logo face present${bytes.polin ? ', Polin subsets present' : ''}; only allowed families`)
}
process.exit(bad ? 1 : 0)
