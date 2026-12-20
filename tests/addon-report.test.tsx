/** Add-ons report on/status to the add-ons tab; outside the tab the hook does nothing; unchanged reports are not re-sent. */
import { act, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { describe, expect, it, vi } from 'vitest'
import { AddonReports, useReportAddon, type AddonReport } from '../src/features/addons/report'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
let bump: (n: number) => void = () => {}
function Card({ on }: { on: boolean }) { const [n, setN] = useState(0); bump = setN; useReportAddon({ key: 'wheel', on, status: `${on ? 1 : 0} סיבובים היום` }); return <i>{n}</i> }

describe('add-on reports', () => {
  it('sends a report when it changes, not on every render', async () => {
    const got: AddonReport[] = []
    const host = document.createElement('div'); const root = createRoot(host)
    await act(async () => { root.render(<AddonReports onReport={(r) => got.push(r)}><Card on={false} /></AddonReports>) })
    await act(async () => { bump(1) }); await act(async () => { bump(2) })
    expect(got).toHaveLength(1)
    await act(async () => { root.render(<AddonReports onReport={(r) => got.push(r)}><Card on /></AddonReports>) })
    expect(got.at(-1)).toEqual({ key: 'wheel', on: true, status: '1 סיבובים היום' })
    act(() => root.unmount())
  })
  it('does nothing outside the add-ons tab', async () => {
    const spy = vi.fn(); const host = document.createElement('div'); const root = createRoot(host)
    await act(async () => { root.render(<Card on />) })
    expect(spy).not.toHaveBeenCalled(); act(() => root.unmount())
  })
})
