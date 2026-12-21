import { describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { clearance, useFocusAboveBar } from '../src/lib/focusAboveBar'

const box = (top: number, bottom: number, left = 0, right = 390) => ({ top, bottom, left, right, width: right - left, height: bottom - top })
const BAR = box(770, 844)

describe('clearance: how far to scroll so focus clears a bottom bar', () => {
  it('scrolls an element that sits behind the bar until it is above it', () => {
    expect(clearance(box(780, 808), BAR)).toBe(808 + 12 - 770)
  })
  it('scrolls an element that late content pushed below the screen', () => {
    expect(clearance(box(860, 888), BAR)).toBe(888 + 12 - 770)
  })
  it('leaves alone an element above the bar, a hidden bar, a bar beside the element, and a zero-size element', () => {
    expect(clearance(box(600, 628), BAR)).toBe(0)
    expect(clearance(box(780, 808), box(0, 0, 0, 0))).toBe(0)
    expect(clearance(box(780, 808, 0, 200), box(770, 844, 1200, 1420))).toBe(0)
    expect(clearance(box(780, 780), BAR)).toBe(0)
  })
  it('never pushes the element under the sticky header', () => {
    expect(clearance(box(120, 900), BAR)).toBe(120 - 96)
  })
})

describe('useFocusAboveBar', () => {
  it('scrolls the page when a focused element lands behind the bar', async () => {
    function Page() {
      useFocusAboveBar('.bar')
      return <><button id="b">בונוס</button><nav className="bar">סרגל</nav></>
    }
    const container = document.body.appendChild(document.createElement('div'))
    const root = createRoot(container)
    await act(async () => { root.render(<Page />) })
    const btn = container.querySelector<HTMLElement>('#b')!
    const bar = container.querySelector<HTMLElement>('.bar')!
    btn.getBoundingClientRect = () => box(780, 808) as DOMRect
    bar.getBoundingClientRect = () => BAR as DOMRect
    const scrollBy = vi.spyOn(window, 'scrollBy').mockImplementation(() => {})
    vi.useFakeTimers()
    btn.focus()
    vi.advanceTimersByTime(400)
    vi.useRealTimers()
    expect(scrollBy).toHaveBeenCalledWith({ top: 50, behavior: 'auto' })
    act(() => root.unmount()); container.remove()
  })

  it('leaves a field inside an open sheet alone', async () => {
    function Page() {
      useFocusAboveBar('.bar')
      return <><div className="ui-modal"><input id="f" aria-label="שם" /></div><nav className="bar">סרגל</nav></>
    }
    const container = document.body.appendChild(document.createElement('div'))
    const root = createRoot(container)
    await act(async () => { root.render(<Page />) })
    const f = container.querySelector<HTMLElement>('#f')!
    f.getBoundingClientRect = () => box(780, 808) as DOMRect
    container.querySelector<HTMLElement>('.bar')!.getBoundingClientRect = () => BAR as DOMRect
    const scrollBy = vi.spyOn(window, 'scrollBy').mockImplementation(() => {})
    vi.useFakeTimers()
    f.focus()
    vi.advanceTimersByTime(1000)
    vi.useRealTimers()
    expect(scrollBy).not.toHaveBeenCalled()
    act(() => root.unmount()); container.remove()
  })
})
