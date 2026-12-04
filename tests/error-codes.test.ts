import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { errorText } from '../src/lib/errors'
import { RejectedError, UnavailableError } from '../src/api/contracts'

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => { const p = join(dir, f); return statSync(p).isDirectory() ? (f === 'vendor' ? [] : files(p)) : /\.tsx?$/.test(f) ? [p] : [] })
}

describe('every error code the app throws has its own Hebrew text', () => {
  it('no thrown Rejected/Unavailable code falls back to the generic message', () => {
    const src = files(join(__dirname, '../src')).map((f) => readFileSync(f, 'utf8')).join('\n')
    const codes = [...src.matchAll(/new (RejectedError|UnavailableError)\('([A-Z_]+)'\)/g)].map((m) => [m[1], m[2]] as const)
    expect(codes.length).toBeGreaterThan(10)
    const generic = [errorText(new RejectedError('__none__')), errorText(new UnavailableError('__none__'))]
    const missing = codes.filter(([k, c]) => generic.includes(errorText(k === 'RejectedError' ? new RejectedError(c) : new UnavailableError(c))))
    expect(missing).toEqual([])
  })
})

describe('report reasons', () => {
  it('server codes become Hebrew text; an organiser note stays as written', async () => {
    const { reasonText } = await import('../src/lib/errors')
    expect(reasonText('DAILY_LIMIT_REACHED')).toContain('מכסה היומית')
    expect(reasonText('לא רלוונטי לקמפיין')).toBe('לא רלוונטי לקמפיין')
    expect(reasonText(undefined)).toBeUndefined()
  })
})
