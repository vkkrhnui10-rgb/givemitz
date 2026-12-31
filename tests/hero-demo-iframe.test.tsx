/**
 * FINISH_REPORT P2: the home hero showed the real campaign page in an iframe on first paint, so the home screen downloaded
 * and ran the whole campaign page a second time. Now a still picture stands first, and the
 * real page takes its place only after the home screen is up.
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { Hero } from '../src/pages/home/Hero'

let root: Root | null = null
let host: HTMLDivElement
beforeAll(() => {
  ;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true
  ;(globalThis as any).IntersectionObserver ??= class { observe() {} unobserve() {} disconnect() {} takeRecords() { return [] } }
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  window.matchMedia = ((q: string) => ({ matches: false, media: q, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false })) as any
  HTMLCanvasElement.prototype.getContext = (() => null) as any
})
afterEach(() => { act(() => root?.unmount()); root = null; host?.remove() })

describe('home hero phone', () => {
  it('shows the picture first and loads the campaign page only afterwards', () => {
    vi.useFakeTimers()
    host = document.createElement('div'); document.body.append(host)
    root = createRoot(host)
    act(() => root!.render(<Hero />))
    expect(host.querySelector('iframe')).toBeNull()
    expect(host.querySelector('.hp__img')).not.toBeNull()
    expect(host.querySelector('.phone__page')).toBeNull()
    act(() => { vi.advanceTimersByTime(4000) })
    expect(host.querySelector('.phone__page')).not.toBeNull()
    vi.useRealTimers()
  })
})
