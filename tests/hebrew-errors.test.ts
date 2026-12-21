// Finish 3, part ד: an error that reaches the user is Hebrew. A thrown message is shown only when it is one of our Hebrew texts;
// a browser's own English error (e.g. a picture it cannot decode) gets the Hebrew fallback instead.
import { readFileSync, readdirSync, statSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { hebrewOr } from '../src/lib/errors'

const walk = (d: string, out: string[] = []): string[] => { for (const n of readdirSync(d)) { const p = path.join(d, n); if (statSync(p).isDirectory()) { if (n !== 'vendor') walk(p, out) } else if (/\.tsx?$/.test(p)) out.push(p) } return out }

describe('Hebrew errors', () => {
  it('hebrewOr keeps our Hebrew texts and replaces anything else', () => {
    expect(hebrewOr(new Error('תמונה גדולה מדי'), 'x')).toBe('תמונה גדולה מדי')
    expect(hebrewOr(new Error('The source image cannot be decoded.'), 'לא הצלחנו לקרוא את התמונה')).toBe('לא הצלחנו לקרוא את התמונה')
    expect(hebrewOr(new DOMException('EncodingError'), 'נפל')).toBe('נפל')
    expect(hebrewOr('string', 'נפל')).toBe('נפל')
    expect(hebrewOr(new Error(''), 'נפל')).toBe('נפל')
  })
  it('no screen puts a raw error message into a toast or an error state', () => {
    const bad: string[] = []
    for (const f of walk(path.resolve(__dirname, '../src'))) {
      readFileSync(f, 'utf8').split('\n').forEach((l, i) => {
        // toast(e.message || ...) / setError(err.message) show whatever the browser or a library threw
        if (/(toast|setErr(or)?|announce)\(\s*\(?\w+(\s+as\s+Error)?\)?\.message\s*(\|\||\?\?|\))/.test(l)) bad.push(`${path.relative(process.cwd(), f)}:${i + 1}`)
      })
    }
    expect(bad).toEqual([])
  })
})
