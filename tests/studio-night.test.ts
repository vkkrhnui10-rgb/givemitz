/** The night set of flyer designs: valid in every size, with and without a number, and the headline told in two lines. */
import { describe, expect, it } from 'vitest'
import { makeDocument } from 'gm/studio/editor-model.mjs'
import { validatePro } from 'gm/studio/pro-model.mjs'
import { existsSync } from 'node:fs'
import type { FlyerDoc, ProDoc } from '../src/domain/studio'
import { compose } from '../src/pages/dashboard/studio/compose'
import { DESIGNS, applyDesign, isNight, picturesOf, reformat, withoutDesign } from '../src/pages/dashboard/studio/designs'
import { parted } from '../src/pages/dashboard/studio/proRender'

const PIC = 'data:image/png;base64,AAAA', night = DESIGNS.filter((x) => x.id.startsWith('n-'))
const start = (format: FlyerDoc['format'], value = true): ProDoc => compose(makeDocument({ type: 'achievement', title: 'מבצע', headline: 'הסניף סגור? פותחים מבצע', metrics: value ? [{ value: '1,240', label: 'נקודות' }] : [] }, { theme: 'youth', format }), { value, unit: value })

describe('the night set', () => {
  it('has its pictures in the repository', () => {
    expect(night.length).toBe(12)
    for (const x of night) for (const id of picturesOf(x)) for (const f of [id, `${id}-t`]) expect(existsSync(`public/studio-photos/${f}.webp`), f).toBe(true)
  })
  it.each(['square', 'portrait', 'story'] as const)('makes a valid flyer in every size: %s', (format) => {
    for (const x of night) for (const value of [true, false]) {
      const d = applyDesign(start(format, value), x, { value, unit: value }, [], () => PIC)
      expect(() => validatePro(d), x.id).not.toThrow()
      expect(isNight(d)).toBe(true)
      expect(d.scene.some((l) => l.id.startsWith('u-rd-') && l.kind === 'text' && l.binding === 'value')).toBe(false)
      expect(isNight(withoutDesign(d))).toBe(false)
    }
  })
  it('comes back the same from another size', () => {
    for (const x of night) {
      const d = applyDesign(start('square'), x, { value: true, unit: true }, [], () => PIC), back = reformat(reformat(d, 'story'), 'square')
      back.scene.forEach((l, i) => (['x', 'y', 'w', 'h'] as const).forEach((k) => expect(Math.abs(l[k] - d.scene[i][k]), `${x.id} ${l.id} ${k}`).toBeLessThan(0.002)))
    }
  })
  it('tells a headline in a quiet line and a loud one', () => {
    expect(parted('הסניף סגור? פותחים מבצע')).toEqual(['הסניף סגור?', 'פותחים מבצע'])
    expect(parted('שורה אחת\nשורה שנייה')).toEqual(['שורה אחת', 'שורה שנייה'])
    expect(parted('יוצאים לדרך!')).toEqual(['', 'יוצאים לדרך!'])
    expect(parted('מה עשינו היום')).toEqual(['', 'מה עשינו היום'])
  })
})
