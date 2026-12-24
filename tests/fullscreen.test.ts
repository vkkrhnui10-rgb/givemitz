import { describe, expect, it } from 'vitest'
import { canFullScreen } from '../src/lib/fullscreen'

/** Task 5 part 2: iPhone Safari has no page full screen, so the screens hide that button there instead of a dead button. */
describe('canFullScreen', () => {
  const el = (requestFullscreen?: () => Promise<void>) => ({ requestFullscreen }) as unknown as HTMLElement
  it('iPhone Safari: no fullscreenEnabled and no requestFullscreen', () => {
    expect(canFullScreen({ fullscreenEnabled: undefined as unknown as boolean, documentElement: el() })).toBe(false)
  })
  it('a page where full screen is blocked (fullscreenEnabled false, e.g. inside a frame without permission)', () => {
    expect(canFullScreen({ fullscreenEnabled: false, documentElement: el(async () => {}) })).toBe(false)
  })
  it('computers, Android and iPad', () => {
    expect(canFullScreen({ fullscreenEnabled: true, documentElement: el(async () => {}) })).toBe(true)
  })
  it('no document (server side)', () => { expect(canFullScreen(undefined)).toBe(false) })
})
