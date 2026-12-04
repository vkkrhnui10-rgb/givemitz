/**
 * Group list import: a pasted column (also straight from Excel / Google Sheets) or a one-column CSV/TXT file.
 * Only names are imported — never people. First column only; header row, BOM and quotes are handled.
 */
export const MAX_GROUPS = 12
export const MAX_NAME = 20
const HEADERS = new Set(['name', 'group', 'groups', 'קבוצה', 'קבוצות', 'שם', 'שם קבוצה', 'שבט', 'כיתה'])

export interface ImportPreview { add: string[]; dup: string[]; long: string[]; over: string[] }

function firstCell(line: string): string {
  const s = line.trim()
  if (s.startsWith('"')) {
    const m = /^"((?:[^"]|"")*)"/.exec(s)
    return m ? m[1].replace(/""/g, '"') : s.slice(1)
  }
  return s.split(/[\t,;]/)[0]
}

export function previewGroups(source: string, existing: string[]): ImportPreview {
  const key = (x: string) => x.trim().replace(/\s+/g, ' ').toLowerCase()
  const seen = new Set(existing.map(key))
  const out: ImportPreview = { add: [], dup: [], long: [], over: [] }
  const lines = source.slice(0, 16000).replace(/^﻿/, '').split(/\r?\n/)
  lines.forEach((line, i) => {
    const name = firstCell(line).replace(/\s+/g, ' ').trim()
    if (!name || (i === 0 && HEADERS.has(name.toLowerCase()))) return
    if (name.length > MAX_NAME) { out.long.push(name); return }
    if (seen.has(key(name))) { out.dup.push(name); return }
    seen.add(key(name))
    if (existing.length + out.add.length >= MAX_GROUPS) { out.over.push(name); return }
    out.add.push(name)
  })
  return out
}
