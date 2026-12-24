import { describe, expect, it } from 'vitest'
import { canEndNow } from '../src/pages/dashboard/tabs/Settings'

/** e2e-stack F-1b-05: "סיום הקמפיין עכשיו" was offered on a real campaign, and after typing the name it failed (no such server action). */
describe('ending a campaign early is offered only where it works', () => {
  it('demo campaigns and the demo build: yes', () => {
    expect(canEndNow({ demo: true }, 'live')).toBe(true)
    expect(canEndNow({ demo: false }, 'demo')).toBe(true)
  })
  it('a real campaign on the live build: no button (the row says when it ends)', () => {
    expect(canEndNow({ demo: false }, 'live')).toBe(false)
  })
})
