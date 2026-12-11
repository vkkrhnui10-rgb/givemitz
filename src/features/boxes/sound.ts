/**
 * Original box sounds (ws-boxes2), synthesised with the Web Audio API (no audio files): a knock with a short anticipation swell
 * per tap, a rising charge, a deep "whoomp" with an airy whoosh and a sparkle shimmer at the burst, a chime per reward whose
 * pitch rises with the size of the reward, and a short fanfare. Everything goes through one master gain and a limiter, so
 * nothing clips and nothing is loud (minors, classrooms).
 * Sound starts OFF until the participant turns it on (the motion reference's default; an open owner question). The choice is
 * remembered on this device.
 */
const MUTE_KEY = 'gm:boxes:mute'
export const isMuted = (): boolean => { try { return localStorage.getItem(MUTE_KEY) !== '0' } catch { return true } }
export const setMuted = (v: boolean) => { try { localStorage.setItem(MUTE_KEY, v ? '1' : '0') } catch { /* ignore */ } if (v) sfx.riserStop() }

type Ctx = AudioContext
let ctx: Ctx | null = null
let out: AudioNode | null = null
function audio(): Ctx | null {
  if (isMuted()) return null
  const G = globalThis as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext }
  const A = G.AudioContext ?? G.webkitAudioContext
  if (!A) return null
  try {
    if (!ctx) {
      ctx = new A()
      // master: gain → limiter → speakers
      const m = ctx.createGain(), lim = ctx.createDynamicsCompressor()
      m.gain.value = 0.75
      lim.threshold.value = -12; lim.knee.value = 2; lim.ratio.value = 20; lim.attack.value = 0.003; lim.release.value = 0.12
      m.connect(lim).connect(ctx.destination); out = m
    }
    if (ctx.state === 'suspended') void ctx.resume()
    return ctx
  } catch { return null }
}
/** Drop the audio graph (tests and the preview tool start each run fresh). */
export function resetAudio() { ctx = null; out = null; riserNode = null; lastTick = 0 }
function env(g: GainNode, at: number, peak: number, attack: number, decay: number) {
  g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(peak, at + attack); g.gain.exponentialRampToValueAtTime(0.0001, at + attack + decay)
}
function tone(c: Ctx, freq: number, at: number, dur: number, type: OscillatorType, peak: number, glideTo?: number, attack = 0.008) {
  const o = c.createOscillator(), g = c.createGain()
  o.type = type; o.frequency.setValueAtTime(freq, at); if (glideTo) o.frequency.exponentialRampToValueAtTime(glideTo, at + dur)
  env(g, at, peak, attack, dur); o.connect(g).connect(out!); o.start(at); o.stop(at + attack + dur + 0.05)
}
function noise(c: Ctx, at: number, dur: number, peak: number, from: number, to: number, q = 1, type: BiquadFilterType = 'bandpass', attack = 0.01) {
  const len = Math.ceil(c.sampleRate * (dur + attack)), buf = c.createBuffer(1, len, c.sampleRate), d = buf.getChannelData(0)
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1
  const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain()
  s.buffer = buf; f.type = type; f.Q.value = q; f.frequency.setValueAtTime(from, at); f.frequency.exponentialRampToValueAtTime(to, at + attack + dur)
  env(g, at, peak, attack, dur); s.connect(f).connect(g).connect(out!); s.start(at); s.stop(at + attack + dur + 0.05)
}
/** A cloud of tiny high pings (glitter). */
function shimmer(c: Ctx, at: number, n: number, span: number, peak: number) {
  for (let i = 0; i < n; i++) tone(c, 1800 + Math.random() * 2600, at + Math.random() * span, 0.12 + Math.random() * 0.2, 'sine', peak * (0.5 + Math.random() * 0.5))
}
// a bright pentatonic ladder for the rewards (C major pentatonic, from C5)
const LADDER = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66, 1318.51, 1567.98, 1760]

let riserNode: { o: OscillatorNode; f: BiquadFilterNode; g: GainNode } | null = null
let lastTick = 0
/** Layered to the opening phases: knock per tap (rising), a riser while it charges, upgrade, burst (bigger per tier), reveal chime, count ticks, fanfare. */
export const sfx = {
  /** a soft thud + wooden knock + a click for each charge step (higher each step), then a short anticipation swell */
  knock(step: number) {
    const c = audio(); if (!c) return; const t = c.currentTime
    tone(c, 96 + step * 14, t, 0.16, 'sine', 0.42, 52, 0.004)
    tone(c, 250 + step * 90, t, 0.09, 'triangle', 0.16, 160 + step * 50, 0.003)
    noise(c, t, 0.035, 0.08, 4200, 2500, 1.2, 'highpass', 0.002)
    // swell: filtered air rising toward the next knock, a little higher each time
    noise(c, t + 0.04, 0.34, 0.035 + step * 0.012, 500 + step * 300, 2200 + step * 900, 2.2, 'bandpass', 0.22)
    tone(c, 220 * Math.pow(2, step * 4 / 12), t + 0.05, 0.3, 'sine', 0.025 + step * 0.008, 220 * Math.pow(2, (step * 4 + 5) / 12), 0.2)
  },
  /** a quiet rising hum under the charge; `level` 1..3 lifts its pitch and opens its filter; stopped by the burst */
  riser(level: number) {
    const c = audio(); if (!c) return; const t = c.currentTime
    if (!riserNode) { const o = c.createOscillator(), g = c.createGain(), f = c.createBiquadFilter(); o.type = 'sawtooth'; o.frequency.setValueAtTime(110, t); g.gain.setValueAtTime(0.0001, t); f.type = 'lowpass'; f.frequency.setValueAtTime(500, t); f.Q.value = 4; o.connect(f).connect(g).connect(out!); o.start(t); riserNode = { o, f, g } }
    riserNode.o.frequency.exponentialRampToValueAtTime(110 * Math.pow(1.5, level), t + 0.35)
    riserNode.f.frequency.exponentialRampToValueAtTime(500 + level * 700, t + 0.35)
    riserNode.g.gain.exponentialRampToValueAtTime(0.014 + level * 0.009, t + 0.15)
  },
  riserStop() { const n = riserNode; riserNode = null; if (!n || !ctx) return; const t = ctx.currentTime; try { n.g.gain.cancelScheduledValues(t); n.g.gain.setValueAtTime(Math.max(0.0001, n.g.gain.value), t); n.g.gain.exponentialRampToValueAtTime(0.0001, t + 0.12); n.o.stop(t + 0.15) } catch { /* already stopped */ } },
  /** the good deed is bigger: a bright rising sweep and a chord */
  upgrade() { const c = audio(); if (!c) return; const t = c.currentTime; tone(c, 440, t, 0.32, 'triangle', 0.12, 1320); [880, 1108.73, 1318.51].forEach((f, i) => tone(c, f, t + 0.12 + i * 0.05, 0.45, 'sine', 0.06)); shimmer(c, t + 0.1, 8, 0.4, 0.03) },
  /** the opening: a deep "whoomp", an airy whoosh and a glitter shimmer; a chord on top from tier 3, a second bloom at tier 5 */
  burst(tier = 2) {
    sfx.riserStop()
    const c = audio(); if (!c) return; const t = c.currentTime
    tone(c, 150, t, 0.5, 'sine', 0.7, 36, 0.005)
    tone(c, 78, t, 0.32, 'triangle', 0.3, 40, 0.005)
    noise(c, t, 0.55, 0.3, 3200, 180, 0.7, 'lowpass', 0.006)
    noise(c, t + 0.02, 0.7, 0.09, 1500, 7000, 0.8, 'bandpass', 0.05)
    shimmer(c, t + 0.08, 10 + tier * 3, 0.9, 0.035)
    if (tier >= 3) [523.25, 659.25, 783.99].forEach((f) => tone(c, f, t + 0.1, 0.9 + tier * 0.15, 'triangle', 0.05, undefined, 0.03))
    if (tier >= 5) [1046.5, 1318.51, 1567.98].forEach((f, i) => tone(c, f, t + 0.3 + i * 0.07, 1.2, 'sine', 0.04))
  },
  /** a chime per reward: the bigger the reward (weight, display only), the higher and fuller; the last one rings longest */
  reveal(i: number, weight = 1, count = 1) {
    const c = audio(); if (!c) return; const t = c.currentTime
    const k = Math.max(0, Math.min(LADDER.length - 1, Math.round(weight * 1.6) + Math.min(i, 2))), f = LADDER[k], last = i === count - 1
    const d = 0.35 + weight * 0.08 + (last ? 0.25 : 0)
    tone(c, f, t, d, 'triangle', 0.13); tone(c, f * 2, t + 0.015, d * 0.7, 'sine', 0.04)
    if (weight >= 2.2) tone(c, f * 1.5, t + 0.06, d, 'sine', 0.05)
    if (weight >= 3.2) tone(c, f * 2.5198, t + 0.12, d, 'sine', 0.035)
    shimmer(c, t + 0.03, 3 + Math.round(weight * 2), 0.35, 0.025)
  },
  /** a tiny tick while points count up (throttled) */
  tick() { const c = audio(); if (!c) return; const now = c.currentTime; if (now - lastTick < 0.055) return; lastTick = now; tone(c, 1900 + Math.random() * 300, now, 0.03, 'square', 0.014) },
  /** a short rising fanfare when everything is shown; a shimmer tail for the bigger deeds */
  fanfare(tier = 2) {
    const c = audio(); if (!c) return; const t = c.currentTime
    ;[392, 523.25, 659.25, 783.99].forEach((f, i) => { tone(c, f, t + i * 0.09, i === 3 ? 0.7 : 0.16, 'square', 0.03); tone(c, f, t + i * 0.09, i === 3 ? 0.8 : 0.2, 'triangle', 0.08) })
    if (tier >= 3) shimmer(c, t + 0.3, 6 + tier * 2, 0.7, 0.025)
  },
}
