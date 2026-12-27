/** Regression: a busy button took the keyboard and sent again; a button with a link dropped its onClick. */
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { Btn } from '../src/components/ui/kit'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

it('a busy button does nothing, a link button keeps its onClick', () => {
  const press = vi.fn(), submit = vi.fn(), follow = vi.fn()
  const host = document.createElement('div'); document.body.append(host); const root = createRoot(host)
  act(() => root.render(<form onSubmit={(e) => { e.preventDefault(); submit() }}><Btn busy type="submit" onClick={press}>א</Btn><Btn href="#x" onClick={follow}>ב</Btn></form>))
  act(() => { host.querySelector('button')!.click(); host.querySelector('a')!.click() })
  expect(press).not.toHaveBeenCalled(); expect(submit).not.toHaveBeenCalled(); expect(follow).toHaveBeenCalledTimes(1)
  act(() => root.unmount()); host.remove()
})
