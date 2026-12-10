/** Keyboard behaviour of shared pieces: skip link under the hash router, home menu Escape, tour focus trap. jsdom only. */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { SkipLink } from '../src/components/ui/a11y'
import { Header } from '../src/pages/home/Header'
import { Tour } from '../src/components/app/Tour'

let root: Root | null = null
let host: HTMLElement
beforeEach(() => {
  ;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true
  window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })) as any
  document.body.innerHTML = ''
  host = document.createElement('div'); document.body.append(host)
})
afterEach(() => { act(() => root?.unmount()); root = null })
const render = async (el: React.ReactElement) => { root = createRoot(host); await act(async () => { root!.render(el) }) }
const key = (k: string, shift = false) => act(async () => { document.dispatchEvent(new KeyboardEvent('keydown', { key: k, shiftKey: shift, bubbles: true })) })

describe('keyboard', () => {
  it('skip link focuses <main> without changing the route hash', async () => {
    window.location.hash = '#/branches'
    await render(<><SkipLink /><main id="main"><h1>x</h1></main></>)
    await act(async () => { host.querySelector<HTMLAnchorElement>('.skip')!.click() })
    expect(window.location.hash).toBe('#/branches')
    expect(document.activeElement?.id).toBe('main')
  })
  it('home menu: Escape closes it and returns focus to the menu button', async () => {
    await render(<Header />)
    const burger = host.querySelector<HTMLButtonElement>('.hdr__burger')!
    await act(async () => { burger.click() })
    expect(burger.getAttribute('aria-expanded')).toBe('true')
    host.querySelector<HTMLAnchorElement>('#mnav a')!.focus()
    await key('Escape')
    expect(burger.getAttribute('aria-expanded')).toBe('false')
    expect(document.activeElement).toBe(burger)
  })
  it('tour: focus starts on "next", Tab wraps inside the card, Escape closes and focus returns', async () => {
    const opener = document.createElement('button'); opener.textContent = 'open'; document.body.prepend(opener); opener.focus()
    const target = document.createElement('div'); target.dataset.tour = 'a'; document.body.append(target)
    target.getClientRects = () => [{}] as any
    target.scrollIntoView = () => {}
    let closed = 0
    await render(<Tour steps={[{ id: 'a', t: 'כותרת', d: 'הסבר' }, { id: 'a', t: 'שני', d: 'עוד' }]} onClose={() => { closed++ }} />)
    await act(() => new Promise((r) => setTimeout(r, 10)))
    const next = host.querySelector<HTMLButtonElement>('.tour__next')!
    expect(document.activeElement).toBe(next)
    const skip = host.querySelector<HTMLButtonElement>('.tour__skip')!
    skip.focus(); await key('Tab')
    expect(host.querySelector('.tour__pop')!.contains(document.activeElement)).toBe(true)
    await key('Escape')
    expect(closed).toBe(1)
    act(() => root?.unmount()); root = null
    expect(document.activeElement).toBe(opener)
  })
})
