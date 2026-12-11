/**
 * ws-mcp: "טיוטות מ-Claude" inbox (jsdom, labelled demo store + a strict live adapter):
 *  - demo campaign: example drafts labelled as such; Apply runs the automations center (rules created PAUSED), then marks applied;
 *  - Dismiss asks first; a decided draft moves to "handled";
 *  - account inbox: Apply creates the campaign through the normal create path (draft) and opens its dashboard;
 *  - hidden where the deployment has no inbox, and for a person whose inbox it is not (forbidden);
 *  - error state with retry; live acknowledgments checked strictly; axe on the rendered inbox.
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import axe from 'axe-core'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

let root: Root | null = null
let host: HTMLElement
const tick = (ms = 60) => act(() => new Promise((r) => setTimeout(r, ms)))
const text = () => host.textContent ?? ''
const btn = (label: string) => [...host.querySelectorAll('button')].find((b) => (b.textContent ?? '').includes(label)) as HTMLButtonElement | undefined
async function click(label: string, wait = 400) { const b = btn(label); if (!b) throw new Error('no button: ' + label); await act(async () => { b.click() }); await tick(wait) }
async function mount(node: React.ReactNode, wait = 600) {
  act(() => root?.unmount())
  document.body.innerHTML = ''
  host = document.createElement('main'); document.body.append(host)
  root = createRoot(host)
  await act(async () => { root!.render(node) })
  for (let t = 0; t < wait; t += 100) await tick(100)
}
async function axeOk() {
  const r = await axe.run(host, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] }, rules: { 'color-contrast': { enabled: false } } })
  expect(r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id)).toEqual([])
}

beforeAll(async () => {
  ;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true
  document.documentElement.lang = 'he'; document.documentElement.dir = 'rtl'
  localStorage.clear()
  Object.defineProperty(navigator, 'clipboard', { value: { writeText: vi.fn(async () => {}) }, configurable: true })
  const { api } = await import('../src/api')
  await api.auth.signInWithGoogle()
})
afterAll(() => act(() => root?.unmount()))

describe('drafts from Claude: campaign inbox (dashboard)', () => {
  it('shows labelled example drafts; Apply creates the automations PAUSED through the automations center', { timeout: 30000 }, async () => {
    const { demoAdapter } = await import('../src/api/demoAdapter')
    const { ToastProvider } = await import('../src/components/ui/kit')
    const { ClaudeDrafts } = await import('../src/features/mcp/ClaudeDrafts')
    const c = (await demoAdapter.campaigns.get('demo'))!
    await mount(<ToastProvider><ClaudeDrafts campaign={c} /></ToastProvider>)
    expect(text()).toContain('טיוטות מ-Claude')
    expect(text()).toContain('2 ממתינות')
    expect(text()).toContain('דוגמה')
    expect(text()).toContain('שום דבר לא פורסם, נשלח או הופעל')
    await axeOk()
    const { demoOps } = await import('../src/api/demoOps')
    const had = new Set((await demoOps.automations!.read('demo')).rules.map((r) => r.id))
    await click('הוספת האוטומציות (מושהות)', 300)
    for (let t = 0; t < 15000 && !text().includes('טופלו לאחרונה (1)'); t += 200) await tick(200)
    const rules = (await demoOps.automations!.read('demo')).rules.filter((r) => !had.has(r.id))
    expect(rules.length).toBeGreaterThanOrEqual(2)
    expect(rules.every((r) => r.active === false)).toBe(true) // nothing acts until the manager turns it on
    expect(text()).toContain('1 ממתינות')
    expect(text()).toContain('טופלו לאחרונה (1)')
  })

  it('Dismiss asks first, then removes the draft from the pending list', { timeout: 20000 }, async () => {
    const { demoAdapter } = await import('../src/api/demoAdapter')
    const { ToastProvider } = await import('../src/components/ui/kit')
    const { ClaudeDrafts } = await import('../src/features/mcp/ClaudeDrafts')
    const c = (await demoAdapter.campaigns.get('demo'))!
    await mount(<ToastProvider><ClaudeDrafts campaign={c} /></ToastProvider>)
    // the WhatsApp pack: texts only, copy + open in WhatsApp (the manager sends), never sent by the app
    expect(host.querySelector('a[href^="https://wa.me/?text="]')).toBeTruthy()
    await click('דחייה', 100)
    expect(text()).toContain('לדחות את הטיוטה?')
    await click('חזרה', 100)
    expect(text()).not.toContain('לדחות את הטיוטה?')
    await click('דחייה', 100)
    await click('כן, לדחות', 600)
    expect(text()).toContain('אין טיוטות שממתינות לך.')
    expect(text()).toContain('טופלו לאחרונה (2)')
    await axeOk()
  })

  it('is hidden where this deployment has no inbox, and for a person whose inbox it is not', { timeout: 20000 }, async () => {
    const { ToastProvider } = await import('../src/components/ui/kit')
    const { ClaudeDrafts } = await import('../src/features/mcp/ClaudeDrafts')
    await mount(<ToastProvider><ClaudeDrafts campaign={{ id: '11111111-1111-4111-8111-111111111111', demo: false, name: 'live' }} /></ToastProvider>, 200)
    expect(host.querySelector('.mcp')).toBeNull() // demo build: no live inbox connected → nothing rendered, no dead control
    const { demoMcpDrafts } = await import('../src/api/demoMcpDrafts')
    const { ForbiddenError, NetworkError } = await import('../src/api/contracts')
    const { demoAdapter } = await import('../src/api/demoAdapter')
    const c = (await demoAdapter.campaigns.get('demo'))!
    const orig = demoMcpDrafts.list
    demoMcpDrafts.list = async () => { throw new ForbiddenError() }
    await mount(<ToastProvider><ClaudeDrafts campaign={c} /></ToastProvider>, 300)
    expect(host.querySelector('.mcp')).toBeNull()
    let fail = true
    demoMcpDrafts.list = async (x) => { if (fail) { fail = false; throw new NetworkError() } return orig(x) }
    await mount(<ToastProvider><ClaudeDrafts campaign={c} /></ToastProvider>, 300)
    expect(text()).toContain('לא הצלחנו לטעון את הטיוטות')
    await click('ניסיון חוזר', 500)
    expect(text()).toContain('טופלו לאחרונה')
    demoMcpDrafts.list = orig
  })
})

describe('drafts from Claude: account inbox (my campaigns)', () => {
  it('Apply makes the campaign as a draft through the normal create path and opens its dashboard', { timeout: 30000 }, async () => {
    const { ToastProvider } = await import('../src/components/ui/kit')
    const { ClaudeDrafts } = await import('../src/features/mcp/ClaudeDrafts')
    const { api } = await import('../src/api')
    const before = (await api.campaigns.list()).length
    await mount(<ToastProvider><ClaudeDrafts /></ToastProvider>)
    expect(text()).toContain('קמפיין חדש')
    expect(text()).toContain('הבקשה שלך:')
    await click('יצירת הקמפיין כטיוטה', 500)
    for (let t = 0; t < 15000 && !window.location.hash.startsWith('#/dashboard/'); t += 200) await tick(200)
    const after = await api.campaigns.list()
    expect(after.length).toBe(before + 1)
    expect(window.location.hash).toMatch(/^#\/dashboard\//)
    expect(['draft', 'ready']).toContain(after.find((x) => window.location.hash.endsWith(x.id))?.state)
    const { demoMcpDrafts } = await import('../src/api/demoMcpDrafts')
    const d = (await demoMcpDrafts.list(null))[0]
    expect(d.status).toBe('applied'); expect(d.appliedRef).toBeTruthy()
  })
})

describe('live adapter: strict acknowledgments', () => {
  it('maps rows, filters by inbox, sends the reference on apply, refuses malformed answers', async () => {
    const { createLiveMcpDrafts } = await import('../src/api/live/mcpDrafts')
    const cid = '22222222-2222-4222-8222-222222222222', id = '33333333-3333-4333-8333-333333333333'
    const row = { id, campaign_id: cid, kind: 'boxes', title: 'תיבות', summary: 's', prompt: '', payload: { plan: { items: [] } }, status: 'pending', created_at: '2026-12-11T10:00:00Z', mine: true }
    const calls: unknown[][] = []
    const api = createLiveMcpDrafts({ call: async (kind, action, body) => { calls.push([kind, action, body]); return action === 'mcp-drafts' ? { campaign_id: cid, drafts: [row, { ...row, id: '44444444-4444-4444-8444-444444444444', campaign_id: null }] } : { draft: { ...row, status: (body as any).op } } } })
    const list = await api.list(cid)
    expect(list).toHaveLength(1); expect(list[0].kind).toBe('boxes'); expect(calls[0]).toEqual(['read', 'mcp-drafts', { campaign_id: cid }])
    expect((await api.decide(id, 'applied', cid)).status).toBe('applied')
    expect(calls[1]).toEqual(['write', 'mcp-draft-decide', { draft_id: id, op: 'applied', ref_id: cid }])
    const broken = createLiveMcpDrafts({ call: async () => ({ campaign_id: cid, drafts: [{ ...row, kind: 'payment' }] }) })
    await expect(broken.list(cid)).rejects.toMatchObject({ code: 'INVALID_ACK' })
    const wrong = createLiveMcpDrafts({ call: async () => ({ draft: { ...row, status: 'pending' } }) })
    await expect(wrong.decide(id, 'dismissed')).rejects.toMatchObject({ code: 'INVALID_ACK' })
    const { routedMcpDrafts, mcpDraftsAcceptedFrom } = await import('../src/api/mcpDrafts')
    expect(mcpDraftsAcceptedFrom({ VITE_GM_ACCEPTED: 'ops-analytics, mcp-drafts' })).toBe(true)
    expect(mcpDraftsAcceptedFrom({})).toBe(false)
    expect(routedMcpDrafts(Promise.resolve({}), false)).toBeUndefined()
    await expect(routedMcpDrafts(Promise.resolve({}), true)!.list(null)).rejects.toMatchObject({ code: 'MODULE_NOT_CONNECTED' })
  })
})

describe('connecting Claude (OAuth consent)', () => {
  it('route: Supabase Authorization Path (?authorization_id=…) and #/connect/claude', async () => {
    const { parse } = await import('../src/lib/router')
    expect(parse('#/connect/claude/abcDEF123-_x')).toEqual({ name: 'claudeConnect', authorizationId: 'abcDEF123-_x' })
    expect(parse('#/connect/claude')).toEqual({ name: 'claudeConnect', authorizationId: undefined })
    expect(parse('#/connect/claude/<script>')).toEqual({ name: 'notfound' })
    expect(parse('#/connect/other')).toEqual({ name: 'notfound' })
  })
  it('consent text: what it can and cannot do; follows only an https or loopback redirect; maps grants', async () => {
    const { liveConsent, safeRedirect } = await import('../src/api/live/mcpDrafts')
    expect(safeRedirect('https://claude.ai/api/mcp/auth_callback?code=x')).toMatch(/^https:/)
    expect(safeRedirect('http://localhost:3118/cb')).toMatch(/^http:\/\/localhost/)
    for (const bad of ['javascript:alert(1)', 'http://evil.example/cb', 'data:text/html,x', '']) expect(() => safeRedirect(bad)).toThrow()
    const cid = '55555555-5555-4555-8555-555555555555'
    const raw = {
      details: async (id: string) => (id === 'seen' ? { redirect_url: 'https://claude.ai/cb?code=1' } : { authorization_id: id, redirect_uri: 'https://claude.ai/api/mcp/auth_callback', client: { id: cid, name: 'Claude', uri: 'https://claude.ai', logo_uri: '' }, user: { id: 'u', email: 'm@example.org' }, scope: 'openid email' }),
      approve: async () => 'https://claude.ai/cb?code=2', deny: async () => 'javascript:void(0)', grants: async () => [{ client: { id: cid, name: 'Claude' }, scopes: ['openid'], granted_at: '2026-12-11T10:00:00Z' }], revoke: vi.fn(async () => {}),
    }
    const c = liveConsent(raw)
    expect(await c.details('seen')).toEqual({ kind: 'redirect', url: 'https://claude.ai/cb?code=1' })
    expect(await c.details('abcdefgh1')).toMatchObject({ kind: 'consent', clientName: 'Claude', redirectHost: 'claude.ai', scopes: ['openid', 'email'], email: 'm@example.org' })
    expect(await c.approve('abcdefgh1')).toBe('https://claude.ai/cb?code=2')
    await expect(c.deny('abcdefgh1')).rejects.toMatchObject({ code: 'INVALID_REDIRECT' })
    expect(await c.grants()).toEqual([{ clientId: cid, clientName: 'Claude', scopes: ['openid'], grantedAt: '2026-12-11T10:00:00Z' }])
  })
  it('demo build: the page says the connection is not active here (no dead controls)', { timeout: 20000 }, async () => {
    const { ToastProvider } = await import('../src/components/ui/kit')
    const { ClaudeConnectPage } = await import('../src/features/mcp/ClaudeConnectPage')
    await mount(<ToastProvider><ClaudeConnectPage authorizationId="abcdefgh1" /></ToastProvider>, 300)
    expect(text()).toContain('חיבור Claude לא פעיל כאן')
    expect(text()).toContain('מכין טיוטות שמחכות לאישור שלכם')
    expect(btn('אישור החיבור')).toBeUndefined()
    await axeOk()
  })
})
