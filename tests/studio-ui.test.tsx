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
  it('renders, creates a flyer in the editor and saves it', async () => {
    ;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
    await api.auth.signInWithGoogle()
    const c = (await api.campaigns.get('demo'))!
    const async = <T,>(data: T) => ({ data, loading: false, error: null, reload: () => {}, set: () => {} }) as any
    const ctx = { c, setC: () => {}, save: async () => {}, reports: async([]), snap: async(null), people: async([{ profileId: 'p1', name: 'נועה', approvedPoints: 120, reports: 4 }]), upgrade: () => {}, share: () => {}, go: () => {} } as unknown as DashCtx
    const el = document.createElement('div'); document.body.append(el)
    const root = createRoot(el)
    await act(async () => { root.render(<ToastProvider><Ctx.Provider value={ctx}><StudioTab /></Ctx.Provider></ToastProvider>) })
    await tick(1500)
    expect(el.textContent).toContain('העיצובים שלי')
    const quick = el.querySelector<HTMLButtonElement>('.sd-quick__row .ui-opt')!
    expect(quick).toBeTruthy()
    await act(async () => { quick.click() })
    await tick(1500)
    expect(el.querySelector('.sd-ed')).toBeTruthy()
    expect(el.textContent).toContain('מספרים מהשרת')
    const saveBtn = [...el.querySelectorAll('button')].find((b) => b.textContent?.includes('שמירה'))!
    await act(async () => { saveBtn.click() })
    await tick(1200)
    expect(el.textContent).toContain('נשמר')
    expect((await api.studio.list('demo')).length).toBe(1)
    // message and certificate panels render too
    const tabs = el.querySelectorAll<HTMLButtonElement>('[role="tab"]')
    await act(async () => { tabs[1].click() }); await tick(1500)
    await tick(1500)
    if (!el.querySelector('.sd-wa textarea')) console.log('MSG', el.querySelector('.sd')?.textContent?.slice(0, 600))
    expect(el.querySelector('.sd-wa textarea')).toBeTruthy()
    await act(async () => { tabs[2].click() }); await tick(300)
    expect(el.textContent).toContain('נועה')
    root.unmount()
  }, 30000)
})
