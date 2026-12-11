// ws-fixes (phase 2 review round 1): client side of -04/-05 (demo hidden bonus tasks), -12 (transfer: blocked state, paused staff,
// past receipts through the live ops adapter). Server side: backend/unified/tests/p2_review_round1_pg17.sql.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { demoHiddenTaskIds, demoTaskUnlocked } from '../src/api/demoHiddenTasks'
import { createLiveOps } from '../src/api/live/ops'
import { COMPONENTS, reasonText } from '../src/api/generator'

const CID = 'c-demo-1'
const store = (v: unknown) => localStorage.setItem(`givemitz:demo:boxes:v1:${CID}`, JSON.stringify(v))

describe('demo hidden bonus tasks (as R56: only after the participant opened their own box)', () => {
  beforeEach(() => localStorage.clear())
  it('reads the hidden list and unlocks only for an OPENED box of the same participant', () => {
    expect(demoHiddenTaskIds(CID).size).toBe(0)
    const content = [{ kind: 'unlock_mission', missionId: 't-secret', title: '' }]
    store({ hidden: ['t-secret'], grants: [{ profileId: 'p1', state: 'sealed', content }, { profileId: 'p2', state: 'opened', content }] })
    expect([...demoHiddenTaskIds(CID)]).toEqual(['t-secret'])
    expect(demoTaskUnlocked(CID, 'p1', 't-secret')).toBe(false) // sealed
    expect(demoTaskUnlocked(CID, 'p2', 't-secret')).toBe(true)
    expect(demoTaskUnlocked(CID, 'p3', 't-secret')).toBe(false)
    localStorage.setItem(`givemitz:demo:boxes:v1:${CID}`, '{broken')
    expect(demoHiddenTaskIds(CID).size).toBe(0)
  })
  it('duplication offers task rules and explains every new skip reason in Hebrew', () => {
    expect(COMPONENTS.map((c) => c.id)).toContain('mission_rules')
    for (const r of ['hidden_bonus_task_needs_boxes', 'task_not_copied', 'codes_not_copied', 'invalid_in_copy', 'linked_item_not_copied', 'module_absent']) expect(reasonText(r)).not.toBe(r)
  })
})

describe('transfer (review P2-R1-12) through the live ops adapter', () => {
  const make = (impl: (a: string, b: any) => any) => {
    const campaign = vi.fn(async (_k: string, _c: string, a: string, b?: any) => impl(a, b))
    const account = vi.fn(async (_k: string, a: string, b?: any) => impl(a, b))
    return { campaign, account, ops: createLiveOps({ campaign, account, accepted: { analytics: true, automations: true, org: true }, uuid: () => 'u' }) }
  }
  it('status carries the blocking reason and the paused staff; decisions and receipts use the server shapes', async () => {
    const { campaign, account, ops } = make((a, b) => {
      if (a === 'ops-transfer' && b.op === 'status') return { transfer: { pending: null, blocked: 'PAID_NOT_ACTIVATED', paused_staff: [{ user_id: 'u1', role: 'guide', email: 'g@x.co' }, { bad: 1 }] } }
      if (a === 'ops-transfer' && b.op === 'past-receipts') return { transfer: { receipts: [{ order_id: 'o1', campaign_name: 'א', plan: 'regular', amount_agorot: 24900, state: 'VERIFIED', paid_at: '2026-12-01T10:00:00Z', transferred_at: '2026-12-05T10:00:00Z', provider_reference: 'r1' }] } }
      return { transfer: { campaign_id: 'c1', user_id: 'u1', decided: 'confirmed' } }
    })
    expect(await ops.org!.transferStatus('c1')).toEqual({ pending: null, blocked: 'PAID_NOT_ACTIVATED', pausedStaff: [{ userId: 'u1', role: 'guide', email: 'g@x.co' }] })
    await ops.org!.decideStaff('c1', 'u1', 'confirm'); await ops.org!.decideStaff('c1', 'u1', 'drop')
    expect(campaign.mock.calls.slice(-2).map((c) => [c[2], c[3]])).toEqual([['ops-transfer', { op: 'staff-confirm', user_id: 'u1' }], ['ops-transfer', { op: 'staff-drop', user_id: 'u1' }]])
    expect(await ops.org!.pastReceipts()).toEqual([{ orderId: 'o1', campaignName: 'א', plan: 'regular', amountAgorot: 24900, state: 'VERIFIED', paidAt: '2026-12-01T10:00:00Z', transferredAt: '2026-12-05T10:00:00Z', reference: 'r1' }])
    expect(account).toHaveBeenLastCalledWith('read', 'ops-transfer', { op: 'past-receipts' })
  })
  it('an unknown blocking value is ignored (never shown as a reason)', async () => {
    const { ops } = make(() => ({ transfer: { pending: null, blocked: 'SOMETHING' } }))
    expect((await ops.org!.transferStatus('c1')).blocked).toBeNull()
  })
})
