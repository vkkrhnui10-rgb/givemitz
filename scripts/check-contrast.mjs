#!/usr/bin/env node
// ws-infra (package 6): static colour-contrast check of the phase-2 stylesheets (jsdom has no layout, so axe cannot).
// For every CSS rule that sets BOTH a text colour and a solid background (hex, or a var() resolvable from tokens.css),
// computes the WCAG 2.x contrast ratio and fails under 4.5:1 (3:1 when the same rule makes the text large:
// font-size >= 24px, or >= 18.66px with font-weight >= 700). Rules whose text sits on the page or a white card
// (colour only) are checked against white. Gradients, rgba(), color-mix() and currentColor are skipped (listed).
// Usage: node scripts/check-contrast.mjs [css files...]   (default: the phase-2 feature stylesheets)
import { readFileSync } from 'node:fs'

const FILES = process.argv.slice(2).length ? process.argv.slice(2) : [
  'src/features/boxes/boxes.css', 'src/features/ops/ops.css', 'src/features/participant/participant.css',
  'src/pages/account/purchases.css', 'src/pages/account/account.css', 'src/pages/generator/generator.css',
  // ws-brand: the restyled phase-2 sheets and the shared patterns
  'src/features/glue/glue.css', 'src/features/mcp/mcp.css', 'src/features/schools/schools.css', 'src/pages/control/admin/admin.css', 'src/pages/launch/audience.css',
]
/** Rules whose background comes from an ancestor (checked by hand, with the ratio on that background). */
const CONTEXT = {
  '.bx-tier--1': ['#403459', 'tier label on the dark opener: lightest stop #2b1d4a under its rgba(255,255,255,.1) pill = #403459'],
  '.bx-tier--2': ['#403459', 'tier label on the dark opener: lightest stop #2b1d4a under its rgba(255,255,255,.1) pill = #403459'],
  '.bx-rc__big': ['#150e27', 'box reveal card on the dark opener (radial #3b2a64 to #150e27)'],
  "[data-phase='ready'] .bx-op__title": ['#3b2a64', 'gold title on the dark opener stage (lightest radial stop)'],
  '.bx-rc.is-spot b': ['#3b2a64', 'spotlight prize text is transparent-card text over the dark opener (lightest radial stop)'],
  '.bx-rc.is-spot .bx-rc__big': ['#3b2a64', 'spotlight number over the dark opener (lightest radial stop)'],
  '.bx-ed__preview .ui-btn': ['#3b2a64', 'button on the dark box preview (radial #3b2a64 to #150e27), lightest stop'],
}
const tokens = {}
for (const m of readFileSync('src/styles/tokens.css', 'utf8').matchAll(/--([\w-]+):\s*([^;]+);/g)) tokens[m[1]] = m[2].trim()
const resolve = (v, depth = 0) => {
  v = v.replace(/!important/, '').trim()
  const m = /^var\(--([\w-]+)(?:,\s*([^)]+))?\)$/.exec(v)
  if (m) return depth > 5 ? null : resolve(tokens[m[1]] ?? m[2] ?? '', depth + 1)
  if (/^#[0-9a-f]{3}([0-9a-f]{3})?$/i.test(v)) return v.length === 4 ? '#' + [...v.slice(1)].map((c) => c + c).join('') : v.toLowerCase()
  if (v === 'white' || v === '#fff') return '#ffffff'
  return null
}
const lum = (hex) => { const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2] }
export const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05) }

export function check(files = FILES) {
  const fails = [], skipped = [], checked = []
  for (const f of files) {
    const css = readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
    for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const sel = m[1].trim(), body = m[2]
      if (sel.startsWith('@') || /::?(placeholder|selection)|:disabled|\[disabled\]|\[aria-disabled/.test(sel)) continue
      const prop = (name) => { const r = new RegExp(`(?:^|;)\\s*${name}\\s*:\\s*([^;]+)`).exec(body); return r ? r[1].trim() : null }
      const fg = prop('color'); if (!fg) continue
      const bgRaw = prop('background-color') ?? prop('background')
      const fgc = resolve(fg), bgc = CONTEXT[sel]?.[0] ?? (bgRaw ? resolve(bgRaw) : '#ffffff')
      if (!fgc || !bgc) { skipped.push(`${f} ${sel} {color:${fg}${bgRaw ? `; background:${bgRaw}` : ''}}`); continue }
      const size = parseFloat(prop('font-size') ?? '0'), weight = parseInt(prop('font-weight') ?? '400', 10)
      const large = size >= 24 || (size >= 18.66 && weight >= 700)
      // an icon (svg) is a graphical object: 3:1 (WCAG 1.4.11)
      const r = ratio(fgc, bgc), need = large || /\bsvg\b/.test(sel) ? 3 : 4.5
      checked.push({ f, sel, r })
      if (r < need) fails.push(`${f} ${sel}: ${fg} on ${bgRaw ?? 'white'} = ${r.toFixed(2)}:1 (needs ${need}:1)`)
    }
  }
  return { fails, skipped, checked }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { fails, skipped, checked } = check()
  console.log(`contrast: ${checked.length} rules checked, ${skipped.length} skipped (not a solid colour), ${fails.length} below AA`)
  for (const x of fails) console.log('  FAIL ' + x)
  process.exit(fails.length ? 1 : 0)
}
