import { describe, expect, it } from 'vitest'
import { watchBlocked } from '../src/lib/blocked'

const load = (w: number, h: number) => {
  const i = document.createElement('img')
  Object.defineProperty(i, 'naturalWidth', { value: w }); Object.defineProperty(i, 'naturalHeight', { value: h })
  document.body.append(i); i.dispatchEvent(new Event('load'))
  return i.hasAttribute('data-blocked')
}

describe('filtered internet', () => {
  it('a picture replaced by one empty pixel steps aside, a real one stays', () => {
    watchBlocked()
    expect(load(1, 1)).toBe(true)
    expect(load(946, 594)).toBe(false)
    expect(load(0, 0)).toBe(false) // an svg without a size
  })
})
