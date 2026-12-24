/**
 * משימה 5, חלק 3: תיקוני מקלדת שנמצאו בסריקת הנגישות בדפדפן (e2e/tests/30-a11y-deep.spec.ts, docs/A11Y_REPORT_HE.md).
 * jsdom: אירועים ופוקוס בלבד. המראה, הזום והניגודיות נבדקים בדפדפן.
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SkipLink } from '../src/components/ui/a11y'
import { ProfileMenu } from '../src/components/app/ProfileMenu'
import { ShirtEntrance } from '../src/pages/branches/ShirtEntrance'
import { parse } from '../src/lib/router'

let root: Root | null = null
let host: HTMLElement
const tick = () => act(() => new Promise((r) => setTimeout(r, 5)))
const key = (el: Element, k: string, shift = false) => el.dispatchEvent(new KeyboardEvent('keydown', { key: k, shiftKey: shift, bubbles: true, cancelable: true }))

beforeEach(() => {
  ;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true
  sessionStorage.clear()
  window.matchMedia = ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })) as any
  document.body.innerHTML = ''
  host = document.createElement('div'); document.body.append(host)
})
afterEach(() => { act(() => root?.unmount()); root = null; vi.useRealTimers() })

async function mount(node: React.ReactNode) {
  root = createRoot(host)
  await act(async () => { root!.render(node) })
  await tick()
}

describe('דילוג לתוכן', () => {
  it('קישור רגיל ל-#main היה פותח את דף הבית (לכן בדפי השיווק "דילוג לתוכן" שלח לדף הבית)', () => {
    expect(parse('#main')).toEqual({ name: 'home' })
  })
  it('מעביר את הפוקוס לתוכן בלי לשנות את הכתובת, גם כשל-main אין id', async () => {
    window.location.hash = '#/pricing'
    await mount(<><SkipLink /><main><h1>מחירים</h1></main></>)
    const a = host.querySelector<HTMLAnchorElement>('a.skip')!
    const ev = new MouseEvent('click', { bubbles: true, cancelable: true })
    a.dispatchEvent(ev)
    expect(ev.defaultPrevented).toBe(true) // הדפדפן לא עובר ל-#main, שהנתב היה פותח כדף הבית
    expect(window.location.hash).toBe('#/pricing')
    expect(document.activeElement).toBe(host.querySelector('main'))
  })
})

describe('תפריט הפרופיל', () => {
  it('רשימת קישורים רגילה (לא תפריט ARIA בלי חיצים), ו-Escape סוגר ומחזיר את הפוקוס לדמות', async () => {
    await mount(<ProfileMenu name="דנה" email="d@example.com" />)
    const det = host.querySelector('details')!
    expect(host.querySelector('[role="menu"],[role="menuitem"]')).toBeNull()
    det.open = true
    const link = host.querySelector<HTMLAnchorElement>('a[href="#/account"]')!
    link.focus()
    act(() => { key(link, 'Escape') })
    expect(det.open).toBe(false)
    expect(document.activeElement).toBe(host.querySelector('summary'))
  })
})

describe('פתיחת דף הסניפים (חולצה)', () => {
  it('חלון מודאלי: הפוקוס מתחיל ב"דילוג", Tab לא יוצא לדף שמאחור, ואין "כפתורים" בלי מקלדת', async () => {
    document.body.insertAdjacentHTML('beforeend', '<a id="behind" href="#/x">קישור בדף</a>')
    await mount(<ShirtEntrance />)
    const d = host.querySelector<HTMLElement>('.sh')!
    expect(d.getAttribute('role')).toBe('dialog')
    expect(d.getAttribute('aria-modal')).toBe('true')
    const skip = d.querySelector<HTMLButtonElement>('.sh__skip')!
    expect(document.activeElement).toBe(skip)
    // אין בתוך החלון אלמנט עם תפקיד שאי אפשר להגיע אליו במקלדת
    expect(d.querySelectorAll('[role="button"]').length).toBe(0)
    act(() => { key(skip, 'Tab') })
    expect(d.contains(document.activeElement)).toBe(true)
    act(() => { key(skip, 'Tab', true) })
    expect(d.contains(document.activeElement)).toBe(true)
    // Escape פותח את הדף (כמו "דילוג")
    act(() => { key(document.activeElement ?? document.body, 'Escape') })
    expect(sessionStorage.getItem('givemitz:shirt-seen')).toBe('1')
  })
})
