// @vitest-environment jsdom
/** The inner tab of the dashboard lives in the address: a link opens it, a click updates it without a history step, "back" elsewhere resets. */
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, test } from 'vitest'
import { useSubTab } from '../src/pages/dashboard/useSubTab'

;(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true
let api: [string, (x: 'people' | 'groups') => void]
function Probe() { api = useSubTab('people', ['people', 'groups'] as const); return null }
const at = async (hash: string) => { location.hash = hash; const r = createRoot(document.createElement('div')); await act(async () => { r.render(<Probe />) }); return r }

test('a link opens the inner tab; an unknown one opens the first', async () => {
  let r = await at('#/dashboard/c1/people/groups'); expect(api[0]).toBe('groups'); await act(async () => r.unmount())
  r = await at('#/dashboard/c1/people?v=groups'); expect(api[0]).toBe('groups'); await act(async () => r.unmount())
  r = await at('#/dashboard/c1/people/nope'); expect(api[0]).toBe('people'); await act(async () => r.unmount())
})
test('a click keeps the address, without a step in the history', async () => {
  const r = await at('#/dashboard/c1/people'), n = history.length
  await act(async () => api[1]('groups'))
  expect([location.hash, history.length, api[0]]).toEqual(['#/dashboard/c1/people/groups', n, 'groups'])
  await act(async () => api[1]('people'))
  expect(location.hash).toBe('#/dashboard/c1/people')
  await act(async () => { api[1]('groups'); location.hash = '#/dashboard/c1/people'; window.dispatchEvent(new HashChangeEvent('hashchange')) })
  expect(api[0]).toBe('people')
  await act(async () => r.unmount())
})
