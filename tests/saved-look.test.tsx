// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { keepLook, useSavedLook } from '../src/lib/savedLook'

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true
function renderHook<T>(hook: () => T) {
  const result = {} as { current: T }, root = createRoot(document.createElement('div'))
  function Probe() { result.current = hook(); return null }
  act(() => root.render(<Probe />))
  return { result }
}
beforeEach(() => { localStorage.clear(); vi.useFakeTimers() })
afterEach(() => vi.useRealTimers())

test('whoever saved sees the new look at once, and after a few minutes the shared page speaks for itself', () => {
  keepLook('a', { template: 'happy' })
  const { result } = renderHook(() => useSavedLook<{ template: string }>('a'))
  expect(result.current).toEqual({ template: 'happy' })
  act(() => { vi.advanceTimersByTime(4 * 60_000 + 10) })
  expect(result.current).toBeNull()
  expect(renderHook(() => useSavedLook('a')).result.current).toBeNull()
})
test('another campaign, a broken value and a future time change nothing', () => {
  keepLook('a', { template: 'happy' })
  expect(renderHook(() => useSavedLook('b')).result.current).toBeNull()
  localStorage.setItem('gm:saved-look:c', '{x'); localStorage.setItem('gm:saved-look:d', JSON.stringify({ at: Date.now() + 9e9, look: { template: 'x' } }))
  expect(renderHook(() => useSavedLook('c')).result.current).toBeNull()
  expect(renderHook(() => useSavedLook('d')).result.current).toBeNull()
})
test('a page that is already open in another tab follows the save', () => {
  const { result } = renderHook(() => useSavedLook<{ template: string }>('a'))
  act(() => { keepLook('a', { template: 'night' }); window.dispatchEvent(new StorageEvent('storage', { key: 'gm:saved-look:a' })) })
  expect(result.current).toEqual({ template: 'night' })
})
