/** R84: the operator's per-kind recommended add-ons: screen, live client checks. */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ToastProvider } from '../src/components/ui/kit'
import { KindDefaults } from '../src/pages/control/KindDefaults'
import { SensitiveProvider } from '../src/pages/control/admin/Sensitive'
import { api } from '../src/api'
import { mapError } from '../src/api/live/liveAdapter'
import { createLiveOperatorView, mapKindDefaults } from '../src/api/live/operatorView'
import { RejectedError, UncertainError } from '../src/api/contracts'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
const C = '11111111-1111-4111-8111-111111111111'
const rows = { rows: [
  { kind: 'school', addons: ['raffle', 'achievements', 'daily-challenge'], updated_at: '2026-12-20T10:00:00Z' },
  { kind: 'other', addons: ['streak'], updated_at: null },
] }
let root: Root | null = null, host: HTMLElement | null = null
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 30)) })
async function mount(el: React.ReactElement) { host = document.createElement('div'); document.body.append(host); root = createRoot(host); await act(async () => { root!.render(<ToastProvider>{el}</ToastProvider>) }); await flush(); return host }
afterEach(() => { act(() => root?.unmount()); document.body.innerHTML = ''; root = null; host = null })
const noWs = vi.fn(async () => ({}))

describe('recommended add-ons per kind (R84)', () => {
  it('shows each kind with its chosen add-ons, in Hebrew, and saves one kind at a time', async () => {
    const control = vi.fn(async (_k: string, action: string, body: Record<string, unknown>) => action === 'kind-defaults' ? rows : { kind: body.kind, addons: body.addons, changed: true })
    const x = createLiveOperatorView({ control, workspace: noWs })
    const h = await mount(<KindDefaults x={x} />)
    const t = h.textContent ?? ''
    for (const s of ['בית ספר / כיתה', 'אחר', 'הגרלות', 'הישגים', 'אתגר יומי', '3 מתוך 6', 'קמפיינים קיימים לא משתנים']) expect(t).toContain(s)
    expect(t).not.toContain('achievements'); expect(t).not.toContain('daily-challenge')
    const school = h.querySelector('[aria-labelledby="kd-school"]') as HTMLElement
    const save = [...school.querySelectorAll('button')].find((b) => b.textContent === 'שמירה') as HTMLButtonElement
    expect(save.disabled).toBe(true)
    const chip = (label: string) => [...school.querySelectorAll('.ui-chip')].find((b) => b.textContent?.startsWith(label)) as HTMLButtonElement
    expect(chip('הגרלות').getAttribute('aria-pressed')).toBe('true')
    await act(async () => { chip('הגרלות').click() }); await act(async () => { chip('רצף יומי').click() })
    expect(save.disabled).toBe(false)
    await act(async () => { save.click() }); await flush()
    const call = control.mock.calls.find((c) => c[1] === 'kind-defaults-set')!
    expect(call[2]).toEqual({ kind: 'school', addons: ['achievements', 'daily-challenge', 'streak'] })
  })
  it('R105: a save without a fresh second factor asks for the code and sends the same save again', async () => {
    let fresh = false
    const reauth = vi.fn(async () => { fresh = true }), before = Object.getOwnPropertyDescriptor(api.admin!, 'reauth')
    Object.defineProperty(api.admin!, 'reauth', { value: reauth, configurable: true })
    const control = vi.fn(async (_k: string, action: string, body: Record<string, unknown>) => {
      if (action === 'kind-defaults') return rows
      if (!fresh) throw mapError({ status: 403, code: 'REAUTH_REQUIRED' }, 'write')
      return { kind: body.kind, addons: body.addons, changed: true }
    })
    const h = await mount(<SensitiveProvider><KindDefaults x={createLiveOperatorView({ control, workspace: noWs })} /></SensitiveProvider>)
    const school = h.querySelector('[aria-labelledby="kd-school"]') as HTMLElement
    await act(async () => { ([...school.querySelectorAll('.ui-chip')].find((b) => b.textContent?.startsWith('רצף יומי')) as HTMLButtonElement).click() })
    await act(async () => { ([...school.querySelectorAll('button')].find((b) => b.textContent === 'שמירה') as HTMLButtonElement).click() }); await flush()
    const code = document.querySelector('.ctl__code') as HTMLInputElement
    expect(code).toBeTruthy(); expect(document.body.textContent).not.toContain('נשמר. חל')
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(code, '123456'); code.dispatchEvent(new Event('input', { bubbles: true })) })
    await act(async () => { (document.getElementById('ctl-reauth') as HTMLFormElement).requestSubmit() }); await flush()
    expect(reauth).toHaveBeenCalledWith('123456')
    const saves = control.mock.calls.filter((c) => c[1] === 'kind-defaults-set')
    expect(saves).toHaveLength(2); expect(saves[1]).toEqual(saves[0]); expect(document.body.textContent).toContain('נשמר. חל')
    if (before) Object.defineProperty(api.admin!, 'reauth', before); else delete (api.admin as unknown as Record<string, unknown>).reauth
  })
  it('stops at six add-ons: the rest are disabled until one is removed', async () => {
    const six = { rows: [{ kind: 'school', addons: ['achievements', 'streak', 'milestones', 'goals', 'prizes', 'raffle'], updated_at: null }] }
    const x = createLiveOperatorView({ control: vi.fn(async () => six), workspace: noWs })
    const h = await mount(<KindDefaults x={x} />)
    const off = [...h.querySelectorAll('.ui-chip')].filter((b) => b.getAttribute('aria-pressed') === 'false') as HTMLButtonElement[]
    expect(off.length).toBeGreaterThan(5); expect(off.every((b) => b.disabled)).toBe(true)
  })
  it('the live client refuses unknown shapes before sending and treats a bad answer as uncertain', async () => {
    const control = vi.fn(async () => ({ kind: 'school', addons: ['x y'], changed: true }))
    const x = createLiveOperatorView({ control, workspace: noWs })
    await expect(x.setKindDefaults('School!', ['raffle'])).rejects.toBeInstanceOf(RejectedError)
    await expect(x.setKindDefaults('school', ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((s) => s + s))).rejects.toBeInstanceOf(RejectedError)
    await expect(x.setKindDefaults('school', ['raffle'])).rejects.toBeInstanceOf(UncertainError)
    expect(control).toHaveBeenCalledTimes(1)
    expect(() => mapKindDefaults({ rows: [{ kind: 'school', addons: ['raffle'], updated_at: 5 }] })).toThrow()
  })
  it('the owner read goes through the campaign workspace and checks the answer', async () => {
    const workspace = vi.fn(async () => ({ kind: 'school', addons: ['raffle', 'achievements'] }))
    const x = createLiveOperatorView({ control: vi.fn(), workspace })
    await expect(x.kindFor(C)).resolves.toEqual({ kind: 'school', addons: ['raffle', 'achievements'] })
    expect(workspace).toHaveBeenCalledWith('read', C, 'kind-defaults', {})
    await expect(x.kindFor('nope')).rejects.toBeInstanceOf(RejectedError)
  })
})
