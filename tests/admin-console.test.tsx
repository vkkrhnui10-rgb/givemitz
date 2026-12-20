/**
 * ws-commerce (R60), package 2: platform admin console on the client. The live client against a fake platform-admin
 * (no network), re-authentication before sensitive actions, and the console screens in jsdom (not a browser pass).
 * Server-side authorization (operator gate, aal2, recent MFA, audit): backend/unified/tests/r60-admin.test.mjs and r60_commerce_admin_pg17.sql.
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createLiveAdmin } from '../src/api/live/commerce'
import { ForbiddenError, RejectedError, UnavailableError } from '../src/api/contracts'

const ORG = '00000000-0000-4000-8000-0000000000a9'
const X = '00000000-0000-4000-8000-0000000000e9'
const cfg = (on: boolean) => ({ projectUrl: 'https://qa.supabase.co/', publishableKey: 'sb_publishable_qa', turnstileSiteKey: null, publicOrigin: null, accepted: { adminConsole: on } })
function live(answer: (b: any) => { status: number; body: unknown }, on = true) {
  const calls: any[] = []
  const mfa = { verifiedTotp: vi.fn(async () => ['factor-1']), verify: vi.fn(async () => undefined) }
  const fetchImpl = vi.fn(async (url: string, init: any) => { const body = JSON.parse(init.body); calls.push({ url, body }); const a = answer(body); return new Response(JSON.stringify(a.body), { status: a.status }) })
  return { a: createLiveAdmin({ cfg: cfg(on) as any, fetchImpl: fetchImpl as any, readToken: async () => 'tok', tab: sessionStorage, mfa }), calls, mfa }
}

describe('live admin client (fake platform-admin)', () => {
  it('is closed without the "admin-console" acceptance: no request', async () => {
    const { a, calls } = live(() => ({ status: 200, body: [] }), false)
    expect(a.available()).toBe(false)
    await expect(a.status()).rejects.toBeInstanceOf(UnavailableError)
    expect(calls).toHaveLength(0)
  })
  it('a non-operator is Forbidden; a stale second factor is REAUTH_REQUIRED (not Forbidden), so the screen can ask again', async () => {
    await expect(live(() => ({ status: 403, body: { code: 'FORBIDDEN' } })).a.customers({})).rejects.toBeInstanceOf(ForbiddenError)
    await expect(live(() => ({ status: 403, body: { code: 'REAUTH_REQUIRED' } })).a.resolveException(X, 'REFUNDED', 'Refunded in Grow')).rejects.toMatchObject({ code: 'REAUTH_REQUIRED' })
    await expect(live(() => ({ status: 403, body: { code: 'MFA_REQUIRED' } })).a.status()).rejects.toMatchObject({ code: 'MFA_REQUIRED' })
  })
  it('re-authentication verifies a fresh TOTP with the enrolled factor; a bad code never reaches the auth server', async () => {
    const { a, mfa } = live(() => ({ status: 200, body: null }))
    await expect(a.reauth('12')).rejects.toMatchObject({ code: 'MFA_CODE' })
    expect(mfa.verify).not.toHaveBeenCalled()
    await a.reauth('123456')
    expect(mfa.verify).toHaveBeenCalledWith('factor-1', '123456')
  })
  it('maps customers with masked e-mail, keeps capabilities to booleans, sends coupons in basis points', async () => {
    const { a, calls } = live((b) => {
      if (b.action === 'customers') return { status: 200, body: { items: [{ organization_id: ORG, name: 'סניף', owner_id: X, email: 'd***@x.test', created_at: '2026-12-01T00:00:00Z', campaigns: 3, live: 1, paid_agorot: 24900, suspended: false, open_requests: 1, agreement_bp: 1500 }], next_offset: null } }
      if (b.action === 'capabilities') return { status: 200, body: { environment: 'staging', flags: { commerce: true, evil: 'secret-value' }, configured: { turnstile: false } } }
      return { status: 200, body: { id: X } }
    })
    const c = await a.customers({ q: ' סניף ' })
    expect(calls[0].body).toEqual({ action: 'customers', offset: 0, q: 'סניף' })
    expect(c.items[0]).toMatchObject({ email: 'd***@x.test', agreementPercent: 15, paidAgorot: 24900 })
    const cap = await a.capabilities()
    expect(cap.flags).toEqual({ commerce: true })
    await a.saveCoupon({ code: 'spring27', percent: 12.5, appliesTo: ['regular'], maxRedemptions: 5, expiresAt: '2027-03-01', active: true, reason: 'Spring promo' })
    expect(calls.at(-1).body).toMatchObject({ action: 'coupon-save', code: 'SPRING27', basis_points: 1250 })
    await expect(a.saveCoupon({ code: 'X', percent: 95, appliesTo: ['regular'], maxRedemptions: 5, expiresAt: '2027-03-01', active: true, reason: 'too much' })).rejects.toMatchObject({ code: 'DISCOUNT_RANGE' })
  })
})

describe('console screens', () => {
  let root: Root | null = null, host: HTMLElement
  afterEach(() => { act(() => root?.unmount()); root = null; host?.remove(); document.body.innerHTML = ''; vi.resetModules(); localStorage.clear() })
  const mount = async (el: React.ReactElement) => { host = document.createElement('div'); document.body.append(host); root = createRoot(host); await act(async () => { root!.render(el) }); await act(async () => { await new Promise((r) => setTimeout(r, 300)) }) }

  it('the demo build shows the console marked as a demo, with every R60 tab', async () => {
    const { ControlPage } = await import('../src/pages/control/ControlPage')
    const { ToastProvider } = await import('../src/components/ui/kit')
    await mount(<ToastProvider><ControlPage /></ToastProvider>)
    expect(host.textContent).toContain('מפעיל · הדגמה')
    expect(host.textContent).toContain('ממשק הדגמה')
    // stage 3: five areas, the home inbox first; every R60 tab is one click away under its area
    for (const t of ['בית', 'לקוחות', 'כסף', 'שירות', 'מערכת']) expect([...host.querySelectorAll('[role="tab"]')].some((b) => b.textContent === t)).toBe(true)
    expect(host.textContent).toContain('מה מחכה לי')
    const seen = new Set<string>()
    for (const t of ['לקוחות', 'כסף', 'שירות', 'מערכת']) {
      await act(async () => { ([...host.querySelectorAll('.ui-tabs [role="tab"]')].find((b) => b.textContent === t) as HTMLElement).click() })
      await act(async () => { await new Promise((r) => setTimeout(r, 50)) })
      host.querySelectorAll('.ui-subtabs [role="tab"]').forEach((b) => seen.add(b.textContent ?? ''))
    }
    for (const t of ['רכישות ותשלומים', 'הטבות ומחירים', 'פניות', 'מצב השירות', 'מערכת', 'חריגות שימוש', 'יומן פעולות']) expect(seen.has(t)).toBe(true)
    expect(seen.has('השעיית חשבון')).toBe(false) // live-only control routes are not offered in the demo
  })

  it('the home inbox lists only what is open, and jumps to the right place', async () => {
    vi.doMock('../src/api', async (orig) => {
      const real: any = await orig()
      const admin = { ...real.api.admin, demo: false, available: () => true, capabilities: async () => ({ environment: 'staging', flags: {}, configured: {} }),
        status: async () => ({ at: '2026-12-20T10:00:00Z', incidents: [], snapshotFailures: 0, snapshotDue: 0, verifiedUnapplied: 0, paymentExceptions: 2, supportOpen: 1, catalogFunctions: 1 }),
        support: async () => [], incidents: async () => [] }
      return { ...real, api: { ...real.api, admin } }
    })
    const { ControlPage } = await import('../src/pages/control/ControlPage')
    const { ToastProvider } = await import('../src/components/ui/kit')
    await mount(<ToastProvider><ControlPage /></ToastProvider>)
    expect(host.textContent).toContain('2 חריגות תשלום פתוחות')
    expect(host.textContent).toContain('פנייה אחת מחכה לתשובה')
    expect(host.textContent).not.toContain('עוד לא הופעל')
    await act(async () => { ([...host.querySelectorAll('.ch__item button')].find((b) => b.textContent?.includes('לפניות')) as HTMLElement).click() })
    await act(async () => { await new Promise((r) => setTimeout(r, 100)) })
    expect(host.querySelector('.ui-tabs [aria-selected="true"]')?.textContent).toBe('שירות')
    expect(host.querySelector('.ui-subtabs [aria-selected="true"]')?.textContent).toBe('פניות')
  })

  it('with nothing open the inbox says so', async () => {
    vi.doMock('../src/api', async (orig) => {
      const real: any = await orig()
      const admin = { ...real.api.admin, demo: false, available: () => true, capabilities: async () => ({ environment: 'staging', flags: {}, configured: {} }),
        status: async () => ({ at: '2026-12-20T10:00:00Z', incidents: [{ id: 'i', title: 'x', severity: 'minor', status: 'resolved', updatedAt: '2026-12-20T09:00:00Z' }], snapshotFailures: 0, snapshotDue: 0, verifiedUnapplied: 0, paymentExceptions: 0, supportOpen: 0, catalogFunctions: 1 }) }
      return { ...real, api: { ...real.api, admin } }
    })
    const { ControlPage } = await import('../src/pages/control/ControlPage')
    const { ToastProvider } = await import('../src/components/ui/kit')
    await mount(<ToastProvider><ControlPage /></ToastProvider>)
    expect(host.textContent).toContain('אין שום דבר שמחכה לך')
    expect(host.textContent).toContain('השירות תקין')
  })

  it('a sensitive action refused for a stale second factor asks for a fresh code, then retries the same action once', async () => {
    const resolveException = vi.fn().mockRejectedValueOnce(new RejectedError('REAUTH_REQUIRED')).mockResolvedValueOnce(undefined)
    const reauth = vi.fn(async () => undefined)
    vi.doMock('../src/api', async (orig) => {
      const real: any = await orig()
      const admin = { ...real.api.admin, demo: false, available: () => true, reauth, resolveException, exceptions: async () => [{ id: X, reason: 'DUPLICATE_PAYMENT', status: 'OPEN', amountAgorot: 24900, providerReference: 'grow:tx-2', createdAt: '2026-12-11T10:00:00Z' }], purchases: async () => ({ items: [], next: null }) }
      return { ...real, api: { ...real.api, admin } }
    })
    const { AdminTab } = await import('../src/pages/control/admin/AdminTabs')
    const { SensitiveProvider } = await import('../src/pages/control/admin/Sensitive')
    const { ToastProvider } = await import('../src/components/ui/kit')
    await mount(<ToastProvider><SensitiveProvider><AdminTab tab="purchases" /></SensitiveProvider></ToastProvider>)
    expect(host.textContent).toContain('תשלום כפול')
    await act(async () => { [...host.querySelectorAll('button')].find((b) => b.textContent === 'סימון טיפול')!.click() })
    const ta = host.querySelector('textarea')!
    await act(async () => { const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!; set.call(ta, 'Refunded in the Grow sandbox'); ta.dispatchEvent(new Event('input', { bubbles: true })) })
    await act(async () => { [...host.querySelectorAll('button')].find((b) => b.textContent === 'שמירה')!.click() })
    await act(async () => { await new Promise((r) => setTimeout(r, 0)) })
    expect(resolveException).toHaveBeenCalledTimes(1)
    expect(document.body.textContent).toContain('אימות מחדש')
    const code = document.querySelector('input[autocomplete="one-time-code"]') as HTMLInputElement
    await act(async () => { const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!; set.call(code, '654321'); code.dispatchEvent(new Event('input', { bubbles: true })) })
    await act(async () => { (document.getElementById('ctl-reauth') as HTMLFormElement).requestSubmit() })
    await act(async () => { await new Promise((r) => setTimeout(r, 0)) })
    expect(reauth).toHaveBeenCalledWith('654321')
    expect(resolveException).toHaveBeenCalledTimes(2)
    expect(resolveException).toHaveBeenLastCalledWith(X, 'REFUNDED', 'Refunded in the Grow sandbox')
  })

  it('capabilities show only open/closed and configured/missing, never a value', async () => {
    vi.doMock('../src/api', async (orig) => {
      const real: any = await orig()
      const admin = { ...real.api.admin, demo: false, available: () => true, load: async () => ({ at: '2026-12-11T10:00:00Z', submissions1h: 1, submissions24h: 2, pendingReports: 3, joins24h: 4, activeRuns: 5, snapshotDue: 0, snapshotLeased: 0, paymentsPending: 0, databaseBytes: 10485760 }), jobs: async () => ({ snapshot: [], cron: [], cronState: 'unreadable' }), capabilities: async () => ({ environment: 'staging', flags: { billing_sandbox: true, raffle_draws: false }, configured: { turnstile: false } }) }
      return { ...real, api: { ...real.api, admin } }
    })
    const { AdminTab } = await import('../src/pages/control/admin/AdminTabs')
    await mount(<AdminTab tab="system" />)
    expect(host.textContent).toContain('תשלומים (סביבת ניסוי)')
    expect(host.textContent).toContain('פתוח')
    expect(host.textContent).toContain('Turnstile (סוד)')
    expect(host.textContent).toContain('חסר')
    expect(host.textContent).toContain('אין לשרת הרשאת קריאה ליומן המשימות המתוזמנות')
  })
})
