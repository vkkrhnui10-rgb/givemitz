/**
 * FINISH_REPORT P2: the home hero showed the real campaign page in an iframe on first paint, so the home screen downloaded
 * and ran the whole campaign page a second time. Now the phone shows the built-in picture of the page, and the real page
 * opens in the iframe only when the visitor asks for it.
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
  it('shows the picture of the campaign page and no iframe until the visitor asks', () => {
    host = document.createElement('div'); document.body.append(host)
    root = createRoot(host)
    act(() => root!.render(<Hero />))
    expect(host.querySelector('iframe')).toBeNull()
    expect(host.querySelector('.phone__scroll')).not.toBeNull()
    const open = [...host.querySelectorAll('button')].find((b) => b.textContent?.includes('לנסות את דף הקמפיין'))
    expect(open, 'a button opens the real page').toBeTruthy()
    act(() => open!.click())
    const frame = host.querySelector('iframe.phone__live') as HTMLIFrameElement | null
    expect(frame).not.toBeNull()
    expect(frame!.getAttribute('src')).toMatch(/#\/c\/demo$/)
    expect(frame!.title).toBe('דף קמפיין אמיתי, בדוגמה')
  })
})
