/** The accessibility menu: what is kept, what is applied to the page, names of screens, and that every written size can grow. */
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import postcss from 'postcss'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { A11yMenu, OPEN_A11Y } from '../src/features/a11y/A11yMenu'
import { applyPrefs, NONE, parsePrefs, toggleFlag } from '../src/features/a11y/prefs'
import { titleOf } from '../src/features/a11y/titles'
import { textScale } from '../scripts/text-scale'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
describe('stored choices', () => {
  it('reads only what it knows', () => {
    expect(parsePrefs(null)).toEqual(NONE)
    expect(parsePrefs('{bad')).toEqual(NONE)
    expect(parsePrefs('{"text":9,"on":["links","x"]}')).toEqual({ text: 0, on: ['links'] })
  })
  it('one contrast at a time', () => {
    const p = toggleFlag(toggleFlag(NONE, 'contrast'), 'light')
    expect(p.on).toEqual(['light'])
    expect(toggleFlag(p, 'light').on).toEqual([])
  })
})
describe('sizes in the stylesheets', () => {
  const css = (s: string) => postcss([textScale()]).process(s, { from: undefined }).css
  it('grow with the choice; what follows its parent is left alone', () => {
    expect(css('a{font-size:16px}')).toContain('calc(16px * var(--ax-text, 1))')
    expect(css('a{font-size:clamp(30px, 4vw, 58px)}')).toContain('--ax-big')
    for (const v of ['1.2em', 'inherit', '90%', 'calc(1px * var(--ax-text, 1))']) expect(css(`a{font-size:${v}}`)).toBe(`a{font-size:${v}}`)
    expect(css('a{line-height:1.5}')).toBe('a{line-height:1.5}')
  })
})
it('every screen has its own name', () => {
  expect(titleOf({ name: 'home' }, 'X')).toBe('X')
  expect(titleOf({ name: 'dashboard', id: 'a', tab: 'people' } as never, 'X')).toBe('משתתפים וקבוצות · GiveMitz')
  expect(titleOf({ name: 'login' }, 'X')).toBe('התחברות · GiveMitz')
})
describe('the menu', () => {
  let box: HTMLDivElement, root: ReturnType<typeof createRoot>
  beforeEach(() => { localStorage.clear(); sessionStorage.clear(); box = document.body.appendChild(document.createElement('div')); root = createRoot(box); act(() => root.render(<A11yMenu />)) })
  afterEach(() => { act(() => root.unmount()); box.remove(); applyPrefs(NONE) })
  const btn = (n: string) => [...document.querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') ?? b.textContent) === n)!
  it('opens, applies, keeps and resets', () => {
    act(() => btn('תפריט נגישות').click())
    expect(document.querySelector('[role=dialog]')).toBeTruthy()
    act(() => btn('הגדלת הטקסט').click()); act(() => btn('ניגודיות כהה').click())
    const h = document.documentElement
    expect(h.style.getPropertyValue('--ax-text')).toBe('1.15'); expect(h.classList.contains('ax-contrast')).toBe(true)
    expect(JSON.parse(localStorage.getItem('givemitz:a11y')!)).toEqual({ text: 1, on: ['contrast'] })
    act(() => btn('איפוס כל ההתאמות').click())
    expect(h.classList.contains('ax-contrast')).toBe(false); expect(localStorage.getItem('givemitz:a11y')).toBeNull()
  })
  it('opens from the statement even when the button is hidden', () => {
    act(() => btn('תפריט נגישות').click()); act(() => btn('הסתרת הכפתור בביקור הזה').click())
    expect(btn('תפריט נגישות')).toBeUndefined()
    act(() => { window.dispatchEvent(new Event(OPEN_A11Y)) })
    expect(document.querySelector('[role=dialog]')).toBeTruthy()
  })
})
