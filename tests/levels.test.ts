import { describe, expect, it } from 'vitest'
import { DEFAULT_LEVELS, LEVELS_MAX, normalizeLevels } from '../src/domain/app'

describe('normalizeLevels', () => {
  it('falls back to the defaults for missing or too-short ladders', () => {
    expect(normalizeLevels(undefined)).toBe(DEFAULT_LEVELS)
    expect(normalizeLevels([{ at: 0, name: 'רק אחת', icon: '' }])).toBe(DEFAULT_LEVELS)
  })
  it('sorts, drops duplicates and empty names, forces the first rank to 0, trims and caps', () => {
    const out = normalizeLevels([
      { at: 200, name: ' זהב ', icon: '🥇' }, { at: 20, name: 'התחלה', icon: '🌱' }, { at: 200, name: 'כפול', icon: '' }, { at: 90, name: '', icon: '' }, { at: 90, name: 'כסף', icon: '🥈' },
    ])
    expect(out.map((l) => l.name)).toEqual(['התחלה', 'כסף', 'זהב'])
    expect(out[0].at).toBe(0)
    const many = normalizeLevels(Array.from({ length: 20 }, (_, i) => ({ at: i * 10, name: `ד${i}`, icon: '' })))
    expect(many.length).toBeLessThanOrEqual(LEVELS_MAX)
  })
})
