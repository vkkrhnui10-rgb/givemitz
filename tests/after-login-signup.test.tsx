/**
 * F-1a: a team invitee with no account goes "התחברות" → "פותחים קמפיין בחינם" → signs up on #/start.
 * Before the fix the sign-up form ignored the one-shot return path and dropped them into the new-campaign wizard,
 * so the invite was never accepted. The return path is the same one the sign-in page honours (internal routes only).
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { afterLogin, AFTER_LOGIN_KEY, clearAfterLogin } from '../src/lib/afterLogin'
import { StartPage } from '../src/pages/start/StartPage'

describe('afterLogin', () => {
  beforeEach(() => sessionStorage.clear())
  it('returns only internal hash routes and clears once used', () => {
    expect(afterLogin()).toBeNull()
    sessionStorage.setItem(AFTER_LOGIN_KEY, '#/team/-')
    expect(afterLogin()).toBe('#/team/-')
    clearAfterLogin()
    expect(afterLogin()).toBeNull()
    for (const bad of ['https://evil.example/#/team/-', '//evil.example', '#/team/../../x?y', 'javascript:alert(1)']) {
      sessionStorage.setItem(AFTER_LOGIN_KEY, bad)
      expect(afterLogin(), bad).toBeNull()
    }
  })
})

describe('sign-up on #/start honours the return path', () => {
  let root: Root | null = null
  let host: HTMLElement
  beforeEach(() => { sessionStorage.clear(); localStorage.clear(); location.hash = '#/start'; host = document.createElement('div'); document.body.append(host) })
  afterEach(() => { act(() => root?.unmount()); root = null; host.remove() })

  const signUp = async () => {
    await act(async () => { root = createRoot(host); root.render(<StartPage />) })
    for (let i = 0; i < 40 && !host.querySelector('input[name="email"]'); i++) await act(async () => { await new Promise((r) => setTimeout(r, 50)) })
    const email = host.querySelector<HTMLInputElement>('input[name="email"]')!
    const pw = host.querySelector<HTMLInputElement>('input[name="pw"]')!
    const set = (el: HTMLInputElement, v: string) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })) }
    await act(async () => { set(email, 'guide@example.com'); set(pw, 'long-enough-1') })
    await act(async () => { host.querySelector<HTMLFormElement>('form.st__form')!.requestSubmit() })
    // the demo sign-in waits up to ~600ms
    for (let i = 0; i < 40 && location.hash === '#/start'; i++) await act(async () => { await new Promise((r) => setTimeout(r, 50)) })
  }

  it('an invitee who signs up goes back to the invite (and the return path is used once)', async () => {
    sessionStorage.setItem(AFTER_LOGIN_KEY, '#/team/-')
    await signUp()
    expect(location.hash).toBe('#/team/-')
    expect(sessionStorage.getItem(AFTER_LOGIN_KEY)).toBeNull()
  })

  it('without a return path the questions come first, and no account is asked for', async () => {
    await act(async () => { root = createRoot(host); root.render(<StartPage />) })
    for (let i = 0; i < 40 && !host.textContent?.includes('למי הקמפיין?'); i++) await act(async () => { await new Promise((r) => setTimeout(r, 50)) })
    expect(host.textContent).toContain('למי הקמפיין?')
    expect(host.querySelector('input[name="pw"]')).toBeNull()
  })
})
