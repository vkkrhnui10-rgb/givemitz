/** The host's microphone and connection: it never stays open behind anybody's back, and a connection that fell comes back by itself. */
import { act, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { HostAction, HostView } from '../src/features/quiz/engine'
import { HostMedia, keepListening, type ListenerMedia, type MediaServer } from '../src/features/quiz/media'
import { useHostVoice } from '../src/features/quiz/HostVoice'
import { useWakeLock } from '../src/lib/useWakeLock'
import { hostView } from './helpers/quizView'

const mics: { on: boolean; enabled: boolean }[] = []
let allow: (() => void) | null = null, hold = false
const pcs: FakePc[] = []
class FakePc extends EventTarget {
  connectionState = 'new'; localDescription = { sdp: 'v=0' }
  constructor() { super(); pcs.push(this) }
  addTransceiver() { return { mid: '0' } }
  async createOffer() { return { sdp: 'v=0' } }
  async setLocalDescription() {} async setRemoteDescription() { this.set('connected') }
  close() { this.connectionState = 'closed' }
  set(s: string) { this.connectionState = s; this.dispatchEvent(new Event('connectionstatechange')) }
}
const stream = () => { const t = { on: true, enabled: true, kind: 'audio', stop() { t.on = false } }; mics.push(t); return { getTracks: () => [t], getAudioTracks: () => [t], getVideoTracks: () => [] } }
beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  vi.stubGlobal('RTCPeerConnection', FakePc)
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { enumerateDevices: async () => [], getUserMedia: () => new Promise((r) => { const ok = () => r(stream()); if (hold) { const was = allow; allow = () => { was?.(); ok() } } else ok() }) } })
})
beforeEach(() => { mics.length = 0; pcs.length = 0; hold = false; allow = null; sessionStorage.clear(); vi.useFakeTimers() })
let root: Root | null = null
afterEach(() => { act(() => root?.unmount()); root = null; vi.useRealTimers() })
const run = (ms = 0) => act(() => vi.advanceTimersByTimeAsync(ms))
const open = () => mics.filter((m) => m.on).length

describe('the microphone', () => {
  it('leaving while the browser is still asking closes it the moment it opens', async () => {
    hold = true; const h = new HostMedia(), p = h.capture('mic').catch((e: Error) => e.message)
    void h.stop(); allow!()
    expect(await p).toBe('gone'); expect(mics).toHaveLength(1); expect(open()).toBe(0)
  })
  it('two tests at once leave one open microphone, and stopping leaves none', async () => {
    hold = true; const h = new HostMedia(), a = h.capture('mic').catch(() => {}), b = h.capture('mic')
    allow!(); await a; await b
    expect(mics).toHaveLength(2); expect(open()).toBe(1)
    await h.stop(); expect(open()).toBe(0)
  })
})

describe('on air', () => {
  const srv = { published: 0, stopped: 0, bad: 0 }
  const media = { publish: async () => { srv.published++; if (srv.bad-- > 0) throw new Error('net'); return { answerSdp: 'v=0' } }, stop: async () => { srv.stopped++ } } as unknown as MediaServer
  const qa = { hostMedia: () => media } as never
  const acts: HostAction[] = []
  let x!: ReturnType<typeof useHostVoice>
  function Room({ first }: { first?: Partial<HostView> }) {
    const [v, setV] = useState<HostView>(() => hostView('LOBBY', 1, 0, first))
    x = useHostVoice(qa, 'c', 'run-1', v, async (a) => { acts.push(a); if (a.t === 'media') setV((o) => ({ ...o, version: o.version + 1, media: { mode: a.mode, live: a.live, micOn: a.micOn } })); return true })
    return null
  }
  const enter = async (first?: Partial<HostView>) => { acts.length = 0; Object.assign(srv, { published: 0, stopped: 0, bad: 0 }); root = createRoot(document.createElement('div')); act(() => root!.render(<Room first={first} />)); await run() }
  const live = () => acts.map((a) => (a.t === 'media' ? a.live : null))

  it('a connection that fell is made again by itself, and everybody is moved to it', async () => {
    await enter(); await act(() => x.test()); await act(() => x.goLive())
    expect(x.state).toBe('live'); expect(live()).toEqual([true])
    srv.bad = 1
    await act(async () => pcs.at(-1)!.set('failed')); expect(x.state).toBe('lost')
    await run(600); expect(x.state).toBe('lost'); await run(3000)
    expect(x.state).toBe('live'); expect(srv.published).toBe(3); expect(live()).toEqual([true, false, true]); expect(open()).toBe(1)
  })
  it('a short hiccup changes nothing', async () => {
    await enter(); await act(() => x.test()); await act(() => x.goLive())
    await act(async () => pcs.at(-1)!.set('disconnected')); await run(2000); await act(async () => pcs.at(-1)!.set('connected')); await run(10_000)
    expect(x.state).toBe('live'); expect(srv.published).toBe(1)
  })
  it('leaving the room closes the microphone and tells everybody', async () => {
    await enter(); await act(() => x.test()); await act(() => x.goLive())
    act(() => root!.unmount()); root = null; await run()
    expect(open()).toBe(0); expect(live()).toEqual([true, false]); expect(srv.stopped).toBe(1)
  })
  it('"no broadcast" closes a microphone that was only being tested', async () => {
    await enter(); await act(() => x.test()); expect(open()).toBe(1)
    await act(async () => x.setMode('none')); expect(open()).toBe(0); expect(live()).toEqual([])
  })
  it('after a reload the page that was on air says it is not; another control room touches nothing', async () => {
    const on = { media: { mode: 'mic' as const, live: true, micOn: true } }
    sessionStorage.setItem('givemitz:quiz:on-air', 'run-1')
    await enter(on); expect(live()).toEqual([false]); expect(x.msg).toContain('השידור נעצר')
    act(() => root!.unmount()); await enter(on); expect(live()).toEqual([])
  })
})

describe('the listener', () => {
  it('comes back after a connection that worked and then failed, and rests when nobody listens', async () => {
    let starts = 0
    const m = { state: 'off', onChange: () => {}, stop() { m.state = 'off' }, async start() { starts++; m.state = 'connecting'; if (starts === 2) { m.state = 'failed'; m.onChange(); throw new Error('net') } m.state = 'on'; m.onChange() } } as unknown as ListenerMedia & { state: string }
    const end = keepListening(m, {} as MediaServer, () => false, () => {}, () => 1000)
    await run(); expect(starts).toBe(1)
    m.state = 'failed'; m.onChange(); await run(1000); expect(starts).toBe(2)
    await run(1000); expect(starts).toBe(3); expect(m.state).toBe('on')
    end(); m.state = 'failed'; m.onChange(); await run(60_000); expect(starts).toBe(3)
  })
  it('does not ask again where the voice is switched off', async () => {
    let starts = 0
    const m = { state: 'off', onChange: () => {}, stop() {}, async start() { starts++; m.state = 'failed'; m.onChange(); throw Object.assign(new Error('x'), { code: 'MEDIA_OFF' }) } } as unknown as ListenerMedia
    keepListening(m, {} as MediaServer, () => false, () => {}, () => 1000); await run(60_000); expect(starts).toBe(1)
  })
})

describe('sound and screen after sleep', () => {
  it('sound that stopped is noticed, and comes back on returning', async () => {
    let ctx!: { state: string; onstatechange: (() => void) | null }
    // every part of a sound graph: any method answers, any setting can be set
    const part = (): unknown => new Proxy(function () {}, { get: (t, k) => (k === 'getChannelData' ? () => new Float32Array(8) : (t as never)[k] ?? part()), apply: () => part(), set: () => true })
    vi.stubGlobal('AudioContext', class { constructor() {
      const c = { state: 'running', onstatechange: null as (() => void) | null, currentTime: 0, sampleRate: 8, async resume() { c.state = 'running'; c.onstatechange?.() } }
      ctx = c; return new Proxy(c, { get: (t, k) => (k in t ? t[k as keyof typeof c] : part()) })
    } })
    const { sound } = await import('../src/features/quiz/sound')
    let told = 0; sound.watch(() => { told++ }); sound.unlock(); expect(sound.isOn()).toBe(true)
    ctx.state = 'interrupted'; ctx.onstatechange!(); expect(sound.isOn()).toBe(false); expect(told).toBe(1)
    document.dispatchEvent(new Event('visibilitychange')); expect(sound.isOn()).toBe(true); expect(told).toBe(2)
  })
  it('the screen is held again after coming back, and let go at the end', async () => {
    let asked = 0, freed = 0
    Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request: async () => { asked++; return { release: async () => { freed++ } } } } })
    const W = ({ on }: { on: boolean }) => { useWakeLock(on); return null }
    root = createRoot(document.createElement('div')); act(() => root!.render(<W on />)); await run(); expect(asked).toBe(1)
    document.dispatchEvent(new Event('visibilitychange')); await run(); expect(asked).toBe(2)
    act(() => root!.render(<W on={false} />)); await run(); expect(freed).toBe(1)
    document.dispatchEvent(new Event('visibilitychange')); await run(); expect(asked).toBe(2)
  })
})
