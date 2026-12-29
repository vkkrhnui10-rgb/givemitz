#!/usr/bin/env node
// The studio's extra fonts are not kept in this (public) repository. Before a build they are copied from the project's
// storage into public/studio-fonts/, each one checked against the SHA-256 in src/domain/externalFonts.json.
// A missing or changed file is skipped with a warning: the studio then draws that face with its default font.
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'

const base = (process.env.FONTS_BASE_URL || `${(process.env.VITE_SUPABASE_URL || 'https://npzqmbtnmmdonupjpvlz.supabase.co').replace(/\/$/, '')}/storage/v1/object/public/studio-fonts`)
const sha = (b) => createHash('sha256').update(b).digest('hex')
const list = JSON.parse(readFileSync('src/domain/externalFonts.json', 'utf8'))
let ok = 0
await Promise.all(list.map(async (f) => {
  const to = `public/studio-fonts/${f.file}`
  if (existsSync(to) && sha(readFileSync(to)) === f.sha256) { ok++; return }
  try {
    const r = await fetch(`${base}/${f.file}`, { signal: AbortSignal.timeout(20000) })
    const b = Buffer.from(await r.arrayBuffer())
    if (!r.ok || sha(b) !== f.sha256) throw Error(`HTTP ${r.status}`)
    writeFileSync(to, b); ok++
  } catch (e) { console.warn(`fonts: ${f.file} skipped (${e.message})`) }
}))
console.log(`fonts: ${ok}/${list.length} extra faces ready`)
