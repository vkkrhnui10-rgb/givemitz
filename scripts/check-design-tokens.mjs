#!/usr/bin/env node
/**
 * Design-token gate (docs/DESIGN_CONTRACT.md). Fails on:
 *   1. a hex colour outside src/styles/tokens.css and campaign theme templates (.tpl-* rules),
 *   2. a border-radius in px outside tokens.css and .tpl-* rules,
 *   3. a font-family that does not come from a token (var(--font-*), inherit),
 *   4. a raw <button> in TSX that styles itself with an inline style (outside src/components/ui).
 * Scope: every .css under src/ and inline style={{…}} objects in .tsx under src/.
 * Justified cases live in scripts/design-tokens-allow.json (path prefix + rule + reason).
 * Usage: node scripts/check-design-tokens.mjs [--report] [--all]
 *   --report  counts per file (including allowlisted files), exit 0
 *   --all     list every violation, not only the first 40
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const HEX = /#[0-9a-fA-F]{3,8}\b/g
const RADIUS_PX = /(^|[\s,(/])-?\d*\.?\d+px\b/
const TOKENS_FILE = 'src/styles/tokens.css'

function walk(dir, ext, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) walk(p, ext, out)
    else if (e.name.endsWith(ext)) out.push(p)
  }
  return out
}

/** Minimal CSS walker: yields { sel, prop, value, line } for every declaration (nested @media/@supports handled). */
export function declarations(css) {
  const out = []
  const stack = [] // selectors of open blocks
  let buf = '', line = 1, bufLine = 1, i = 0
  const n = css.length
  while (i < n) {
    const ch = css[i]
    if (ch === '/' && css[i + 1] === '*') { const j = css.indexOf('*/', i + 2); const end = j < 0 ? n : j + 2; line += (css.slice(i, end).match(/\n/g) || []).length; i = end; continue }
    if (ch === '"' || ch === "'") { const j = css.indexOf(ch, i + 1); const end = j < 0 ? n : j + 1; buf += css.slice(i, end); i = end; continue }
    if (ch === '\n') line++
    if (ch === '{') { stack.push(buf.trim()); buf = ''; bufLine = line; i++; continue }
    if (ch === ';' || ch === '}') {
      const d = buf.trim()
      if (d && stack.length) {
        const k = d.indexOf(':')
        if (k > 0) out.push({ sel: stack.filter((s) => !s.startsWith('@')).join(' ') || stack.join(' '), at: stack.filter((s) => s.startsWith('@')).join(' '), prop: d.slice(0, k).trim().toLowerCase(), value: d.slice(k + 1).trim(), line: bufLine })
      }
      buf = ''; bufLine = line
      if (ch === '}') stack.pop()
      i++; continue
    }
    if (!buf.trim()) bufLine = line
    buf += ch; i++
  }
  return out
}

/** A campaign theme template rule: every selector in the list belongs to a .tpl-* template. */
const isTheme = (sel) => sel.split(',').every((s) => /\.tpl-[\w-]+/.test(s))
const isKeyframeStep = (sel) => /^(from|to|\d+%)(\s*,\s*(from|to|\d+%))*$/.test(sel.split(' ').pop() || '')

export function scanCss(rel, text) {
  const v = []
  if (rel === TOKENS_FILE) return v
  for (const d of declarations(text)) {
    if (d.prop.startsWith('--') && d.sel.trim() === ':root' && rel === TOKENS_FILE) continue
    const theme = isTheme(d.sel)
    const hex = d.value.match(HEX)
    // mask-image / mask: alpha only (#000 = opaque), never a visible colour
    if (hex && !theme && !/^(-webkit-)?mask/.test(d.prop)) v.push({ file: rel, line: d.line, sel: d.sel, rule: 'hex', text: `${d.prop}: ${d.value}`.slice(0, 120) })
    // radius derived from the campaign theme radius (--tpl-r, set by the .tpl-* template) is part of the theme
    if (/^border(-[a-z-]+)?-radius$/.test(d.prop) && !theme && !/--tpl-r\b/.test(d.value) && RADIUS_PX.test(d.value.replace(/var\([^)]*\)/g, ''))) v.push({ file: rel, line: d.line, rule: 'radius-px', text: `${d.prop}: ${d.value}`.slice(0, 120) })
    if (d.prop === 'font-family' && !/^(var\(--font-[\w-]+(,\s*inherit)?\)|inherit)(\s*!important)?$/.test(d.value.trim())) v.push({ file: rel, line: d.line, rule: 'font-family', text: `${d.prop}: ${d.value}`.slice(0, 120) })
    if (d.prop === 'font' && /['"]|\bsans-serif\b|\bserif\b/.test(d.value) && !/var\(--font-/.test(d.value)) v.push({ file: rel, line: d.line, rule: 'font-family', text: `${d.prop}: ${d.value}`.slice(0, 120) })
    void isKeyframeStep
  }
  return v
}

/** Inline style objects in TSX: style={{ … }} (one level of braces). */
export function scanTsx(rel, text) {
  const v = []
  const re = /style=\{\{([^{}]*(?:\{[^{}]*\}[^{}]*)*)\}\}/g
  let m
  while ((m = re.exec(text))) {
    const body = m[1]
    const line = text.slice(0, m.index).split('\n').length
    const tagStart = text.lastIndexOf('<', m.index)
    const tag = text.slice(tagStart, m.index)
    if ((body.match(HEX) || []).length) v.push({ file: rel, line, rule: 'hex', text: body.trim().slice(0, 120) })
    if (/borderRadius:\s*['"`]?\d+(px)?['"`]?\s*[,}]?/.test(body) && !/borderRadius:\s*['"`]?0['"`]?\s*(,|$)/.test(body) && /borderRadius:\s*['"`]?\d/.test(body)) v.push({ file: rel, line, rule: 'radius-px', text: body.trim().slice(0, 120) })
    if (/fontFamily:/.test(body) && !/fontFamily:\s*['"`]var\(--font-[\w-]+\)['"`]/.test(body)) v.push({ file: rel, line, rule: 'font-family', text: body.trim().slice(0, 120) })
    if (/^<button\b/.test(tag) && !rel.startsWith('src/components/ui/') && /\b(background|color|border|borderRadius|padding|font\w*|boxShadow|height)\s*:/.test(body)) v.push({ file: rel, line, rule: 'raw-button', text: body.trim().slice(0, 120) })
  }
  return v
}

export function loadAllow() {
  const p = path.join(ROOT, 'scripts/design-tokens-allow.json')
  return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')).allow : []
}
const allowed = (allow, x) => allow.some((a) => x.file.startsWith(a.path) && (!a.rules || a.rules.includes(x.rule)) && (!a.match || `${x.sel ?? ''} ${x.text}`.includes(a.match)))

export function check({ root = ROOT } = {}) {
  const src = path.join(root, 'src')
  const all = []
  for (const f of walk(src, '.css')) { const rel = path.relative(root, f).split(path.sep).join('/'); all.push(...scanCss(rel, fs.readFileSync(f, 'utf8'))) }
  for (const f of walk(src, '.tsx')) { const rel = path.relative(root, f).split(path.sep).join('/'); all.push(...scanTsx(rel, fs.readFileSync(f, 'utf8'))) }
  const allow = loadAllow()
  const fails = all.filter((x) => !allowed(allow, x))
  const waived = all.filter((x) => allowed(allow, x))
  return { all, fails, waived, allow }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const r = check()
  if (process.argv.includes('--report')) {
    const per = {}
    for (const x of r.all) { per[x.file] ??= { hex: 0, 'radius-px': 0, 'font-family': 0, 'raw-button': 0 }; per[x.file][x.rule]++ }
    for (const [f, c] of Object.entries(per).sort((a, b) => Object.values(b[1]).reduce((s, n) => s + n, 0) - Object.values(a[1]).reduce((s, n) => s + n, 0))) console.log(`${String(c.hex).padStart(4)} hex ${String(c['radius-px']).padStart(3)} radius ${String(c['font-family']).padStart(2)} font ${String(c['raw-button']).padStart(2)} button  ${f}`)
    console.log(`total ${r.all.length} (allowlisted ${r.waived.length}, failing ${r.fails.length})`)
    process.exit(0)
  }
  const show = process.argv.includes('--all') ? r.fails : r.fails.slice(0, 40)
  for (const x of show) console.log(`${x.file}:${x.line} [${x.rule}] ${x.text}`)
  if (r.fails.length) { console.log(`design tokens: ${r.fails.length} violation(s) (${r.waived.length} allowlisted). See docs/DESIGN_CONTRACT.md.`); process.exit(1) }
  console.log(`design tokens: OK (0 violations; ${r.waived.length} allowlisted in ${new Set(r.waived.map((x) => x.file)).size} file(s), see scripts/design-tokens-allow.json)`)
}
