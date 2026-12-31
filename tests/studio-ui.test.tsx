/** Smoke test: the studio tab renders in jsdom on the demo adapter, opens the editor and saves a flyer. */
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { describe, expect, it, vi } from 'vitest'
import { api } from '../src/api'
import { Ctx, type DashCtx } from '../src/pages/dashboard/ctx'
import { StudioTab } from '../src/pages/dashboard/studio/StudioTab'
import { ToastProvider } from '../src/components/ui/kit'

const tick = (ms = 700) => act(() => new Promise((r) => setTimeout(r, ms)))

describe('studio tab', () => {
  it('shows a ready flyer, edits it full screen, pins the campaign template and saves', async () => {
    ;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
    HTMLCanvasElement.prototype.getContext = (() => null) as never
    await api.auth.signInWithGoogle()
    const c = (await api.campaigns.get('demo'))!
    const async = <T,>(data: T) => ({ data, loading: false, error: null, reload: () => {}, set: () => {} }) as any
    const ctx = { c, setC: () => {}, save: async () => {}, reports: async([]), snap: async(null), people: async([{ profileId: 'p1', name: 'נועה', approvedPoints: 120, reports: 4 }]), upgrade: () => {}, share: () => {}, go: () => {} } as unknown as DashCtx
    const el = document.createElement('div'); document.body.append(el)
    const root = createRoot(el)
    await act(async () => { root.render(<ToastProvider><Ctx.Provider value={ctx}><StudioTab /></Ctx.Provider></ToastProvider>) })
    await tick(1500)
    expect(el.textContent).toContain('העיצובים שלי')
    // a ready flyer waits without asking anything
    expect(el.textContent).toContain('הפלייר שלכם מוכן')
    const btn = (root: ParentNode, text: string) => [...root.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.includes(text) || b.getAttribute('aria-label') === text)!
    const edit = btn(el.querySelector('.sd-auto__acts')!, 'עריכה')
    for (let i = 0; i < 20 && edit.disabled; i++) await tick(250)
    expect(edit.disabled).toBe(false)
    await act(async () => { edit.click() })
    await tick(1200)
    const cv = el.querySelector('.cv')!
    expect(cv).toBeTruthy()
    // tools: text shows the server numbers; templates and the AI designer give choices
    await act(async () => { btn(el.querySelector('.cv__bar')!, 'טקסט').click() }); await tick(200)
    expect(cv.textContent).toContain('מספרים מהקמפיין')
    await act(async () => { btn(el.querySelector('.cv__bar')!, 'תבניות').click() }); await tick(200)
    expect(cv.querySelectorAll('.cv-tpl').length).toBe(41)
    await act(async () => { cv.querySelectorAll<HTMLButtonElement>('.cv-tpl')[27].click() }); await tick(100)
    await act(async () => { btn(cv, 'לקבוע לקמפיין').click() }); await tick(900)
    expect((await api.studio.brand('demo')).version).toBe(1)
    await act(async () => { btn(el.querySelector('.cv__bar')!, 'מעצב AI').click() }); await tick(200)
    await act(async () => { btn(cv, 'יוקרתי ומכובד').click() }); await tick(200)
    expect(cv.querySelectorAll('.cv-tpl').length).toBe(6)
    expect(cv.textContent).toContain('בלי עלות')
    // add a heading and a sticker, pick a font: real layers on top of the template
    await act(async () => { btn(el.querySelector('.cv__bar')!, 'טקסט').click() }); await tick(100)
    await act(async () => { btn(cv, 'הוספת כותרת').click() }); await tick(100)
    expect(cv.querySelector('.cv__sel')).toBeTruthy()
    const ta = cv.querySelector<HTMLTextAreaElement>('textarea[aria-label="הטקסט"]')!
    expect(ta.value).toBe('כותרת')
    await act(async () => { btn(cv, 'ביטול הבחירה').click() }); await tick(50)
    await act(async () => { btn(el.querySelector('.cv__bar')!, 'אלמנטים').click() }); await tick(50)
    await act(async () => { btn(cv, 'מדבקה 🎉').click() }); await tick(50)
    await act(async () => { btn(cv, 'ביטול הבחירה').click() }); await tick(50)
    // a ready-made text design comes in as several layers, picked together
    await act(async () => { btn(el.querySelector('.cv__bar')!, 'טקסט').click() }); await tick(100)
    await act(async () => { btn(cv, 'הוספת תגית').click() }); await tick(100)
    expect(cv.querySelector('.cv__sel.is-group')).toBeTruthy()
    expect(cv.querySelectorAll('.cv__gm').length).toBe(2)
    await act(async () => { btn(el.querySelector('.cv__bar')!, 'יישור').click() }); await tick(50)
    expect(cv.querySelector('.cv__ph h2')?.textContent).toBe('2 רכיבים')
    await act(async () => { btn(cv, 'מרכז').click() }); await tick(50)
    // copy and paste with the keyboard: two more layers, picked
    const key = (code: string, o: KeyboardEventInit = {}) => act(async () => { cv.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, code, key: code.slice(3).toLowerCase(), ctrlKey: true, ...o })) })
    await key('KeyC'); await key('KeyV'); await tick(50)
    expect(cv.querySelectorAll('.cv__gm').length).toBe(2)
    await act(async () => { btn(cv, 'ביטול הבחירה').click() }); await tick(50)
    // a background blend, and a frame from the elements
    await act(async () => { btn(el.querySelector('.cv__bar')!, 'צבעים').click() }); await tick(50)
    await act(async () => { btn(cv, 'זוהר מהפינה').click() }); await tick(50)
    expect(cv.textContent).toContain('עוצמה')
    await act(async () => { btn(el.querySelector('.cv__bar')!, 'אלמנטים').click() }); await tick(50)
    await act(async () => { btn(cv, 'מסגרת').click() }); await tick(50)
    await act(async () => { btn(el.querySelector('.cv__bar')!, 'מילוי').click() }); await tick(50)
    expect(cv.querySelector<HTMLInputElement>('.cv-toggle input, [role="switch"]')).toBeTruthy()
    await act(async () => { btn(cv, 'ביטול הבחירה').click() }); await tick(50)
    await act(async () => { btn(el.querySelector('.cv__bar')!, 'גופנים').click() }); await tick(300)
    expect(cv.querySelectorAll('.cv-fonts li').length).toBeGreaterThan(40)
    await act(async () => { cv.querySelectorAll<HTMLButtonElement>('.cv-fonts button')[2].click() }); await tick(50)
    await act(async () => { cv.querySelector<HTMLButtonElement>('.cv__save')!.click() })
    await tick(1200)
    expect(cv.querySelector('.cv__name')?.textContent).toContain('נשמר')
    const list = await api.studio.list('demo')
    expect(list.length).toBe(1)
    const saved = (await api.studio.get('demo', list[0].id)).document
    expect(saved.schema).toBe(2)
    if (saved.schema === 2) {
      expect(saved.scene.filter((l) => l.id.startsWith('u-')).length).toBe(8)
      expect(saved.base.fontId).toMatch(/^[0-9a-f-]{36}$/)
    }
    await act(async () => { btn(cv, 'יציאה מהעורך').click() }); await tick(1500)
    expect(el.querySelector('.cv')).toBeFalsy()
    // the saved design shows as a card; a copy opens as a new, unsaved design
    expect(el.querySelectorAll('.sd-card').length).toBe(1)
    await act(async () => { btn(el, `עותק של ${list[0].name}`).click() }); await tick(800)
    expect(el.querySelector('.cv__name')?.textContent).toContain('עותק של')
    await act(async () => { btn(el, 'יציאה מהעורך').click() }); await tick(300)
    await act(async () => { btn(document.body, 'יציאה בלי שמירה').click() }); await tick(1500)
    expect(el.querySelector('.cv')).toBeFalsy()
    // message and certificate panels render too
    const tabs = el.querySelectorAll<HTMLButtonElement>('[role="tab"]')
    await act(async () => { tabs[1].click() }); await tick(1500)
    await tick(1500)
    expect(el.querySelector('.sd-wa__pv b')).toBeTruthy() // first as WhatsApp shows it
    await act(async () => { btn(el.querySelector('.sd-msg')!, 'עריכה').click() }); await tick(50)
    if (!el.querySelector('.sd-wa textarea')) console.log('MSG', el.querySelector('.sd')?.textContent?.slice(0, 600))
    expect(el.querySelector('.sd-wa textarea')).toBeTruthy()
    // WhatsApp marks: bold wraps the words, and the preview shows them bold
    const wa = el.querySelector<HTMLTextAreaElement>('.sd-wa textarea')!
    wa.setSelectionRange(0, 0)
    await act(async () => { btn(el, 'מודגש').click() }); await tick(50)
    expect(el.querySelector<HTMLTextAreaElement>('.sd-wa textarea')!.value.startsWith('*טקסט*')).toBe(true)
    await act(async () => { btn(el, 'כמו ב-WhatsApp').click() }); await tick(50)
    expect(el.querySelector('.sd-wa__pv b')?.textContent).toBe('טקסט')
    await act(async () => { tabs[2].click() }); await tick(300)
    expect(el.textContent).toContain('נועה')
    expect(btn(el, 'הדפסת 1 תעודות')).toBeTruthy()
    root.unmount()
  }, 30000)
})
