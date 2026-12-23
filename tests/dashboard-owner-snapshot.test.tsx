/**
 * F-1a: on a fresh load the owner dashboard asked for the public snapshot in the same moment as the campaign itself; the
 * live adapter finds the snapshot by the slug that the campaign read provides, so the first ask failed and was never
 * repeated: "נקודות מאושרות" stayed a skeleton after any refresh (e2e-stack journey 1, CI). The read now waits for the
 * campaign and repeats when its state changes (draft → active).
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import type { Snapshot } from '../src/domain/app'
import { useOwnerSnapshot } from '../src/pages/dashboard/ownerSnapshot'

let root: Root | null = null
let host: HTMLElement
beforeAll(() => { (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true })
afterEach(() => { act(() => root?.unmount()); root = null; host?.remove() })

describe('useOwnerSnapshot', () => {
  it('asks only once the campaign is here, and again when its state changes', async () => {
    const snap = { approvedPoints: 40 } as Snapshot
    const read = vi.fn(async () => snap)
    const seen: (number | undefined)[] = []
    function P({ c }: { c?: { state: string } }) { const s = useOwnerSnapshot(read, 'c1', c); seen.push(s.data?.approvedPoints); return null }
    host = document.createElement('div'); document.body.append(host)
    await act(async () => { root = createRoot(host); root.render(<P />) })
    expect(read).not.toHaveBeenCalled()
    await act(async () => { root!.render(<P c={{ state: 'draft' }} />) })
    expect(read).toHaveBeenCalledTimes(1)
    expect(seen.at(-1)).toBe(40)
    await act(async () => { root!.render(<P c={{ state: 'draft' }} />) })
    expect(read).toHaveBeenCalledTimes(1)
    await act(async () => { root!.render(<P c={{ state: 'active' }} />) })
    expect(read).toHaveBeenCalledTimes(2)
    expect(read).toHaveBeenCalledWith('c1')
  })
})
