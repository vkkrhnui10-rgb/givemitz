// Finish 3, part ד: no unreachable file and no exported name that nothing uses (scripts/check-dead-code.mjs, no dependency).
import { execFileSync } from 'node:child_process'
import { describe, expect, it } from 'vitest'

describe('dead code', () => {
  it('src has no unreachable file and no unused export', () => {
    let out = ''
    try { out = execFileSync(process.execPath, ['scripts/check-dead-code.mjs', '--json'], { encoding: 'utf8' }) } catch (e) { out = String((e as { stdout?: string }).stdout ?? '') }
    expect(JSON.parse(out)).toEqual({ unreachable: [], dead: [] })
  })
})
