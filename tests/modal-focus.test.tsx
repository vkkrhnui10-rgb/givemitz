/** Regression: a Modal whose parent passes a new onClose on every render (a ticking clock) must not pull focus back to the first field. */
import { act, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Modal } from '../src/components/ui/kit'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
let root: Root | null = null
afterEach(() => { act(() => root?.unmount()); document.body.innerHTML = ''; root = null })

let tick: () => void = () => {}
function Host({ close }: { close: () => void }) {
  const [n, setN] = useState(0)
  tick = () => setN((x) => x + 1)
  return <Modal open onClose={() => close()} title={`שעון ${n}`}><input aria-label="ראשון" /><input aria-label="שני" /></Modal>
}

describe('Modal focus', () => {
  it('keeps focus in the second field across re-renders with a new onClose, and Escape still closes', async () => {
    vi.useFakeTimers()
    const close = vi.fn()
    const host = document.createElement('div'); document.body.append(host); root = createRoot(host)
    await act(async () => { root!.render(<Host close={close} />) })
    await act(async () => { vi.advanceTimersByTime(100) })
    const second = document.querySelector<HTMLInputElement>('input[aria-label="שני"]')!
    second.focus()
    for (let i = 0; i < 3; i++) { await act(async () => { tick() }); await act(async () => { vi.advanceTimersByTime(1000) }) }
    expect(document.activeElement).toBe(second)
    await act(async () => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })) })
    expect(close).toHaveBeenCalledTimes(1)
    vi.useRealTimers()
  })

  it('puts the first focus inside, but never takes it from a field the person already chose', async () => {
    vi.useFakeTimers()
    const show = async () => { const host = document.createElement('div'); document.body.append(host); root = createRoot(host); await act(async () => { root!.render(<Host close={() => {}} />) }) }
    const field = (n: string) => document.querySelector<HTMLInputElement>(`input[aria-label="${n}"]`)!
    await show(); await act(async () => { vi.advanceTimersByTime(100) })
    expect(document.querySelector('[role="dialog"]')!.contains(document.activeElement)).toBe(true)
    act(() => root?.unmount()); document.body.innerHTML = ''
    await show(); field('שני').focus() // before the dialog's own timer
    await act(async () => { vi.advanceTimersByTime(100) })
    expect(document.activeElement).toBe(field('שני'))
    vi.useRealTimers()
  })
})
