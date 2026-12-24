/**
 * F-1a-04: after a participant recovers their profile on another device, the old device's next report is refused by the
 * server (FORBIDDEN, its credential was rotated). The page used to show the organiser text "אין הרשאה לפעולה הזאת. רק בעלי
 * הקמפיין יכולים." (e2e-stack journey 3, CI log). The participant now gets a reason that says what happened and what to do.
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import type { Campaign, Report } from '../src/domain/app'
import { ForbiddenError, RejectedError } from '../src/api/contracts'
import { errorText, reasonText } from '../src/lib/errors'

const S = vi.hoisted(() => ({ mode: 'rejected' as 'rejected' | 'forbidden' | 'thrown-forbidden-code' }))
vi.mock('../src/api', async (orig) => {
  const real = await orig<typeof import('../src/api')>()
  const submit = async (r: Report): Promise<Report> => {
    if (S.mode === 'forbidden') throw new real.ForbiddenError()
    if (S.mode === 'thrown-forbidden-code') throw new real.RejectedError('FORBIDDEN')
    return { ...r, status: 'rejected', reason: 'FORBIDDEN' }
  }
  return { ...real, api: { ...real.api, reports: { ...real.api.reports, submit, forProfile: async () => [] }, profiles: { ...real.api.profiles, register: async (_c: string, p: unknown) => p } } }
})
const { useParticipant, PROFILE_GONE } = await import('../src/features/participant/useParticipant')

const camp = { id: 'demo-gone', slug: 'demo-gone', name: 'x', demo: true, tasks: [{ id: 't1', title: 'משימה', points: 10 }], groups: [] } as unknown as Campaign
let root: Root | null = null
let el: HTMLDivElement
beforeAll(() => { (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true })
afterEach(() => { act(() => root?.unmount()); root = null; el?.remove(); localStorage.clear() })
function mount() {
  const ref: { me: ReturnType<typeof useParticipant> | null } = { me: null }
  function H() { ref.me = useParticipant(camp); return null }
  el = document.createElement('div'); document.body.append(el)
  root = createRoot(el)
  act(() => root!.render(<H />))
  return ref
}
const said = errorText(new RejectedError(PROFILE_GONE))

describe('a report refused because the profile is no longer on this device', () => {
  it('has its own Hebrew text, not the organiser one', () => {
    expect(said).toContain('קוד השחזור')
    expect(said).not.toContain('בעלי הקמפיין')
    expect(errorText(new RejectedError('FORBIDDEN'))).toContain('בעלי הקמפיין') // the organiser text stays for organiser actions
  })
  it('server refusal (status rejected, FORBIDDEN) becomes the participant reason', async () => {
    S.mode = 'rejected'
    const ref = mount()
    await act(async () => { await ref.me!.createProfile('דנה') })
    let r: Report | null = null
    await act(async () => { r = await ref.me!.report('t1') })
    expect(r!.status).toBe('rejected')
    expect(r!.reason).toBe(PROFILE_GONE)
    expect(reasonText(r!.reason)).toBe(said)
  })
  it.each(['forbidden', 'thrown-forbidden-code'] as const)('a thrown refusal (%s) is final and says the same', async (mode) => {
    S.mode = mode
    const ref = mount()
    await act(async () => { await ref.me!.createProfile('נועם') })
    let r: Report | null = null
    await act(async () => { r = await ref.me!.report('t1') })
    expect(r!.status).toBe('failed')
    expect(r!.reason).toBe(said)
  })
})
void ForbiddenError
