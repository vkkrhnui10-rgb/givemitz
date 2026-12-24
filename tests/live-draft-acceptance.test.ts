// Staging acceptance (13.12.2026): a new live campaign is a DRAFT on the server, with no run and no participant limit yet.
import { describe, expect, it } from 'vitest'
import { campaignFromAdmin, stateFromServer } from '../src/api/live/mappers'

describe('live draft campaign (from the wizard)', () => {
  const rec = { id: 'eb41d073-4915-46ad-8f0c-785cdcbd81f1', name: 'בדיקה', slug: 'test-slug', status: 'DRAFT', plan_code: 'free', duration_hours: 24, created_at: '2026-12-13T14:23:20Z' }
  it('is a draft, not "ready" (the dashboard must still offer activation for it)', () => {
    expect(stateFromServer(rec.status)).toBe('draft')
  })
  it('shows the plan limit (10 for free) until the server reports a run limit', () => {
    const c = campaignFromAdmin(rec as never)
    expect(c.entitlement.maxParticipants).toBe(10)
    expect(c.entitlement.hours).toBe(72) // what the plan allows; the 24 hours that were planned stay in durationHours
    expect(c.durationHours).toBe(24)
  })
  it('uses the server limit once there is one', () => {
    const c = campaignFromAdmin({ ...rec, status: 'FREE_ACTIVE', entitlement: { participant_limit: 7, starts_at: '2026-12-13T15:00:00Z' } } as never)
    expect(c.entitlement.maxParticipants).toBe(7)
  })
})
