#!/usr/bin/env node
// The studio's extra fonts, backgrounds and drawings are not kept in this (public) repository. Before a build they are
// copied from the project's storage into public/studio-fonts/ and public/studio-art/, each one checked against its
// SHA-256 in src/domain/. A missing or changed file is skipped with a warning: the studio then does without it.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'

const root = `${(process.env.VITE_SUPABASE_URL || 'https://npzqmbtnmmdonupjpvlz.supabase.co').replace(/\/$/, '')}/storage/v1/object/public`
const sha = (b) => createHash('sha256').update(b).digest('hex')
const json = (p) => JSON.parse(readFileSync(p, 'utf8'))

async function bring(bucket, list) {
  mkdirSync(`public/${bucket}`, { recursive: true })
  let ok = 0
  await Promise.all(list.map(async (f) => {
    const to = `public/${bucket}/${f.file}`
    if (existsSync(to) && sha(readFileSync(to)) === f.sha256) { ok++; return }
    try {
      const r = await fetch(`${root}/${bucket}/${f.file}`, { signal: AbortSignal.timeout(20000) })
      const b = Buffer.from(await r.arrayBuffer())
      if (!r.ok || sha(b) !== f.sha256) throw Error(`HTTP ${r.status}`)
      writeFileSync(to, b); ok++
    } catch (e) { console.warn(`${bucket}: ${f.file} skipped (${e.message})`) }
  }))
  console.log(`${bucket}: ${ok}/${list.length} files ready`)
}

await bring('studio-fonts', json('src/domain/externalFonts.json'))
await bring('studio-art', json('src/domain/studioArt.json').flatMap((a) => [{ file: `${a.id}.webp`, sha256: a.sha256 }, { file: `${a.id}-t.webp`, sha256: a.thumb }]))
