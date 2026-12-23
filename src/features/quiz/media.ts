/**
 * Host voice (and, when the account allows it, a small host video) for GiveMitz Live.
 * Kept apart from the game: if media fails, questions, timer and points carry on. Players never publish anything.
 *
 * One provider today: Cloudflare Realtime SFU, one-to-many (the host publishes ONE audio track; every listener pulls it
 * from Cloudflare; no peer-to-peer from the host to hundreds of phones). The app id/secret never reach the browser:
 * every SFU call goes through our server (campaign-api quiz-media-* routes), which also checks who may publish.
 * Voice: Opus, mono, ~24 kbps, DTX (almost nothing is sent during silence), echo cancellation and noise suppression on.
 * Video (premium): 360p at 15 fps; a listener who hides the video CLOSES that track at the SFU, so no video bytes flow.
 */
import { sound } from './sound'

export type MediaMode = 'mic' | 'camera' | 'none'
export interface MediaServer {
  publish(offerSdp: string, tracks: { mid: string; trackName: string; kind: 'audio' | 'video' }[]): Promise<{ answerSdp: string }>
  listen(withVideo: boolean): Promise<{ sessionId: string; offerSdp: string | null; mids: { audio?: string; video?: string } }>
  answer(sessionId: string, answerSdp: string): Promise<void>
  closeTracks(sessionId: string, mids: string[]): Promise<void>
  /** the host's media state as stored by the server (mic on/off, video available) */
  stop(): Promise<void>
}
const ICE: RTCIceServer[] = [{ urls: 'stun:stun.cloudflare.com:3478' }]

/** Opus for speech: mono, 24 kbps average, DTX on, FEC on (helps weak connections). */
export function tuneOpus(sdp: string, kbps = 24): string {
  const m = sdp.match(/a=rtpmap:(\d+) opus\/48000/i)
  if (!m) return sdp
  const pt = m[1]
  const params = `minptime=10;useinbandfec=1;usedtx=1;stereo=0;sprop-stereo=0;maxaveragebitrate=${kbps * 1000}`
  const re = new RegExp(`a=fmtp:${pt} [^\\r\\n]*`)
  return re.test(sdp) ? sdp.replace(re, `a=fmtp:${pt} ${params}`) : sdp.replace(m[0], `${m[0]}\r\na=fmtp:${pt} ${params}`)
}

function meter(stream: MediaStream): { level: () => number; stop: () => void } {
  if (!sound.ctx) sound.unlock()
  const ctx = sound.ctx
  if (!ctx) return { level: () => 0, stop: () => {} }
  const src = ctx.createMediaStreamSource(stream), an = ctx.createAnalyser()
  an.fftSize = 512; src.connect(an)
  const buf = new Uint8Array(an.fftSize)
  return {
    level: () => { an.getByteTimeDomainData(buf); let s = 0; for (const v of buf) { const x = (v - 128) / 128; s += x * x } return Math.min(Math.sqrt(s / buf.length) * 4, 1) },
    stop: () => { try { src.disconnect() } catch { /* ignore */ } },
  }
}

export async function listDevices(): Promise<{ mics: MediaDeviceInfo[]; cams: MediaDeviceInfo[] }> {
  const all = await navigator.mediaDevices.enumerateDevices()
  return { mics: all.filter((d) => d.kind === 'audioinput'), cams: all.filter((d) => d.kind === 'videoinput') }
}

/** A connection that failed, or that is silent for longer than a short hiccup. */
function onFall(pc: RTCPeerConnection, fell: () => void) {
  let t: ReturnType<typeof setTimeout> | undefined
  pc.addEventListener('connectionstatechange', () => {
    clearTimeout(t)
    if (pc.connectionState === 'failed') fell()
    else if (pc.connectionState === 'disconnected') t = setTimeout(() => { if (pc.connectionState !== 'connected') fell() }, 5000)
  })
}

/** The host side: capture, test locally (level meter), publish to the SFU, mute/unmute without renegotiating. */
export class HostMedia {
  stream: MediaStream | null = null
  private pc: RTCPeerConnection | null = null
  private m: { level: () => number; stop: () => void } | null = null
  live = false
  /** the connection fell while on air (the microphone itself is still open) */
  onLost: () => void = () => {}
  private turn = 0
  async capture(mode: Exclude<MediaMode, 'none'>, micId?: string, camId?: string): Promise<MediaStream> {
    this.release()
    const mine = ++this.turn
    const s = await navigator.mediaDevices.getUserMedia({
      audio: { deviceId: micId ? { exact: micId } : undefined, channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      video: mode === 'camera' ? { deviceId: camId ? { exact: camId } : undefined, width: { ideal: 640 }, height: { ideal: 360 }, frameRate: { ideal: 15, max: 15 } } : false,
    })
    // the page was left, or another test started, while the browser was asking: this microphone must not stay open
    if (mine !== this.turn) { s.getTracks().forEach((t) => t.stop()); throw new Error('gone') }
    this.stream = s; this.m = meter(s)
    return s
  }
  level() { return this.m?.level() ?? 0 }
  setMic(on: boolean) { this.stream?.getAudioTracks().forEach((t) => (t.enabled = on)) }
  setCam(on: boolean) { this.stream?.getVideoTracks().forEach((t) => (t.enabled = on)) }
  async publish(server: MediaServer): Promise<void> {
    if (!this.stream) throw new Error('no-stream')
    this.pc?.close()
    const pc = new RTCPeerConnection({ iceServers: ICE, bundlePolicy: 'max-bundle' })
    this.pc = pc
    const tracks: { mid: string; trackName: string; kind: 'audio' | 'video' }[] = []
    const ts = this.stream.getTracks().map((t) => ({ t, tr: pc.addTransceiver(t, { direction: 'sendonly', ...(t.kind === 'video' ? { sendEncodings: [{ maxBitrate: 400_000, maxFramerate: 15 }] } : {}) }) }))
    const offer = await pc.createOffer()
    await pc.setLocalDescription({ type: 'offer', sdp: tuneOpus(offer.sdp ?? '') })
    for (const { t, tr } of ts) tracks.push({ mid: tr.mid ?? '', trackName: t.kind, kind: t.kind as 'audio' | 'video' })
    const { answerSdp } = await server.publish(pc.localDescription?.sdp ?? '', tracks)
    if (this.pc !== pc) throw new Error('gone')
    await pc.setRemoteDescription({ type: 'answer', sdp: answerSdp })
    this.live = true
    onFall(pc, () => { if (this.pc === pc && this.live) { this.live = false; this.onLost() } })
  }
  async stop(server?: MediaServer) { this.turn++; this.live = false; this.pc?.close(); this.pc = null; this.release(); await server?.stop().catch(() => {}) }
  private release() { this.m?.stop(); this.m = null; this.stream?.getTracks().forEach((t) => t.stop()); this.stream = null }
}

/** The listener side: pull the host's audio (and video only while shown), play it through the "voice" volume, duck music. */
export class ListenerMedia {
  private pc: RTCPeerConnection | null = null
  private session: string | null = null
  private mids: { audio?: string; video?: string } = {}
  private el: HTMLAudioElement | null = null
  private m: { level: () => number; stop: () => void } | null = null
  private src: MediaStreamAudioSourceNode | null = null
  private raf = 0
  video: MediaStream | null = null
  state: 'off' | 'connecting' | 'on' | 'failed' = 'off'
  onChange: () => void = () => {}
  async start(server: MediaServer, withVideo: boolean): Promise<void> {
    this.stop()
    this.state = 'connecting'; this.onChange()
    let started: RTCPeerConnection | null = null
    try {
      const pc = started = this.pc = new RTCPeerConnection({ iceServers: ICE, bundlePolicy: 'max-bundle' })
      const remote = new MediaStream()
      pc.ontrack = (e) => {
        remote.addTrack(e.track)
        if (e.track.kind === 'audio') this.attach(new MediaStream([e.track]))
        if (e.track.kind === 'video') { this.video = new MediaStream([e.track]); this.onChange() }
      }
      const r = await server.listen(withVideo)
      if (this.pc !== pc) return
      this.session = r.sessionId; this.mids = r.mids
      if (!r.offerSdp) throw new Error('host-not-live')
      await pc.setRemoteDescription({ type: 'offer', sdp: r.offerSdp })
      const ans = await pc.createAnswer()
      await pc.setLocalDescription(ans)
      await server.answer(r.sessionId, pc.localDescription?.sdp ?? '')
      if (this.pc !== pc) return
      // the connection can already be up when the server's answer returns, so the state is read once and then followed
      const say = (s: 'on' | 'failed') => { if (this.pc === pc && s !== this.state) { this.state = s; this.onChange() } }
      const follow = () => { if (pc.connectionState === 'connected') say('on') }
      pc.addEventListener('connectionstatechange', follow); onFall(pc, () => say('failed'))
      follow(); if (pc.connectionState === 'failed') say('failed')
    } catch (e) {
      if (started && this.pc !== started) return // stopped meanwhile: not a failure
      this.state = 'failed'; this.onChange(); throw e
    }
  }
  /** Hiding the video closes its track at the SFU, so the bytes stop, not just the picture. */
  async hideVideo(server: MediaServer) {
    if (this.session && this.mids.video) await server.closeTracks(this.session, [this.mids.video]).catch(() => {})
    this.video?.getTracks().forEach((t) => t.stop()); this.video = null; this.mids.video = undefined; this.onChange()
  }
  private attach(s: MediaStream) {
    // Chrome plays remote WebRTC audio into Web Audio only when the stream is also attached to a media element
    this.el = this.el ?? Object.assign(document.createElement('audio'), { autoplay: true, muted: true })
    this.el.srcObject = s
    if (!sound.ctx) sound.unlock()
    const ctx = sound.ctx
    if (ctx && sound.voice) {
      this.src = ctx.createMediaStreamSource(s); this.src.connect(sound.voice)
      this.m = meter(s)
      const loop = () => { sound.hostLevel(this.level()); this.raf = requestAnimationFrame(loop) }
      this.raf = requestAnimationFrame(loop)
    } else { this.el.muted = false; void this.el.play().catch(() => {}) }
  }
  level() { return this.m?.level() ?? 0 }
  stop() {
    cancelAnimationFrame(this.raf); this.m?.stop(); this.m = null
    try { this.src?.disconnect() } catch { /* ignore */ }
    this.src = null; this.pc?.close(); this.pc = null; this.session = null
    if (this.el) this.el.srcObject = null
    this.video = null; this.state = 'off'; sound.hostLevel(0)
  }
}

const listenDelay = (n: number) => Math.min(3000 * 2 ** n, 60_000) * (1 + Math.random() * 0.4)
/**
 * Keeps one listener connected for as long as the host is on air: a phone that changed networks or slept comes back by itself, a
 * little slower each time. Returns the function that ends it.
 */
export function keepListening(m: Pick<ListenerMedia, 'start' | 'stop' | 'state' | 'onChange'>, server: MediaServer, withVideo: () => boolean, changed: () => void, delay = listenDelay): () => void {
  let stop = false, tries = 0, off = false, t: ReturnType<typeof setTimeout> | null = null
  const go = () => {
    if (t) clearTimeout(t)
    t = null
    void m.start(server, withVideo()).catch((e) => { if ((e as { code?: string }).code === 'MEDIA_OFF') { off = true; if (t) clearTimeout(t) } })
  }
  m.onChange = () => {
    if (stop) return
    changed()
    if (m.state === 'on') tries = 0
    if (m.state === 'failed' && !t && !off) t = setTimeout(go, delay(tries++))
  }
  const back = () => { if (!document.hidden && m.state === 'failed' && !off) go() }
  document.addEventListener('visibilitychange', back); window.addEventListener('online', back)
  go()
  return () => { stop = true; if (t) clearTimeout(t); document.removeEventListener('visibilitychange', back); window.removeEventListener('online', back); m.stop() }
}
