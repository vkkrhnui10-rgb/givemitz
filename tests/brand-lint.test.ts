/**
 * ws-brand: snapshot-free guards that the phase-2 screens stay on the shared design system
 * (src/styles/tokens.css + src/styles/system.css + src/components/ui/kit.tsx). See docs/DESIGN_SYSTEM_HE.md.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const walk = (d: string): string[] => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : [p] })
const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '')
/** Removes every `@media print { ... }` block (balanced braces): print sheets may use plain greys. */
const noPrint = (s: string) => {
  let i: number
  while ((i = s.indexOf('@media print')) !== -1) {
    let j = s.indexOf('{', i), d = 0
    for (; j < s.length; j++) { if (s[j] === '{') d++; else if (s[j] === '}' && --d === 0) break }
    s = s.slice(0, i) + s.slice(j + 1)
  }
  return s
}

/** Phase-2 screens. src/features/boxes (the box renderer) is owned by another worker and is not listed. */
const P2_DIRS = ['src/features/glue', 'src/features/mcp', 'src/features/ops', 'src/features/participant', 'src/features/schools', 'src/features/shop', 'src/features/commerce', 'src/features/live', 'src/pages/account', 'src/pages/control/admin', 'src/pages/generator']
const P2_FILES = ['src/pages/launch/AudiencePage.tsx', 'src/pages/launch/audience.css', 'src/pages/dashboard/parts/RewardShop.tsx']
const files = [...P2_DIRS.flatMap((d) => walk(d)), ...P2_FILES]
const tsx = files.filter((f) => f.endsWith('.tsx'))
const css = files.filter((f) => f.endsWith('.css'))

/** Every opening <button ...> tag with its className (handles multi-line tags and JSX expressions). */
export function rawButtons(src: string) {
  const out: { line: number; cls: string }[] = []
  let i = 0
  while ((i = src.indexOf('<button', i)) !== -1) {
    if (!/[\s>]/.test(src[i + 7])) { i += 7; continue }
    let j = i + 7, depth = 0, q: string | null = null
    for (; j < src.length; j++) {
      const c = src[j]
      if (q) { if (c === q && src[j - 1] !== '\\') q = null; continue }
      if (c === '"' || c === "'" || c === '`') { q = c; continue }
      if (c === '{') depth++
      else if (c === '}') depth--
      else if (c === '>' && depth === 0) break
    }
    const tag = src.slice(i, j + 1)
    const m = /className=(?:"([^"]*)"|\{`([^`]*)`\}|\{([^}]*)\})/.exec(tag)
    out.push({ line: src.slice(0, i).split('\n').length, cls: m ? (m[1] ?? m[2] ?? m[3]) : '' })
    i = j
  }
  return out
}

/** Shared button-like classes (system.css). */
const SHARED = /\bui-(btn|icon-btn|link|chip|tile|opt|tab)\b/
/** Domain controls with their own large touch target and state visuals (all on tokens). */
const DOMAIN_ALLOWED: Record<string, string> = {
  sch__mark: 'teacher roster row: one tap = present, 64px target with a tick',
  sch__task: 'teacher task picker: two-line radio chip in a horizontal scroller',
  sch__gift: 'teacher bonus button beside each roster row',
}

describe('phase-2 screens use the shared components', () => {
  it('the guard finds buttons (self-check)', () => {
    expect(rawButtons('<button type="button" onClick={() => a > b}>x</button>\n<button className="ui-btn ui-btn--sm">y</button>')).toEqual([{ line: 1, cls: '' }, { line: 2, cls: 'ui-btn ui-btn--sm' }])
    expect(tsx.length).toBeGreaterThan(30)
    expect(noPrint('a{color:red}@media print{ .x{color:#999} .y{b:1} }b{c:#fff}')).toBe('a{color:red}b{c:#fff}')
  })
  it('no raw <button> without a shared ui- class (Btn/IconBtn/Seg/SubTabs from the kit, or ui-link / ui-chip / ui-tile)', () => {
    const bad: string[] = []
    for (const f of tsx) for (const b of rawButtons(readFileSync(f, 'utf8'))) {
      if (SHARED.test(b.cls)) continue
      const domain = Object.keys(DOMAIN_ALLOWED).find((k) => b.cls.split(/[\s$`{]+/).includes(k))
      if (!domain) bad.push(`${f}:${b.line} class="${b.cls}"`)
    }
    expect(bad).toEqual([])
  })
  it('every phase-2 page title sits in the shared page head (.ui-page-head), like the dashboard title', () => {
    // AudiencePage is a marketing page (h-display hero); ReportView is the printable report (h1 in the downloaded file).
    const skip = new Set(['src/pages/launch/AudiencePage.tsx', 'src/features/ops/ReportView.tsx'])
    const bad = tsx.filter((f) => !skip.has(f)).filter((f) => { const s = readFileSync(f, 'utf8'); return /<h1[\s>]/.test(s) && !s.includes('ui-page-head') && !/<StateScreen/.test(s.slice(s.indexOf('<h1') - 400, s.indexOf('<h1'))) })
    expect(bad).toEqual([])
  })
})

describe('phase-2 CSS stays on the tokens', () => {
  const ALLOWED_HEX = [/--wa-bubble: #dcf8c6; --wa-chat: #ece5dd;/] // the WhatsApp preview's own chat colours
  it('no raw hex colours (use tokens.css)', () => {
    const bad: string[] = []
    for (const f of css) {
      let s = noPrint(strip(readFileSync(f, 'utf8')))
      for (const a of ALLOWED_HEX) s = s.replace(a, '')
      for (const m of s.matchAll(/#[0-9a-fA-F]{3,8}\b/g)) bad.push(`${f}: ${m[0]}`)
    }
    expect(bad).toEqual([])
  })
  it('no fallbacks to tokens that do not exist (--surface, --surface-2, --fs-md were generic placeholders)', () => {
    const bad = css.flatMap((f) => [...strip(readFileSync(f, 'utf8')).matchAll(/var\(--(surface|surface-2|fs-md)\b/g)].map((m) => `${f}: ${m[0]}`))
    expect(bad).toEqual([])
  })
  it('weights come from the weight scale and families from the font tokens', () => {
    const bad: string[] = []
    for (const f of css) {
      const s = strip(readFileSync(f, 'utf8'))
      for (const m of s.matchAll(/font-weight:\s*(\d+)/g)) bad.push(`${f}: font-weight ${m[1]}`)
      for (const m of s.matchAll(/font-family:\s*([^;}]+)/g)) if (!/^var\(--font-(sans|num|logo)\)$/.test(m[1].trim()) && m[1].trim() !== 'inherit') bad.push(`${f}: font-family ${m[1]}`)
    }
    expect(bad).toEqual([])
  })
  it('radii come from the radius scale (px radii only on tiny marks <= 4px)', () => {
    const bad: string[] = []
    for (const f of css) for (const m of strip(readFileSync(f, 'utf8')).matchAll(/border-radius:\s*([^;}]+)/g)) for (const px of m[1].matchAll(/(\d+(?:\.\d+)?)px/g)) if (Number(px[1]) > 4) bad.push(`${f}: border-radius ${m[1].trim()}`)
    expect(bad).toEqual([])
  })
  it('the shared patterns exist in system.css', () => {
    const s = readFileSync('src/styles/system.css', 'utf8')
    for (const k of ['.ui-page-head', '.ui-page-head__sub', '.ui-link', '.ui-chip', '.ui-chips', '.ui-tile', '.ui-facts', '.ui-h3', '.ui-fine', '.ui-inset']) expect(s, k).toContain(`${k} {`)
  })
})
