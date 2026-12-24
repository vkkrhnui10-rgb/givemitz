/**
 * Box sounds (ws-boxsound): small mastered files (scripts/boxes-sfx.py: original offline synthesis, one key, soft attacks,
 * natural decays, a short synthetic room), played as decoded AudioBuffers through one master gain and a safety limiter.
 * Which sound plays when is in sfxPlan.ts.
 *
 * - Sound starts OFF until the participant turns it on; the choice is remembered on this device.
 * - Nothing loads and no AudioContext exists before a user gesture (`armAudio()` from a tap, a click or the sound toggle).
 *   A browser that still blocks the sound (autoplay rules, Safari after a call) leaves it silent; nothing throws.
 *   The files load lazily on the first armed call (Opus/WebM where the browser plays it, AAC/M4A otherwise, e.g. Safari).
 * - A sound asked for while its file is still loading plays if it arrives within 250 ms, otherwise it is dropped (no late cues).
 * - Reduced motion: quieter, and only the sounds that carry meaning (CALM_SFX).
 */
import { CALM_GAIN, CALM_SFX, CUES, MASTER_GAIN, SFX_NAMES, UNUSED_SFX, type Cue, type SfxName, type SigName } from './sfxPlan'

const FILES = import.meta.glob('../../assets/boxes/sfx/*.{webm,mp3}', { query: '?url', import: 'default', eager: true }) as Record<string, string>
const urlOf = (name: SfxName, ext: 'webm' | 'mp3') => FILES[`../../assets/boxes/sfx/${name}.${ext}`]

const MUTE_KEY = 'gm:boxes:mute'
export const isMuted = (): boolean => { try { return localStorage.getItem(MUTE_KEY) !== '0' } catch { return true } }
export const setMuted = (v: boolean) => {
  try { localStorage.setItem(MUTE_KEY, v ? '1' : '0') } catch { /* ignore */ }
  if (v) { sfx.riserStop(); if (ctx && master) { try { master.gain.setTargetAtTime(0, ctx.currentTime, 0.03) } catch { /* ignore */ } } }
  else { armAudio(); if (ctx && master) { try { master.gain.setTargetAtTime(MASTER_GAIN, ctx.currentTime, 0.03) } catch { /* ignore */ } } }
}
const reduced = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

let armed = false
let ctx: AudioContext | null = null
let master: GainNode | null = null
const buffers = new Map<SfxName, AudioBuffer>()
const loading = new Map<SfxName, Promise<AudioBuffer | null>>()
let charge: { s: AudioBufferSourceNode; g: GainNode } | null = null
let lastTick = 0

/** Call from a user gesture (tap, click, the sound toggle). Until then no sound plays and nothing loads. */
export function armAudio() { armed = true; if (!isMuted()) load() }
/** What has been asked for so far (tests and the preview tool). */
export const audioState = () => ({ armed, context: !!ctx, loading: loading.size, loaded: buffers.size })
/** Drop the audio graph (tests and the preview tool start each run fresh). */
export function resetAudio() { armed = false; ctx = null; master = null; buffers.clear(); loading.clear(); charge = null; lastTick = 0 }

function audio(): AudioContext | null {
  if (!armed || isMuted()) return null
  const G = globalThis as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext }
  const A = G.AudioContext ?? G.webkitAudioContext
  if (!A) return null
  try {
    if (!ctx) {
      ctx = new A()
      // master gain -> a gentle safety limiter (the files are mastered; this only catches overlaps) -> speakers
      const m = ctx.createGain(), lim = ctx.createDynamicsCompressor()
      m.gain.value = MASTER_GAIN
      lim.threshold.value = -3; lim.knee.value = 3; lim.ratio.value = 12; lim.attack.value = 0.002; lim.release.value = 0.15
      m.connect(lim).connect(ctx.destination); master = m
    }
    // Safari refuses resume() outside a tap (the promise rejects with NotAllowedError), and after a phone call or Siri
    // it reports 'interrupted'. Ask again on every call (taps included) and swallow the refusal: the box just stays quiet.
    if (ctx.state !== 'running' && ctx.state !== 'closed') ctx.resume().catch(() => { /* blocked until a tap: stay quiet */ })
    return ctx
  } catch { return null }
}

function format(): 'webm' | 'mp3' {
  try { return typeof document !== 'undefined' && document.createElement('audio').canPlayType?.('audio/webm; codecs="opus"') ? 'webm' : 'mp3' } catch { return 'mp3' }
}
function decode(c: AudioContext, data: ArrayBuffer): Promise<AudioBuffer> {
  // the callback form too: older Safari has no promise from decodeAudioData
  return new Promise((res, rej) => { const p = c.decodeAudioData(data, res, rej) as Promise<AudioBuffer> | undefined; p?.then?.(res, rej) })
}
async function fetchBuf(c: AudioContext, name: SfxName, ext: 'webm' | 'mp3'): Promise<AudioBuffer> {
  const u = urlOf(name, ext)
  if (!u) throw new Error('missing ' + name)
  const r = await fetch(u)
  if (!r.ok) throw new Error(String(r.status))
  return decode(c, await r.arrayBuffer())
}
function loadOne(c: AudioContext, name: SfxName): Promise<AudioBuffer | null> {
  let p = loading.get(name)
  if (!p) {
    const ext = format()
    p = fetchBuf(c, name, ext)
      .catch(() => (ext === 'webm' ? fetchBuf(c, name, 'mp3') : Promise.reject(new Error('decode'))))
      .then((b) => { buffers.set(name, b); return b }, () => null)
    loading.set(name, p)
  }
  return p
}
/** The opening's own sounds for the active renderer; a type's signature (sig-*) loads only for a box of that type (sfx.prime). */
export const CORE_SFX: readonly SfxName[] = SFX_NAMES.filter((n) => !n.startsWith('sig-') && !UNUSED_SFX.has(n))
/** Lazy: the core files start loading on the first armed, unmuted call (they are small, about 120 KB in one format). */
function load() { const c = audio(); if (!c) return; for (const n of CORE_SFX) void loadOne(c, n) }

function start(c: AudioContext, buf: AudioBuffer, cue: Cue, when: number, calm: boolean) {
  if (!master) return
  const s = c.createBufferSource(), g = c.createGain()
  s.buffer = buf
  if (cue.rate) s.playbackRate.value = cue.rate
  g.gain.value = cue.gain * (calm ? CALM_GAIN : 1)
  s.connect(g).connect(master)
  s.start(when)
  if (cue.name === 'charge') charge = { s, g }
}
function play(cues: Cue[]) {
  const c = audio(); if (!c) return
  load()
  const calm = reduced(), asked = performance.now()
  for (const cue of cues) {
    if (calm && !CALM_SFX.has(cue.name)) continue
    const buf = buffers.get(cue.name)
    if (buf) { start(c, buf, cue, c.currentTime + cue.at, calm); continue }
    void loadOne(c, cue.name).then((b) => {
      const late = (performance.now() - asked) / 1000
      if (b && ctx === c && !isMuted() && late < cue.at + 0.25) start(c, b, cue, c.currentTime + Math.max(0, cue.at - late), calm)
    })
  }
}

/** The opening's moments (see sfxPlan.ts for what each one plays). */
export const sfx = {
  /** a quiet wooden rattle in the waiting box; only once a gesture has started the audio (it never autoplays) */
  idle() { if (ctx) play(CUES.idle()) },
  knock(step: number) { play(CUES.knock(step)) },
  riser(level: number) { play(CUES.riser(level)) },
  riserStop() {
    const n = charge; charge = null
    if (!n || !ctx) return
    const t = ctx.currentTime
    try { n.g.gain.cancelScheduledValues(t); n.g.gain.setTargetAtTime(0, t, 0.04); n.s.stop(t + 0.3) } catch { /* already stopped */ }
  },
  upgrade() { play(CUES.upgrade()) },
  release() { play(CUES.release()) },
  burst(tier = 2, sig: SigName | null = null) { play(CUES.burst(tier, sig)) },
  /** start loading a type's signature sound ahead of its burst (nothing before a gesture, nothing while muted) */
  prime(sig: SigName | null) { const c = sig ? audio() : null; if (c && sig) void loadOne(c, sig) },
  reveal(i: number, weight = 1, count = 1) { play(CUES.reveal(i, weight, count)) },
  rare() { play(CUES.rare()) },
  tick(k = 0) { const c = ctx; if (!c) return; const now = c.currentTime; if (now - lastTick < 0.07) return; lastTick = now; play(CUES.tick(k)) },
  fanfare(tier = 2) { play(CUES.fanfare(tier)) },
}
