/**
 * F-1a: the owner dashboard read reports/participants once; a manager coming back from WhatsApp saw "0 waiting" until a
 * manual refresh (e2e-stack run: dashboard showed 0 pending while the DB held the pending report). Coming back to the
 * tab or window now reads them again, at most once in the gap, and never while hidden.
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useBackRefresh } from '../src/pages/dashboard/backRefresh'

let root: Root | null = null
let host: HTMLElement
let hidden = false
function Probe({ fns }: { fns: (() => void)[] }) { useBackRefresh(fns, 30_000); return null }

describe('useBackRefresh', () => {
  beforeEach(() => {
    vi.useFakeTimers(); vi.setSystemTime(new Date('2026-12-23T20:00:00Z'))
    hidden = false
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden })
    host = document.createElement('div'); document.body.append(host)
  })
  afterEach(() => { act(() => root?.unmount()); root = null; host.remove(); vi.useRealTimers() })

  it('reloads on return after the gap, not while hidden, and not twice within the gap', () => {
    const a = vi.fn(), b = vi.fn()
    act(() => { root = createRoot(host); root.render(<Probe fns={[a, b]} />) })
    // right after load: a return does nothing (the data is fresh)
    window.dispatchEvent(new Event('focus'))
    expect(a).not.toHaveBeenCalled()
    // hidden for a while: nothing is read while hidden
    hidden = true; vi.advanceTimersByTime(60_000); document.dispatchEvent(new Event('visibilitychange'))
    expect(a).not.toHaveBeenCalled()
    // back: one round
    hidden = false; document.dispatchEvent(new Event('visibilitychange'))
    expect(a).toHaveBeenCalledTimes(1); expect(b).toHaveBeenCalledTimes(1)
    // focus right after (both events fire on return): no second round
    window.dispatchEvent(new Event('focus'))
    expect(a).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(31_000); window.dispatchEvent(new Event('focus'))
    expect(a).toHaveBeenCalledTimes(2)
  })
})
