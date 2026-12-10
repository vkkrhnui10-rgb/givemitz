/** Shirt entrance (branches intro): touch, keyboard and reduced-motion behaviour. jsdom: events only, no visual check. */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import axe from 'axe-core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ShirtEntrance } from '../src/components/brand/ShirtEntrance'

let root: Root | null = null
let host: HTMLElement
const mm = (reduce: boolean) => { window.matchMedia = ((q: string) => ({ matches: reduce && /reduce/.test(q), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })) as any }

beforeEach(() => {
  ;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true
  sessionStorage.clear()
  window.location.hash = '#/branches'
  document.body.innerHTML = '<main id="main"><h1>דף</h1></main>'
  host = document.createElement('div'); document.body.prepend(host)
  mm(false)
})
afterEach(() => { act(() => root?.unmount()); root = null; vi.useRealTimers() })

async function mount() {
  root = createRoot(host)
  await act(async () => { root!.render(<ShirtEntrance />) })
  await act(() => new Promise((r) => setTimeout(r, 5)))
  return host.querySelector<HTMLElement>('.shirt')
}
const ptr = (el: Element, type: string, x: number, y: number) => {
  const E: any = (globalThis as any).PointerEvent ?? MouseEvent
  const ev = new E(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, pointerId: 1 })
  if (!('pointerId' in ev)) Object.defineProperty(ev, 'pointerId', { value: 1 })
  el.dispatchEvent(ev)
}

describe('ShirtEntrance', () => {
  it('is a labelled modal dialog, focus starts on the strings and stays inside; no axe violations', async () => {
    const d = (await mount())!
    expect(d.getAttribute('role')).toBe('dialog')
    expect(d.getAttribute('aria-modal')).toBe('true')
    expect(document.getElementById(d.getAttribute('aria-labelledby')!)?.textContent).toContain('משכו את החוטים')
    expect(document.activeElement?.getAttribute('aria-label')).toBe('פתיחה: משיכת החוטים')
    // one keyboard stop for the strings (not two) + the skip button
    expect(d.querySelectorAll('[tabindex="0"], button').length).toBe(2)
    const r = await axe.run(d, { rules: { 'color-contrast': { enabled: false } } })
    expect(r.violations.map((v) => v.id)).toEqual([])
  })
  it('keyboard: Enter on the strings opens it, then focus moves to <main>', async () => {
    const d = (await mount())!
    await act(async () => { document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })) })
    expect(d.classList.contains('is-open')).toBe(true)
    expect(sessionStorage.getItem('givemitz:shirt-seen')).toBe('1')
    await act(() => new Promise((r) => setTimeout(r, 1400)))
    expect(host.querySelector('.shirt')).toBeNull()
    expect(document.activeElement?.id).toBe('main')
  })
  it('keyboard: Escape opens it', async () => {
    const d = (await mount())!
    await act(async () => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })) })
    expect(d.classList.contains('is-open')).toBe(true)
  })
  it('touch: a tap anywhere opens it', async () => {
    const d = (await mount())!
    await act(async () => { ptr(d, 'pointerdown', 100, 100); ptr(d, 'pointerup', 102, 101) })
    expect(d.classList.contains('is-open')).toBe(true)
  })
  it('touch: a sideways swipe opens it like a jacket', async () => {
    const d = (await mount())!
    await act(async () => { ptr(d, 'pointerdown', 200, 300); ptr(d, 'pointermove', 120, 305) })
    expect(d.classList.contains('is-open')).toBe(true)
  })
  it('touch: pulling down far enough opens it; a short pull springs back', async () => {
    const d = (await mount())!
    await act(async () => { ptr(d, 'pointerdown', 200, 300); ptr(d, 'pointermove', 200, 340); ptr(d, 'pointerup', 200, 340) })
    expect(d.classList.contains('is-open')).toBe(false)
    await act(async () => { ptr(d, 'pointerdown', 200, 300); ptr(d, 'pointermove', 200, 300 + 0.8 * 120) })
    expect(d.classList.contains('is-open')).toBe(true)
  })
  it('skip button opens it', async () => {
    const d = (await mount())!
    await act(async () => { d.querySelector<HTMLButtonElement>('.shirt__skip')!.click() })
    expect(d.classList.contains('is-open')).toBe(true)
  })
  it('is not shown at all under prefers-reduced-motion, or once seen in this session', async () => {
    mm(true)
    expect(await mount()).toBeNull()
    act(() => root?.unmount()); root = null
    mm(false); sessionStorage.setItem('givemitz:shirt-seen', '1')
    expect(await mount()).toBeNull()
  })
})
