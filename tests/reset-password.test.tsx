/** #/reset: no link was opened → only a request; after a link → a new password; the mail of a sign-up opens the wizard, not the list. */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api } from '../src/api'
import { ResetPage } from '../src/pages/misc/ResetPage'
import { createSession } from '../src/api/live/session'
import { AuthClient } from '@supabase/auth-js'

describe('reset page', () => {
  let root: Root, host: HTMLElement
  const keep = { ...api.auth }
  beforeEach(() => { host = document.createElement('div'); document.body.append(host) })
  afterEach(() => { act(() => root.unmount()); host.remove(); for (const k of ['requestReset', 'recovering', 'setPassword'] as const) delete api.auth[k]; Object.assign(api.auth, keep) })
  const show = async () => { await act(async () => { root = createRoot(host); root.render(<ResetPage />) }) }
  const send = async (name: string, v: string) => {
    const el = host.querySelector<HTMLInputElement>(`input[name="${name}"]`)!
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, v)
    await act(async () => { host.querySelector('form')!.requestSubmit() })
  }
  it('asks for a link and never says whether the address has an account', async () => {
    api.auth.recovering = async () => false
    const ask = vi.fn(async () => {}); api.auth.requestReset = ask
    await show(); expect(host.querySelector('input[name="pw"]')).toBeNull()
    await send('email', 'a@b.co')
    expect(ask).toHaveBeenCalledWith('a@b.co'); expect(host.textContent).toContain('אם יש חשבון')
  })
  it('after the link, saves a new password', async () => {
    api.auth.recovering = async () => true
    const set = vi.fn(async () => {}); api.auth.setPassword = set
    await show(); await send('pw', 'long-enough-9')
    expect(set).toHaveBeenCalledWith('long-enough-9'); expect(host.textContent).toContain('הסיסמה הוחלפה')
  })
})

describe('session: where the mails lead', () => {
  const cfg = { projectUrl: 'https://x.supabase.co', publishableKey: 'k' } as Parameters<typeof createSession>[0]
  it('sign-up mail opens the wizard (or the invite), the recovery mail opens #/reset, and a password needs the link', async () => {
    const up = vi.spyOn(AuthClient.prototype, 'signUp').mockResolvedValue({ data: { user: null, session: null }, error: null } as never)
    const re = vi.spyOn(AuthClient.prototype, 'resetPasswordForEmail').mockResolvedValue({ data: {}, error: null } as never)
    const s = createSession(cfg, () => {})
    await s.signUp('a@b.co', 'x'.repeat(8)); await s.signUp('a@b.co', 'x'.repeat(8), '#/team/-')
    expect(up.mock.calls.map((c) => new URL(c[0].options!.emailRedirectTo!).hash)).toEqual(['#/start', '#/team/-'])
    await s.requestReset('a@b.co'); expect(new URL(re.mock.calls[0][1]!.redirectTo!).hash).toBe('#/reset')
    await expect(s.setPassword('long-enough-9')).rejects.toThrow('RESET_LINK')
    up.mockRestore(); re.mockRestore()
  })
})
