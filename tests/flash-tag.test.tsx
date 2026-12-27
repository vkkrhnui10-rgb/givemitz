/** The flash countdown ticks by itself: the campaign page gives it a state once and does not draw again every second. */
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { FlashTag } from '../src/components/campaign/modules'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

it('counts down without a new state from the page', async () => {
  vi.useFakeTimers()
  const host = document.createElement('div'); const root = createRoot(host)
  await act(async () => { root.render(<FlashTag state={{ kind: 'open', left: 90_000, endsAt: Date.now() + 90_000 }} />) })
  expect(host.textContent).toContain('01:30')
  await act(async () => { vi.advanceTimersByTime(5000) })
  expect(host.textContent).toContain('01:25')
  act(() => root.unmount()); vi.useRealTimers()
})
