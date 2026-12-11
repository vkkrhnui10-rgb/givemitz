/**
 * Review finding (fix round): a server task that requires a photo must not be switchable to automatic approval in the
 * task editor when this build cannot edit photo settings (no 'private-proof'). The server would refuse the save
 * (proof_mode must go with MANUAL). jsdom only.
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { describe, expect, it, vi } from 'vitest'
import type { Campaign, Task } from '../src/domain/app'

let root: Root | null = null
const tick = (ms = 50) => act(() => new Promise((r) => setTimeout(r, ms)))
const CID = '00000000-0000-4000-8000-0000000000c1'
const task = (p: Partial<Task> = {}): Task => ({ id: '00000000-0000-4000-8000-0000000000a1', kind: 'custom', title: 'צילום', points: 10, repeat: 'daily', approval: 'manual', active: true, ...p })
const camp = (tasks: Task[]): Campaign => ({
  id: CID, slug: 'live-camp', name: 'קמפיין חי', orgKind: 'youth', template: 'branch', description: '', taskKinds: [], tasks, groups: [], competition: 'none',
  startsAt: new Date(Date.now() - 864e5).toISOString(), durationHours: 72, state: 'active', entitlement: { plan: 'free', maxParticipants: 0, hours: 72 },
  createdAt: '', demo: false, source: 'owner', privacy: 'hidden',
} as Campaign)

async function openEditor(t: Task) {
  const { Ctx } = await import('../src/pages/dashboard/ctx')
  const { ToastProvider } = await import('../src/components/ui/kit')
  const { TasksTab } = await import('../src/pages/dashboard/tabs/Tasks')
  const as = <T,>(data: T) => ({ data, loading: false, error: null, reload: () => {}, set: () => {} }) as any
  const ctx = { c: camp([t]), setC: () => {}, save: async () => {}, reports: as([]), snap: as(null), people: as([]), upgrade: () => {}, share: () => {}, go: vi.fn() } as any
  act(() => root?.unmount()); document.body.innerHTML = ''
  const host = document.createElement('div'); document.body.append(host); root = createRoot(host)
  await act(async () => { root!.render(<ToastProvider><Ctx.Provider value={ctx}><TasksTab /></Ctx.Provider></ToastProvider>) })
  await tick()
  const edit = [...document.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === `עריכת ${t.title}`)!
  expect(edit).toBeTruthy()
  await act(async () => { edit.click() }); await tick()
  return [...document.querySelectorAll('button, [role="radio"]')].some((b) => b.textContent?.trim() === 'אוטומטי')
}

describe('task editor: photo task stays on manual approval', () => {
  it('no "automatic" choice for a photo task when photo settings are not editable in this build', async () => {
    expect(await openEditor(task({ proof: 'required' }))).toBe(false)
    expect(await openEditor(task({ proof: 'optional' }))).toBe(false)
  })
  it('a task without a photo still offers automatic approval', async () => {
    expect(await openEditor(task())).toBe(true)
  })
})
