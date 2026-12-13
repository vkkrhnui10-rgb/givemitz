import { describe, expect, it } from 'vitest'
import { CUES } from '../src/features/boxes/sfxPlan'
import { rewardArtOf, REWARD_ART } from '../src/features/boxes/gift'

describe('gift v2 (reward screen, rare reward, sound)', () => {
  it('a rare reward lands with the biggest chime, bells and a sparkle tail; the count-up ticks climb the scale', () => {
    const r = CUES.rare().map((c) => c.name)
    expect(r).toEqual(expect.arrayContaining(['reveal3', 'sig-bells', 'sparkle']))
    const lo = CUES.tick(0)[0], hi = CUES.tick(1)[0]
    expect(hi.rate ?? 1).toBeGreaterThan(lo.rate ?? 1)
    expect(hi.rate).toBeCloseTo(2, 5) // one octave over the whole count
    expect(CUES.tick()[0].rate ?? 1).toBe(1)
  })
  it('each reward kind maps to one of the owner illustrations (reading and kind words keep the drawn medal)', () => {
    expect(rewardArtOf({ kind: 'points', amount: 5 })).toBe('coins')
    expect(rewardArtOf({ kind: 'prize', name: 'x' })).toBe('gift')
    expect(rewardArtOf({ kind: 'code', label: 'x', code: 'A' } as never)).toBe('discount-coupon')
    expect(rewardArtOf({ kind: 'badge', name: 'x', icon: '🌱' })).toBe('shield')
    expect(rewardArtOf({ kind: 'unlock_mission', missionId: 'm' } as never)).toBe('keys')
    expect(rewardArtOf({ kind: 'greeting', text: 'x' })).toBe('confetti')
    expect(rewardArtOf({ kind: 'content', title: 't', body: 'b' } as never)).toBeNull()
    for (const k of REWARD_ART) expect(k).not.toMatch(/ticket/) // no raffle-ticket art in a box for minors
  })
})
