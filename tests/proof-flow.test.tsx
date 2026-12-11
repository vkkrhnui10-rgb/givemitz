/**
 * D6: participant photo proof (campaign-proof contract) and the owner's proof-mode control, both behind the
 * 'private-proof' deployment flag (OFF in every current build: campaign-proof is not deployed on staging).
 * No network: fetch is a fake. jsdom only: the sheet was NOT looked at in a browser, and the real PNG re-encoder
 * (canvas) is replaced by a stub here.
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { readLiveConfig, type LiveConfig } from '../src/config/live'
import { proofAccepted, proofApiFor } from '../src/api/live/proof'
import { saveProfile } from '../src/api/live/credentials'
import { ForbiddenError, RejectedError, UncertainError } from '../src/api/contracts'
import type { Task } from '../src/domain/app'

const CID = '00000000-0000-4000-8000-0000000000c1'
const PID = '00000000-0000-4000-8000-0000000000b1'
const RUN = '00000000-0000-4000-8000-0000000000d1'
const MID = '00000000-0000-4000-8000-0000000000a1'
const REQ = '00000000-0000-4000-8000-0000000000e1'
const env = { VITE_GM_SUPABASE_URL: 'https://abcdefghijklmnop.supabase.co', VITE_GM_PUBLISHABLE_KEY: 'sb_publishable_test' }
const on = readLiveConfig({ ...env, VITE_GM_ACCEPTED: 'results,private-proof' })!
const off = readLiveConfig({ ...env, VITE_GM_ACCEPTED: 'results' })!
const png = () => new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' })

describe('private proof gate and client', () => {
  it("only the 'private-proof' token turns it on; demo and missing config never", () => {
    expect(on.accepted?.privateProof).toBe(true)
    expect(off.accepted?.privateProof).toBe(false)
    expect(proofAccepted(on)).toBe(true)
    expect(proofAccepted(off)).toBe(false)
    expect(proofAccepted(null)).toBe(false)
    expect(proofApiFor({ demo: false }, { cfg: off })).toBeNull()
    expect(proofApiFor({ demo: true }, { cfg: on })).toBeNull()
    expect(proofApiFor({ demo: false }, { cfg: null })).toBeNull()
    expect(proofApiFor({ demo: false }, { cfg: on })).not.toBeNull()
  })
  it('upload: one POST to campaign-proof with the stored credential and the report request id; no token', async () => {
    saveProfile(CID, { profileId: PID, runId: RUN, deviceToken: 'a'.repeat(64), recoveryKey: 'x', name: 'דני', color: 'sky' } as any)
    const fetchImpl = vi.fn(async (_u: any, _i: any) => new Response(JSON.stringify({ request_id: REQ, status: 'READY' }), { status: 200 }))
    const api = proofApiFor({ demo: false }, { cfg: on, fetchImpl: fetchImpl as any })!
    await api.upload({ campaignId: CID, profileId: PID, missionId: MID, requestId: REQ, image: png() })
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    const [url, init] = fetchImpl.mock.calls[0] as [URL, RequestInit]
    expect(String(url)).toBe('https://abcdefghijklmnop.supabase.co/functions/v1/campaign-proof')
    const h = init.headers as Record<string, string>
    expect(h).toMatchObject({ 'x-proof-action': 'upload', 'x-campaign-id': CID, 'x-run-id': RUN, 'x-mission-id': MID, 'x-profile-id': PID, 'x-request-id': REQ, 'x-device-token': 'a'.repeat(64), 'content-type': 'image/png' })
    expect(h.authorization).toBeUndefined()
    expect(init.credentials).toBe('omit')
  })
  it('errors: forbidden, too large, unsure (network / 5xx); no stored profile → forbidden before any call', async () => {
    saveProfile(CID, { profileId: PID, runId: RUN, deviceToken: 'a'.repeat(64), recoveryKey: 'x', name: 'דני', color: 'sky' } as any)
    const reply = (status: number, code: string) => vi.fn(async () => new Response(JSON.stringify({ code }), { status }))
    const up = (f: any) => proofApiFor({ demo: false }, { cfg: on, fetchImpl: f })!.upload({ campaignId: CID, profileId: PID, missionId: MID, requestId: REQ, image: png() })
    await expect(up(reply(403, 'FORBIDDEN'))).rejects.toBeInstanceOf(ForbiddenError)
    await expect(up(reply(413, 'REQUEST_TOO_LARGE'))).rejects.toMatchObject({ code: 'IMAGE_TOO_LARGE' })
    await expect(up(reply(503, 'UNAVAILABLE'))).rejects.toBeInstanceOf(UncertainError)
    await expect(up(vi.fn(async () => { throw new TypeError('network') }))).rejects.toBeInstanceOf(UncertainError)
    const f = vi.fn()
    await expect(proofApiFor({ demo: false }, { cfg: on, fetchImpl: f as any })!.upload({ campaignId: CID, profileId: '00000000-0000-4000-8000-0000000000b9', missionId: MID, requestId: REQ, image: png() })).rejects.toBeInstanceOf(ForbiddenError)
    expect(f).not.toHaveBeenCalled()
    // the client refuses a non-PNG before sending (the sheet always re-encodes first)
    await expect(proofApiFor({ demo: false }, { cfg: on, fetchImpl: f as any })!.upload({ campaignId: CID, profileId: PID, missionId: MID, requestId: REQ, image: new Blob(['x'], { type: 'image/jpeg' }) })).rejects.toBeInstanceOf(RejectedError)
    expect(f).not.toHaveBeenCalled()
  })
})

// ---------- sheet ----------
let root: Root | null = null
const tick = (ms = 30) => act(() => new Promise((r) => setTimeout(r, ms)))
async function mount(node: React.ReactNode) {
  act(() => root?.unmount())
  document.body.innerHTML = ''
  const host = document.createElement('div'); document.body.append(host)
  root = createRoot(host)
  await act(async () => { root!.render(node) })
  await tick()
}
const button = (label: string) => [...document.querySelectorAll('button')].find((b) => (b.textContent ?? '').includes(label))
beforeAll(() => {
  ;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true
  window.matchMedia = ((q: string) => ({ matches: /reduce/.test(q), media: q, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent() { return false } })) as any
  document.documentElement.lang = 'he'
  document.documentElement.dir = 'rtl'
})
afterEach(() => { act(() => root?.unmount()); root = null; localStorage.clear() })

const task = (p: Partial<Task> = {}): Task => ({ id: MID, kind: 'custom', title: 'ניקיון החצר', points: 10, repeat: 'daily', approval: 'manual', active: true, proof: 'required', ...p })

describe('ProofSheet', () => {
  it('flow is off unless the API exists AND the report hook can attach (proofReady)', async () => {
    const { proofFlow } = await import('../src/components/campaign/ProofSheet')
    const api = { prepare: vi.fn(), upload: vi.fn() }
    expect(proofFlow(null, { proofReady: true })).toBe(false)
    expect(proofFlow(api, {})).toBe(false)
    expect(proofFlow(api, { proofReady: true })).toBe(true)
  })
  it('required: send waits for a photo; re-encode → upload with the report id → report, in that order; text says private', async () => {
    const { ProofSheet } = await import('../src/components/campaign/ProofSheet')
    const { ToastProvider } = await import('../src/components/ui/kit')
    const order: string[] = []
    const enc = png()
    const api = { prepare: vi.fn(async () => { order.push('prepare'); return enc }), upload: vi.fn(async (_o: any) => { order.push('upload') }) }
    const report = vi.fn(async (taskId: string, o?: { id?: string; before?: (id: string) => Promise<void> }) => { await o?.before?.(o.id!); order.push('report'); return { id: o!.id!, campaignId: CID, taskId, profileId: PID, profileName: 'דני', createdAt: 0, points: 10, status: 'pending' } as any })
    const onDone = vi.fn()
    await mount(<ToastProvider><ProofSheet task={task()} campaignId={CID} profileId={PID} api={api} report={report} onClose={() => {}} onDone={onDone} /></ToastProvider>)
    expect(document.body.textContent).toContain('רק למארגנים')
    expect(button('דיווח בלי תמונה')).toBeUndefined()
    expect(button('שליחה עם התמונה')!.disabled).toBe(true)
    const input = document.querySelector<HTMLInputElement>('input[type="file"]')!
    expect(input.accept).toBe('image/png,image/jpeg,image/webp')
    const file = new File([new Uint8Array([1, 2, 3])], 'p.jpg', { type: 'image/jpeg' })
    Object.defineProperty(input, 'files', { value: [file], configurable: true })
    await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })) })
    await act(async () => { button('שליחה עם התמונה')!.click() })
    await tick()
    expect(order).toEqual(['prepare', 'upload', 'report'])
    const id = report.mock.calls[0][1]!.id
    expect(api.upload).toHaveBeenCalledWith({ campaignId: CID, profileId: PID, missionId: MID, requestId: id, image: enc })
    expect(onDone).toHaveBeenCalled()
  })
  it('optional: can report without a photo (no upload); an unsure upload is shown and nothing is reported', async () => {
    const { ProofSheet } = await import('../src/components/campaign/ProofSheet')
    const { ToastProvider } = await import('../src/components/ui/kit')
    const api = { prepare: vi.fn(async () => png()), upload: vi.fn(async () => { throw new UncertainError('PROOF_UPLOAD_UNCONFIRMED') }) }
    const report = vi.fn(async (taskId: string, o?: { id?: string; before?: (id: string) => Promise<void> }) => { await o?.before?.(o.id!); return { id: o!.id!, taskId, status: 'pending' } as any })
    await mount(<ToastProvider><ProofSheet task={task({ proof: 'optional' })} campaignId={CID} profileId={PID} api={api} report={report} onClose={() => {}} onDone={() => {}} /></ToastProvider>)
    await act(async () => { button('דיווח בלי תמונה')!.click() })
    await tick()
    expect(api.upload).not.toHaveBeenCalled()
    expect(report.mock.calls[0][1]!.before).toBeUndefined()
    const input = document.querySelector<HTMLInputElement>('input[type="file"]')!
    Object.defineProperty(input, 'files', { value: [new File(['x'], 'a.png', { type: 'image/png' })], configurable: true })
    await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })) })
    await act(async () => { button('שליחה עם התמונה')!.click() })
    await tick()
    expect(document.body.textContent).toContain('לא בטוח שהתמונה הגיעה')
  })
})

describe('owner proof-mode control', () => {
  it('hidden in this build (no private-proof acceptance) and when the server does not report proof_mode; shown in the demo (local simulation, ws-participant)', async () => {
    const { proofEditable } = await import('../src/pages/dashboard/tabs/Tasks')
    expect(proofEditable({ demo: false, tasks: [task()] })).toBe(false) // LIVE is null under vitest
    expect(proofEditable({ demo: true, tasks: [task()] })).toBe(true)
    const cfg: LiveConfig = on
    expect(proofAccepted(cfg)).toBe(true)
  })
})
