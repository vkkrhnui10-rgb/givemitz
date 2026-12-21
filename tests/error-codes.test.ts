import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { errorText } from '../src/lib/errors'
import { RejectedError, UnavailableError } from '../src/api/contracts'
import { moduleErrorText } from '../src/components/campaign/modules'

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => { const p = join(dir, f); return statSync(p).isDirectory() ? (f === 'vendor' ? [] : files(p)) : /\.tsx?$/.test(f) ? [p] : [] })
}

describe('every error code the app throws has its own Hebrew text', () => {
  it('no thrown Rejected/Unavailable code falls back to the generic message', () => {
    // Module files (R54 game modules, worker 2) show their errors through moduleErrorText, which adds the module codes
    // on top of errorText. Every other file is held to errorText alone. (Request W2-R3 moves these texts into errors.ts.)
    const MODULE_FILES = /[\\/](api[\\/](live[\\/])?modules\.ts|api[\\/]demoModules\.ts|api[\\/]routedModules\.ts|components[\\/]campaign[\\/]modules\.tsx|pages[\\/]dashboard[\\/]parts[\\/]TaskModules\.tsx)$/
    const all = files(join(__dirname, '../src')).map((f) => ({ f, src: readFileSync(f, 'utf8') }))
    const codes = all.flatMap(({ f, src }) => [...src.matchAll(/new (RejectedError|UnavailableError)\('([A-Z_]+)'\)/g)].map((m) => [m[1], m[2], MODULE_FILES.test(f)] as const))
    expect(codes.length).toBeGreaterThan(10)
    const generic = [errorText(new RejectedError('__none__')), errorText(new UnavailableError('__none__'))]
    const missing = codes.filter(([k, c, mod]) => { const e = k === 'RejectedError' ? new RejectedError(c) : new UnavailableError(c); return generic.includes(mod ? moduleErrorText(e) : errorText(e)) })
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

describe('finish 2 (M4, M6): new server codes have Hebrew text', () => {
  it('RUN_OVER and BOX_DAILY_LIMIT', () => {
    expect(errorText(new RejectedError('RUN_OVER'))).toContain('הקמפיין הסתיים')
    expect(errorText(new RejectedError('BOX_DAILY_LIMIT'))).toContain('20')
  })
})
